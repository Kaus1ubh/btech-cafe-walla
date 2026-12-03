# BTech Cafe Walla

UPES AI course project, CS-1: The Café Website. Build, launch and critique.

- `ai-version/`: the site as the AI generated it from our first prompt, mistakes included
- `fixed/`: the same site after we found and fixed each mistake
- `report/`: screenshots and the script that takes them
- `worker/`: the server for accounts and orders (Cloudflare Worker + D1)

Live: https://btech-cafe-walla.singh-imkaustubh.workers.dev/ (with log-in and ordering)
Static copy: https://kaus1ubh.github.io/btech-cafe-walla/ (log-in and ordering don't work there)

## Accounts, classroom delivery and texts

The fixed site now has:

- **Accounts.** Sign up with name, mobile number and password. We text a 6-digit code to the
  number first, so nobody can sign up with someone else's phone. Passwords are stored as
  PBKDF2 hashes, and the session is an httpOnly cookie.
- **Classroom delivery.** Choose "Bring it to my class", pick the classroom, then tap your seat
  on a map of the room (rows A, B, C... from the board). Rooms live in `fixed/cafe-data.js`;
  the ones there now are samples.
- **A text when the order is placed**, with the order number, items, total, and where and when it's
  coming.

Prices and rooms come from `fixed/cafe-data.js` on the server too, so a changed price in the
browser can't change what someone pays.

### How the texts are sent

Indian SMS APIs need DLT registration, which a student project can't get. The Worker can send
through three services; the first one with its secrets set is used:

- **Fast2SMS Quick SMS** (`FAST2SMS_KEY`): texts any Indian number with no DLT, about ₹7 a text.
  The account needs one recharge of ₹100, and "Quick API Access" switched on.
- **Twilio free trial**: quick for a demo, but it only texts numbers verified in the Twilio
  console, and every text starts with "Sent from your Twilio trial account".
- **The café's own Android phone**, using the open-source
  [SMS Gateway for Android](https://sms-gate.app/) app in Cloud Server mode. The Worker posts each
  text to `api.sms-gate.app` and the phone sends it from its SIM, to any number. Texts cost
  whatever the SIM's plan charges.

Until one is set, sign-up says texts aren't switched on yet.

Limits that protect that phone: 3 codes per number per hour, 30 codes per hour overall, and
5 orders per account per hour.

### Run it locally

```sh
npm install
npm run db:local        # create the tables
npm run dev             # http://localhost:8788/fixed/
```

With no gateway set, texts are written to the terminal instead of sent. `.dev.vars` sets
`DEV_SHOW_CODES=1`, so the sign-up page shows the code too.

### Put it online

```sh
npx wrangler login
npx wrangler d1 create cafe            # copy the database_id into wrangler.jsonc
npm run db:remote
npm run deploy
```

Then set the secrets for one way of texting. Twilio: `TWILIO_SID`, `TWILIO_TOKEN` and
`TWILIO_FROM` (the trial number, like `+1...`). Phone app: `SMS_USER` and `SMS_PASS`.
Set each with `npx wrangler secret put NAME`; it takes effect without a redeploy.

On the phone: install SMS Gateway from [sms-gate.app](https://sms-gate.app/), turn on
**Cloud Server**, and copy the username and password it shows into the two secrets above.
Keep the phone on and connected while the site is in use.
