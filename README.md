# BTech Cafe Walla

UPES AI course project, CS-1: The Café Website. Build, launch and critique.

- `ai-version/`: the site as the AI generated it from our first prompt, mistakes included
- `fixed/`: the same site after we found and fixed each mistake
- `report/`: screenshots and the script that takes them
- `worker/`: the server for accounts and orders (Cloudflare Worker + D1)

Live: https://btech-cafe-walla.singh-imkaustubh.workers.dev/ (with log-in and ordering)
Static copy: https://kaus1ubh.github.io/btech-cafe-walla/ (log-in and ordering don't work there)

## Accounts, classroom delivery and order emails

The fixed site now has:

- **Accounts.** Sign up with name, email and password. We email a 6-digit code first, so nobody
  can sign up with someone else's address. Passwords are stored as PBKDF2 hashes, and the
  session is an httpOnly cookie.
- **Classroom delivery.** Choose "Bring it to my class", pick the classroom, then tap your seat
  on a map of the room (rows A, B, C... from the board). Rooms live in `fixed/cafe-data.js`;
  the ones there now are samples.
- **An email when the order is placed**, with the order number, items, total, and where and
  when it's coming.

Prices and rooms come from `fixed/cafe-data.js` on the server too, so a changed price in the
browser can't change what someone pays.

### Why email, not SMS

Every SMS route to Indian numbers costs money (DLT rules), and the free trials only reach
numbers verified in advance. Email is free: [Resend](https://resend.com)'s free plan sends to
any address, 100 emails a day, from a domain verified in Resend.

Limits that keep within that: 3 codes per address per hour, 30 codes per hour overall, and
5 orders per account per hour. Until the key is set, sign-up says emails aren't switched on yet.

### Run it locally

```sh
npm install
npm run db:local        # create the tables
npm run dev             # http://localhost:8788/fixed/
```

With no key set, emails are written to the terminal instead of sent. `.dev.vars` sets
`DEV_SHOW_CODES=1`, so the sign-up page shows the code too.

### Put it online

```sh
npx wrangler login
npx wrangler d1 create cafe            # copy the database_id into wrangler.jsonc
npm run db:remote
npm run deploy
npx wrangler secret put RESEND_API_KEY
npx wrangler secret put EMAIL_FROM     # e.g. BTech Cafe Walla <cafe@your-domain>
```

Secrets take effect without a redeploy.
