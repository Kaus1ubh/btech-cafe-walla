// Page helpers shared by every page. The café's facts live in cafe-data.js.

// GitHub Pages can't run the server for log-in and orders, so send visitors to the live copy.
if (location.hostname.endsWith("github.io")) {
  location.replace("https://btech-cafe-walla.singh-imkaustubh.workers.dev" +
    location.pathname.replace(/^\/btech-cafe-walla/, "") + location.search + location.hash);
}

const rupees = (n) => "₹" + n.toLocaleString("en-IN");

// Fill every [data-cafe="..."] element with the matching fact.
document.querySelectorAll("[data-cafe]").forEach((el) => {
  el.textContent = CAFE[el.dataset.cafe];
});

// Mark the current page in the nav for screen readers and styling.
// Cloudflare serves /order.html as /order, so compare names without ".html".
const pageName = (path) => (path.split("/").pop() || "index").replace(/\.html$/, "");
const here = pageName(location.pathname);
document.querySelectorAll(".nav a").forEach((a) => {
  if (pageName(a.getAttribute("href")) === here) a.setAttribute("aria-current", "page");
});

document.querySelectorAll("[data-year]").forEach((el) => {
  el.textContent = new Date().getFullYear();
});

const clock12 = (hhmm) => {
  const [h, m] = hhmm.split(":").map(Number);
  return ((h + 11) % 12 + 1) + ":" + String(m).padStart(2, "0") + (h < 12 ? " AM" : " PM");
};

// Talk to the café's server. GET when there is no body, POST JSON otherwise.
// Throws an Error whose message is ready to show on the page.
async function api(path, body) {
  let res;
  try {
    res = await fetch(path, body === undefined ? {} : {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error("Couldn't reach the café. Check your connection and try again.");
  }
  let data = {};
  try { data = await res.json(); } catch {}
  if (!res.ok) {
    const err = new Error(data.error || "Ordering only works on the live site, not this copy.");
    err.status = res.status;
    throw err;
  }
  return data;
}

// Who is logged in, or null. Pages await this before showing account-only parts.
const account = api("/api/me").then((d) => d.user).catch(() => null);

account.then((user) => {
  if (!user) return;
  document.querySelectorAll("[data-account]").forEach((a) => {
    a.textContent = user.name.split(" ")[0];
    a.title = "Your account";
  });
});
