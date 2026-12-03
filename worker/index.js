// BTech Cafe Walla server: accounts, orders and texts.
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

// Limits that protect the phone that sends the texts.
const LIMITS = {
  codesPerPhonePerHour: 3,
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
  const phone = cleanPhone(body.phone);
  const password = String(body.password || "");
  if (!name) throw new HttpError(400, "Enter your name.");
  if (!phone) throw new HttpError(400, "Enter a 10-digit Indian mobile number.");
  if (password.length < 8) throw new HttpError(400, "Use at least 8 characters for the password.");
  if (password.length > 200) throw new HttpError(400, "That password is too long.");

  const existing = await env.DB.prepare("SELECT 1 FROM users WHERE phone = ?").bind(phone).first();
  if (existing) throw new HttpError(409, "This number already has an account. Log in instead.");

  const hourAgo = now() - 3600;
  const perPhone = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM sms_log WHERE phone = ? AND kind = 'code' AND created_at > ?",
  ).bind(phone, hourAgo).first("n");
  if (perPhone >= LIMITS.codesPerPhonePerHour) {
    throw new HttpError(429, "We've sent this number a few codes already. Try again in an hour.");
  }
  const overall = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM sms_log WHERE kind = 'code' AND created_at > ?",
  ).bind(hourAgo).first("n");
  if (overall >= LIMITS.codesPerHour) {
    throw new HttpError(429, "Sign-ups are busy right now. Try again in a few minutes.");
  }

  const { salt, hash } = await hashPassword(password);
  const code = sixDigits();
  await env.DB.prepare(
    `INSERT INTO signups (phone, name, pass_salt, pass_hash, code_hash, attempts, expires_at)
     VALUES (?, ?, ?, ?, ?, 0, ?)
     ON CONFLICT(phone) DO UPDATE SET name = excluded.name, pass_salt = excluded.pass_salt,
       pass_hash = excluded.pass_hash, code_hash = excluded.code_hash, attempts = 0,
       expires_at = excluded.expires_at`,
  ).bind(phone, name, salt, hash, await sha256(phone + ":" + code), now() + CODE_MINUTES * 60).run();

  const sms = await sendSms(env, phone, "code",
    `${code} is your BTech Cafe Walla code. It works for ${CODE_MINUTES} minutes.`);
  if (sms.status === "failed") throw new HttpError(502, "We couldn't send the code. Try again in a minute.");

  const out = { ok: true };
  if (sms.status === "logged") {
    // Local testing without a phone gateway: show the code instead of texting it.
    if (env.DEV_SHOW_CODES === "1") out.devCode = code;
    // Online without a gateway nobody could receive the code, so say so instead of waiting.
    else throw new HttpError(503, "Sign-up texts aren't switched on yet. Try again later.");
  }
  return json(out);
}

async function signupVerify(request, env) {
  const body = await readJson(request);
  const phone = cleanPhone(body.phone);
  const code = String(body.code || "").trim();
  if (!phone || !/^\d{6}$/.test(code)) throw new HttpError(400, "Enter the 6-digit code.");

  const row = await env.DB.prepare("SELECT * FROM signups WHERE phone = ?").bind(phone).first();
  if (!row || row.expires_at < now()) throw new HttpError(400, "That code has expired. Ask for a new one.");
  if (row.attempts >= 5) throw new HttpError(429, "Too many wrong codes. Ask for a new one.");

  if (!(await sameHex(row.code_hash, await sha256(phone + ":" + code)))) {
    await env.DB.prepare("UPDATE signups SET attempts = attempts + 1 WHERE phone = ?").bind(phone).run();
    throw new HttpError(400, "That code isn't right.");
  }

  const created = await env.DB.prepare(
    `INSERT INTO users (phone, name, pass_salt, pass_hash, created_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(phone) DO NOTHING RETURNING id`,
  ).bind(phone, row.name, row.pass_salt, row.pass_hash, now()).first();
  await env.DB.prepare("DELETE FROM signups WHERE phone = ?").bind(phone).run();
  if (!created) throw new HttpError(409, "This number already has an account. Log in instead.");

  return await startSession(env, { id: created.id, name: row.name, phone });
}

async function login(request, env) {
  const body = await readJson(request);
  const phone = cleanPhone(body.phone);
  const password = String(body.password || "");
  if (!phone || !password) throw new HttpError(400, "Enter your mobile number and password.");

  const since = now() - 15 * 60;
  const fails = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM login_failures WHERE phone = ? AND at > ?",
  ).bind(phone, since).first("n");
  if (fails >= LIMITS.loginFailuresPer15Min) {
    throw new HttpError(429, "Too many tries. Wait 15 minutes and try again.");
  }

  const user = await env.DB.prepare("SELECT * FROM users WHERE phone = ?").bind(phone).first();
  // Hash even when there is no user, so the response time doesn't reveal which numbers exist.
  const check = await hashPassword(password, user ? user.pass_salt : "00".repeat(16));
  if (!user || !(await sameHex(user.pass_hash, check.hash))) {
    await env.DB.prepare("INSERT INTO login_failures (phone, at) VALUES (?, ?)").bind(phone, now()).run();
    throw new HttpError(401, "That number and password don't match.");
  }
  await env.DB.prepare("DELETE FROM login_failures WHERE phone = ?").bind(phone).run();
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
    `SELECT users.id, users.name, users.phone FROM sessions
     JOIN users ON users.id = sessions.user_id
     WHERE sessions.token_hash = ? AND sessions.expires_at > ?`,
  ).bind(await sha256(token), now()).first();
}

async function requireUser(request, env) {
  const user = await currentUser(request, env);
  if (!user) throw new HttpError(401, "Log in to place an order.");
  return user;
}

const publicUser = (u) => ({ name: u.name, phone: u.phone });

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

  // Text the customer after replying, so a slow phone gateway doesn't hold up the page.
  const text = orderText(order.id, lines, total, mode, time, classroom, seat);
  ctx.waitUntil((async () => {
    const sms = await sendSms(env, user.phone, "order", text);
    await env.DB.prepare("UPDATE orders SET sms_status = ? WHERE id = ?").bind(sms.status, order.id).run();
  })());

  return json({ order: { id: order.id, total, mode, time, classroom, seat, lines }, smsTo: maskPhone(user.phone) });
}

async function listOrders(request, env) {
  const user = await requireUser(request, env);
  const { results } = await env.DB.prepare(
    `SELECT id, lines, total, mode, time, classroom, seat, sms_status, created_at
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

// Plain ASCII keeps the text in one cheap GSM-7 message; a ₹ sign would switch it to Unicode.
function orderText(id, lines, total, mode, time, classroom, seat) {
  const items = lines.map((l) => `${l.qty} ${l.name}`).join(", ");
  const when = clock12(time);
  if (mode === "classroom") {
    const room = ROOMS.get(classroom);
    return `BTech Cafe Walla: order #${id} placed. ${items}. Total Rs ${total}, pay on delivery. ` +
      `Coming to ${room.block} room ${room.room}, seat ${seat}, at ${when}.`;
  }
  return `BTech Cafe Walla: order #${id} placed. ${items}. Total Rs ${total}. ` +
    `Pick it up at ${when} and pay at the counter.`;
}

// ---------- texts ----------

// Three ways to send; the first one with its secrets set is used:
// - Fast2SMS (FAST2SMS_KEY), Quick SMS route: any Indian number, no DLT, about ₹7 a text.
//   Needs one recharge of ₹100 and "Quick API Access" switched on in its dashboard.
// - Twilio (TWILIO_SID, TWILIO_TOKEN, TWILIO_FROM). A free trial only texts numbers
//   verified in the Twilio console, so it suits a demo to the group's own phones.
// - SMS Gateway for Android (SMS_USER, SMS_PASS) in Cloud Server mode: the café's own
//   phone sends each text from its SIM, to any number.
function smsRequest(env, phone, text) {
  if (env.FAST2SMS_KEY) {
    const query = new URLSearchParams({ route: "q", message: text, numbers: phone, flash: "0" });
    return new Request("https://www.fast2sms.com/dev/bulkV2?" + query, {
      headers: { authorization: env.FAST2SMS_KEY, "cache-control": "no-cache" },
    });
  }
  if (env.TWILIO_SID && env.TWILIO_TOKEN && env.TWILIO_FROM) {
    return new Request(`https://api.twilio.com/2010-04-01/Accounts/${env.TWILIO_SID}/Messages.json`, {
      method: "POST",
      headers: { Authorization: "Basic " + btoa(env.TWILIO_SID + ":" + env.TWILIO_TOKEN) },
      body: new URLSearchParams({ To: "+91" + phone, From: env.TWILIO_FROM, Body: text }),
    });
  }
  if (env.SMS_USER && env.SMS_PASS) {
    return new Request(env.SMS_URL || "https://api.sms-gate.app/3rdparty/v1/message", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Basic " + btoa(env.SMS_USER + ":" + env.SMS_PASS),
      },
      body: JSON.stringify({ textMessage: { text }, phoneNumbers: ["+91" + phone] }),
    });
  }
  return null;
}

async function sendSms(env, phone, kind, text) {
  let status = "logged";
  let detail = null;
  const request = smsRequest(env, phone, text);
  if (request) {
    try {
      const res = await fetch(request, { signal: AbortSignal.timeout(10_000) });
      const reply = await res.text();
      // Fast2SMS can answer 200 with {"return": false} when it refuses a message.
      let refused = false;
      try { refused = JSON.parse(reply).return === false; } catch {}
      status = res.ok && !refused ? "sent" : "failed";
      detail = (res.status + " " + reply).slice(0, 300);
    } catch (err) {
      status = "failed";
      detail = String(err).slice(0, 300);
    }
  } else {
    console.log(`[sms not sent: no gateway set] to ${maskPhone(phone)}: ${kind === "code" ? "(code)" : text}`);
  }
  if (status === "failed") console.error("SMS failed", detail);
  await env.DB.prepare("INSERT INTO sms_log (phone, kind, status, detail, created_at) VALUES (?, ?, ?, ?, ?)")
    .bind(phone, kind, status, detail, now()).run();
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

function cleanPhone(raw) {
  const p = String(raw || "").replace(/[\s-]/g, "").replace(/^(\+91|0)/, "");
  return /^[6-9]\d{9}$/.test(p) ? p : null;
}

function cleanName(raw) {
  return String(raw || "").replace(/\s+/g, " ").trim().slice(0, 40);
}

const maskPhone = (p) => p.slice(0, 2) + "xxxxx" + p.slice(7);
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
