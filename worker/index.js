// BTech Cafe Walla server: accounts, orders and emails.
// Static pages are served by Workers Assets; only /api/* reaches this code.
import "../fixed/cafe-data.js";

const CAFE = globalThis.CAFE;
const ITEMS = new Map(CAFE.menu.flatMap((g) => g.items).map((i) => [i.id, i]));
const ROOMS = new Map(CAFE.classrooms.map((r) => [r.id, r]));

const DAY = 86400;
const SESSION_DAYS = 30;
const CODE_MINUTES = 10;
const MAX_QTY = 10;
const PBKDF2_ROUNDS = 100_000; // the most Workers allow
const IST_OFFSET_MIN = 330;
const MIN_LEAD_MIN = 10; // an order needs at least this long to make

// Limits that keep the free email allowance (100 a day on Resend) from being used up.
const LIMITS = {
  codesPerAddressPerHour: 3,
  codesPerHour: 30,
  ordersPerUserPerHour: 5,
  loginFailuresPer15Min: 5,
};

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    try {
      if (request.method === "POST") {
        // Refuse cross-site form posts: the browser always sends Origin on fetch POSTs.
        if (request.headers.get("Origin") !== url.origin) return json({ error: "Bad origin." }, 403);
        if (!(request.headers.get("Content-Type") || "").startsWith("application/json")) {
          return json({ error: "Send JSON." }, 415);
        }
      }
      const route = request.method + " " + url.pathname;
      switch (route) {
        case "POST /api/signup/start": return await signupStart(request, env);
        case "POST /api/signup/verify": return await signupVerify(request, env);
        case "POST /api/login": return await login(request, env);
        case "POST /api/logout": return await logout(request, env);
        case "GET /api/me": return await me(request, env);
        case "GET /api/orders": return await listOrders(request, env);
        case "POST /api/orders": return await placeOrder(request, env, ctx);
        default: return json({ error: "Not found." }, 404);
      }
    } catch (err) {
      if (err instanceof HttpError) return json({ error: err.message }, err.status);
      console.error(err);
      return json({ error: "Something went wrong on our side. Try again." }, 500);
    }
  },
};

// ---------- accounts ----------

async function signupStart(request, env) {
  const body = await readJson(request);
  const name = cleanName(body.name);
  const email = cleanEmail(body.email);
  const password = String(body.password || "");
  if (!name) throw new HttpError(400, "Enter your name.");
  if (!email) throw new HttpError(400, "Enter your email address.");
  if (password.length < 8) throw new HttpError(400, "Use at least 8 characters for the password.");
  if (password.length > 200) throw new HttpError(400, "That password is too long.");

  const existing = await env.DB.prepare("SELECT 1 FROM users WHERE email = ?").bind(email).first();
  if (existing) throw new HttpError(409, "This email already has an account. Log in instead.");

  const hourAgo = now() - 3600;
  const perAddress = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM mail_log WHERE email = ? AND kind = 'code' AND created_at > ?",
  ).bind(email, hourAgo).first("n");
  if (perAddress >= LIMITS.codesPerAddressPerHour) {
    throw new HttpError(429, "We've sent this address a few codes already. Try again in an hour.");
  }
  const overall = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM mail_log WHERE kind = 'code' AND created_at > ?",
  ).bind(hourAgo).first("n");
  if (overall >= LIMITS.codesPerHour) {
    throw new HttpError(429, "Sign-ups are busy right now. Try again in a few minutes.");
  }

  const { salt, hash } = await hashPassword(password);
  const code = sixDigits();
  await env.DB.prepare(
    `INSERT INTO signups (email, name, pass_salt, pass_hash, code_hash, attempts, expires_at)
     VALUES (?, ?, ?, ?, ?, 0, ?)
     ON CONFLICT(email) DO UPDATE SET name = excluded.name, pass_salt = excluded.pass_salt,
       pass_hash = excluded.pass_hash, code_hash = excluded.code_hash, attempts = 0,
       expires_at = excluded.expires_at`,
  ).bind(email, name, salt, hash, await sha256(email + ":" + code), now() + CODE_MINUTES * 60).run();

  const mail = await sendEmail(env, email, "code", codeEmail(name, code));
  if (mail.status === "failed") throw new HttpError(502, "We couldn't send the code. Try again in a minute.");

  const out = { ok: true };
  if (mail.status === "logged") {
    // Local testing without an email key: show the code instead of sending it.
    if (env.DEV_SHOW_CODES === "1") out.devCode = code;
    // Online without a key nobody could receive the code, so say so instead of waiting.
    else throw new HttpError(503, "Sign-up emails aren't switched on yet. Try again later.");
  }
  return json(out);
}

async function signupVerify(request, env) {
  const body = await readJson(request);
  const email = cleanEmail(body.email);
  const code = String(body.code || "").trim();
  if (!email || !/^\d{6}$/.test(code)) throw new HttpError(400, "Enter the 6-digit code.");

  const row = await env.DB.prepare("SELECT * FROM signups WHERE email = ?").bind(email).first();
  if (!row || row.expires_at < now()) throw new HttpError(400, "That code has expired. Ask for a new one.");
  if (row.attempts >= 5) throw new HttpError(429, "Too many wrong codes. Ask for a new one.");

  if (!(await sameHex(row.code_hash, await sha256(email + ":" + code)))) {
    await env.DB.prepare("UPDATE signups SET attempts = attempts + 1 WHERE email = ?").bind(email).run();
    throw new HttpError(400, "That code isn't right.");
  }

  const created = await env.DB.prepare(
    `INSERT INTO users (email, name, pass_salt, pass_hash, created_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(email) DO NOTHING RETURNING id`,
  ).bind(email, row.name, row.pass_salt, row.pass_hash, now()).first();
  await env.DB.prepare("DELETE FROM signups WHERE email = ?").bind(email).run();
  if (!created) throw new HttpError(409, "This email already has an account. Log in instead.");

  return await startSession(env, { id: created.id, name: row.name, email });
}

async function login(request, env) {
  const body = await readJson(request);
  const email = cleanEmail(body.email);
  const password = String(body.password || "");
  if (!email || !password) throw new HttpError(400, "Enter your email and password.");

  const since = now() - 15 * 60;
  const fails = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM login_failures WHERE email = ? AND at > ?",
  ).bind(email, since).first("n");
  if (fails >= LIMITS.loginFailuresPer15Min) {
    throw new HttpError(429, "Too many tries. Wait 15 minutes and try again.");
  }

  const user = await env.DB.prepare("SELECT * FROM users WHERE email = ?").bind(email).first();
  // Hash even when there is no user, so the response time doesn't reveal which addresses exist.
  const check = await hashPassword(password, user ? user.pass_salt : "00".repeat(16));
  if (!user || !(await sameHex(user.pass_hash, check.hash))) {
    await env.DB.prepare("INSERT INTO login_failures (email, at) VALUES (?, ?)").bind(email, now()).run();
    throw new HttpError(401, "That email and password don't match.");
  }
  await env.DB.prepare("DELETE FROM login_failures WHERE email = ?").bind(email).run();
  return await startSession(env, user);
}

async function logout(request, env) {
  const token = readCookie(request, "sid");
  if (token) await env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(await sha256(token)).run();
  return json({ ok: true }, 200, { "Set-Cookie": "sid=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0" });
}

async function me(request, env) {
  const user = await currentUser(request, env);
  return json({ user: user ? publicUser(user) : null });
}

async function startSession(env, user) {
  const token = randomHex(32);
  await env.DB.prepare("DELETE FROM sessions WHERE expires_at < ?").bind(now()).run();
  await env.DB.prepare("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)")
    .bind(await sha256(token), user.id, now() + SESSION_DAYS * DAY).run();
  const cookie = `sid=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${SESSION_DAYS * DAY}`;
  return json({ user: publicUser(user) }, 200, { "Set-Cookie": cookie });
}

async function currentUser(request, env) {
  const token = readCookie(request, "sid");
  if (!token || !/^[0-9a-f]{64}$/.test(token)) return null;
  return await env.DB.prepare(
    `SELECT users.id, users.name, users.email FROM sessions
     JOIN users ON users.id = sessions.user_id
     WHERE sessions.token_hash = ? AND sessions.expires_at > ?`,
  ).bind(await sha256(token), now()).first();
}

async function requireUser(request, env) {
  const user = await currentUser(request, env);
  if (!user) throw new HttpError(401, "Log in to place an order.");
  return user;
}

const publicUser = (u) => ({ name: u.name, email: u.email });

// ---------- orders ----------

async function placeOrder(request, env, ctx) {
  const user = await requireUser(request, env);
  const body = await readJson(request);

  // Prices come from cafe-data.js on the server, never from the browser.
  const lines = [];
  for (const [id, raw] of Object.entries(body.items || {})) {
    const item = ITEMS.get(id);
    const qty = Number(raw);
    if (!item) throw new HttpError(400, "Something in the order isn't on the menu.");
    if (!Number.isInteger(qty) || qty < 0 || qty > MAX_QTY) {
      throw new HttpError(400, `We take up to ${MAX_QTY} of each item.`);
    }
    if (qty > 0) lines.push({ id, name: item.name, qty, price: item.price });
  }
  if (lines.length === 0) throw new HttpError(400, "Pick at least one item.");
  const total = lines.reduce((sum, l) => sum + l.qty * l.price, 0);

  const mode = body.mode === "classroom" ? "classroom" : body.mode === "pickup" ? "pickup" : null;
  if (!mode) throw new HttpError(400, "Choose pickup or classroom delivery.");

  const time = String(body.time || "");
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new HttpError(400, "Choose a time.");
  if (time < CAFE.open || time > CAFE.lastOrder) {
    throw new HttpError(400, "We take orders for 8:00 AM to 10:45 PM.");
  }
  if (minutesOf(time) < istMinutesNow() + MIN_LEAD_MIN) {
    throw new HttpError(400, `Choose a time at least ${MIN_LEAD_MIN} minutes from now.`);
  }

  let classroom = null;
  let seat = null;
  if (mode === "classroom") {
    const room = ROOMS.get(String(body.classroom || ""));
    if (!room) throw new HttpError(400, "Choose your classroom.");
    seat = String(body.seat || "");
    if (!validSeat(room, seat)) throw new HttpError(400, "Choose your seat.");
    classroom = room.id;
  }

  const notes = String(body.notes || "").trim().slice(0, 200) || null;

  const recent = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM orders WHERE user_id = ? AND created_at > ?",
  ).bind(user.id, now() - 3600).first("n");
  if (recent >= LIMITS.ordersPerUserPerHour) {
    throw new HttpError(429, "That's a lot of orders in an hour. Call the café if you need more.");
  }

  const order = await env.DB.prepare(
    `INSERT INTO orders (user_id, lines, total, mode, time, classroom, seat, notes, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
  ).bind(user.id, JSON.stringify(lines), total, mode, time, classroom, seat, notes, now()).first();

  // Email the customer after replying, so a slow email service doesn't hold up the page.
  const message = orderEmail(user.name, { id: order.id, lines, total, mode, time, classroom, seat, notes });
  ctx.waitUntil((async () => {
    const mail = await sendEmail(env, user.email, "order", message);
    await env.DB.prepare("UPDATE orders SET mail_status = ? WHERE id = ?").bind(mail.status, order.id).run();
  })());

  return json({ order: { id: order.id, total, mode, time, classroom, seat, lines }, emailTo: user.email });
}

async function listOrders(request, env) {
  const user = await requireUser(request, env);
  const { results } = await env.DB.prepare(
    `SELECT id, lines, total, mode, time, classroom, seat, mail_status, created_at
     FROM orders WHERE user_id = ? ORDER BY id DESC LIMIT 10`,
  ).bind(user.id).all();
  return json({ orders: results.map((o) => ({ ...o, lines: JSON.parse(o.lines) })) });
}

function validSeat(room, seat) {
  const m = /^([A-Z])(\d{1,2})$/.exec(seat);
  if (!m) return false;
  const row = m[1].charCodeAt(0) - 64;
  const n = Number(m[2]);
  return row >= 1 && row <= room.rows && n >= 1 && n <= room.seats;
}

// ---------- emails ----------

function codeEmail(name, code) {
  return {
    subject: `${code} is your BTech Cafe Walla code`,
    text: `Hi ${name},\n\nYour code is ${code}. It works for ${CODE_MINUTES} minutes.\n\n` +
      `If you didn't try to create an account, you can ignore this email.\n\nBTech Cafe Walla`,
    html: emailShell(`
      <p style="margin:0 0 16px">Hi ${esc(name)},</p>
      <p style="margin:0 0 8px">Your code is</p>
      <p style="margin:0 0 16px;font-size:32px;font-weight:700;letter-spacing:6px">${code}</p>
      <p style="margin:0 0 16px">It works for ${CODE_MINUTES} minutes.</p>
      <p style="margin:0;color:#6b5a4c;font-size:14px">If you didn't try to create an account, you can ignore this email.</p>`),
  };
}

function orderEmail(name, o) {
  const rupees = (n) => "₹" + n.toLocaleString("en-IN");
  const when = clock12(o.time);
  const room = o.classroom ? ROOMS.get(o.classroom) : null;
  const where = room
    ? `We'll bring it to ${room.block} room ${room.room}, seat ${o.seat}, at ${when}. Pay ${rupees(o.total)} when it arrives.`
    : `Pick it up at ${when} and pay ${rupees(o.total)} at the counter.`;
  const itemsText = o.lines.map((l) => `${l.qty} × ${l.name}  ${rupees(l.qty * l.price)}`).join("\n");
  const rows = o.lines.map((l) => `
      <tr>
        <td style="padding:6px 0;border-bottom:1px dashed #e8dccb">${l.qty} × ${esc(l.name)}</td>
        <td style="padding:6px 0;border-bottom:1px dashed #e8dccb;text-align:right">${rupees(l.qty * l.price)}</td>
      </tr>`).join("");
  return {
    subject: `Order #${o.id} placed · BTech Cafe Walla`,
    text: `Hi ${name},\n\nYour order #${o.id} is placed.\n\n${itemsText}\nTotal  ${rupees(o.total)}\n\n${where}` +
      (o.notes ? `\n\nYour note: ${o.notes}` : "") + `\n\nBTech Cafe Walla`,
    html: emailShell(`
      <p style="margin:0 0 4px;color:#6b5a4c">Order number</p>
      <p style="margin:0 0 16px;font-size:32px;font-weight:700">#${o.id}</p>
      <p style="margin:0 0 16px">Hi ${esc(name)}, your order is placed.</p>
      <table style="width:100%;border-collapse:collapse;margin:0 0 8px">${rows}
        <tr>
          <td style="padding:10px 0;font-weight:700;font-size:18px">Total</td>
          <td style="padding:10px 0;font-weight:700;font-size:18px;text-align:right">${rupees(o.total)}</td>
        </tr>
      </table>
      <p style="margin:0 0 12px;padding:12px 14px;background:#fdf1e7;border-radius:10px">${esc(where)}</p>
      ${o.notes ? `<p style="margin:0;color:#6b5a4c;font-size:14px">Your note: ${esc(o.notes)}</p>` : ""}`),
  };
}

function emailShell(inner) {
  return `<!DOCTYPE html><html><body style="margin:0;padding:24px;background:#fbf6ee;font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;color:#2b1d14;font-size:16px;line-height:1.5">
  <div style="max-width:480px;margin:0 auto;background:#fff;border:1px solid #e8dccb;border-radius:14px;padding:24px">
    <p style="margin:0 0 20px;font-weight:700;font-size:18px;color:#a8470f">BTech Cafe Walla</p>${inner}
  </div>
  <p style="max-width:480px;margin:12px auto 0;color:#6b5a4c;font-size:12px;text-align:center">A café website made for a UPES AI course project.</p>
</body></html>`;
}

// Sends through Resend (RESEND_API_KEY, EMAIL_FROM). The free plan sends to any address,
// 100 emails a day. Without a key, emails are written to the log instead.
async function sendEmail(env, to, kind, message) {
  let status = "logged";
  let detail = null;
  if (env.RESEND_API_KEY && env.EMAIL_FROM) {
    try {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
        body: JSON.stringify({ from: env.EMAIL_FROM, to: [to], subject: message.subject, text: message.text, html: message.html }),
        signal: AbortSignal.timeout(10_000),
      });
      status = res.ok ? "sent" : "failed";
      detail = (res.status + " " + (await res.text())).slice(0, 300);
    } catch (err) {
      status = "failed";
      detail = String(err).slice(0, 300);
    }
  } else {
    console.log(`[email not sent: no key set] to ${to}: ${kind === "code" ? "(code)" : message.subject}\n${kind === "code" ? "" : message.text}`);
  }
  if (status === "failed") console.error("Email failed", detail);
  await env.DB.prepare("INSERT INTO mail_log (email, kind, status, detail, created_at) VALUES (?, ?, ?, ?, ?)")
    .bind(to, kind, status, detail, now()).run();
  return { status };
}

// ---------- helpers ----------

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers },
  });
}

async function readJson(request) {
  try {
    const body = await request.json();
    if (body && typeof body === "object") return body;
  } catch {}
  throw new HttpError(400, "Send a JSON object.");
}

function readCookie(request, name) {
  const header = request.headers.get("Cookie") || "";
  for (const part of header.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return v.join("=");
  }
  return null;
}

function cleanEmail(raw) {
  const e = String(raw || "").trim().toLowerCase();
  return e.length <= 120 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) ? e : null;
}

function cleanName(raw) {
  return String(raw || "").replace(/\s+/g, " ").trim().slice(0, 40);
}

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const now = () => Math.floor(Date.now() / 1000);
const minutesOf = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));

function istMinutesNow() {
  const d = new Date(Date.now() + IST_OFFSET_MIN * 60_000);
  return d.getUTCHours() * 60 + d.getUTCMinutes();
}

function clock12(hhmm) {
  const [h, m] = hhmm.split(":").map(Number);
  return ((h + 11) % 12 + 1) + ":" + String(m).padStart(2, "0") + (h < 12 ? " AM" : " PM");
}

function sixDigits() {
  // Rejection sampling keeps every code equally likely.
  const buf = new Uint32Array(1);
  do crypto.getRandomValues(buf); while (buf[0] >= 4_294_000_000);
  return String(buf[0] % 1_000_000).padStart(6, "0");
}

function randomHex(bytes) {
  return toHex(crypto.getRandomValues(new Uint8Array(bytes)));
}

const toHex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
const fromHex = (hex) => new Uint8Array(hex.match(/../g).map((h) => parseInt(h, 16)));

async function sha256(text) {
  return toHex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
}

async function hashPassword(password, saltHex = randomHex(16)) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: fromHex(saltHex), iterations: PBKDF2_ROUNDS },
    key,
    256,
  );
  return { salt: saltHex, hash: toHex(bits) };
}

async function sameHex(a, b) {
  const x = fromHex(a);
  const y = fromHex(b);
  return x.byteLength === y.byteLength && crypto.subtle.timingSafeEqual(x, y);
}
