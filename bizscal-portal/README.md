# Bizscal Portal

Admin + client portal for the Bizscal Fraud Prevention WordPress plugin.
Handles accounts, plans, subscriptions, payments, license keys, and proxies
the third-party APIs so client sites never hold your credentials.

```
bizscal-portal/
├── server/   Node 20+ · Express · Prisma · MySQL
└── web/      React 18 · Vite · React Router
```

## Running it

```bash
# API — http://localhost:4000
cd server
npm install
cp .env.example .env      # fill in DATABASE_URL, JWT_SECRET, ENCRYPTION_KEY
npx prisma db push        # create the tables
npm run seed              # plans + the bootstrap admin account
npm run dev

# Portal — http://localhost:5173
cd ../web
npm install
npm run dev
```

The Vite dev server proxies `/api` to `localhost:4000`, so the browser stays on
one origin and there is no CORS setup in development.

## Pointing the frontend at an API

`VITE_API_URL` decides where the browser sends requests. It is read once, at
**build** time, so a change needs a rebuild — not just a restart.

| Setup | `VITE_API_URL` | Notes |
|---|---|---|
| Development | leave unset | Falls back to `/api`; Vite proxies it to `VITE_DEV_API_TARGET`. |
| Site and API share an origin | leave unset | `/api` resolves against whatever host serves the page. |
| API on its own host | `https://api.example.com/api` | Include the `/api` path. Set the API's `WEB_URL` to this site's origin or CORS will block it. |

```bash
# same-origin deployment (nginx serves the build and proxies /api)
npm run build

# separate API host
VITE_API_URL=https://api.bizscal.com/api npm run build
```

A trailing slash is harmless — it is stripped before the path is appended.

`VITE_DEV_API_TARGET` only affects `npm run dev` / `npm run preview`; it is not
part of a production build. Copy `web/.env.example` to `web/.env` to set these
locally.

Two related settings live elsewhere:

- **`WEB_URL`** in `server/.env` — the CORS origin in production, and where
  payment gateways send the customer back after checkout.
- **Portal URL** in the WordPress plugin settings — the API origin the plugin
  itself calls (without the `/api` suffix; the plugin appends its own path).

**Bootstrap admin:** the credentials in `ADMIN_EMAIL` / `ADMIN_PASSWORD`.
Change the password on first sign-in. The first account to register through the
web form also becomes an admin — after that everyone is a client.

## What each side does

**Client portal** — dashboard with plan, expiry and quota; license keys with
copy-to-clipboard; the list of activated sites with a Release button to move a
seat; a courier lookup screen; plans and checkout; billing history; profile.

**Admin portal** — platform stats and revenue; client accounts (create,
suspend, reset passwords, promote); plan CRUD; license issue/suspend/revoke and
seat release; payment approval; API key vault; a full usage log.

## Payments

Four routes, all live in the same `Payment` table:

| Provider | Flow |
|---|---|
| `FREE_TRIAL` | Instant. One per account, ever — enforced by `User.trialUsedAt`. |
| `MANUAL_BKASH` / `MANUAL_NAGAD` / `MANUAL_BANK` | Client submits a TrxID → lands as `PENDING` → an admin approves in **Admin → Payments**, which is what issues the license. |
| `SSLCOMMERZ` | Redirect to the gateway; the IPN and the browser callback both re-validate against SSLCommerz before settling. |
| `STRIPE` | Checkout Session; the webhook settles on `checkout.session.completed`. |

Options only appear in the client's checkout if their credentials are set, so
an unconfigured gateway is never offered.

`settlePayment()` is the single place a payment turns into entitlement, and it
is idempotent — a replayed webhook cannot double-extend a subscription.

## API key vault

The bdcourier key is stored **encrypted** (AES-256-GCM under `ENCRYPTION_KEY`)
and never returned to the browser — the UI only ever shows a hint like
`bdc_…xepv`. Only one key per provider is live at a time. **Admin → API keys**
has a Test button that runs a real lookup so you can confirm a key works before
clients depend on it.

Rotating `ENCRYPTION_KEY` makes stored secrets unreadable. Re-enter them in the
UI after a rotation.

## Plugin ↔ portal endpoints

All under `/api/v1/plugin`, authenticated by `X-License-Key` + `X-Site-Domain`:

| Endpoint | Purpose |
|---|---|
| `POST /activate` | Bind a domain to a license. Refuses past `maxDomains`; re-activating a released seat does not consume a second one. |
| `POST /deactivate` | Release this domain. |
| `POST /validate` | Daily heartbeat — returns status, expiry and quota. |
| `POST /courier-check` | Metered bdcourier lookup. 24-hour cache shared across all tenants. |
| `POST /capi/purchase` | Relays a Meta Purchase event; the merchant's own pixel token travels with the request and is never stored. |

Quota is counted from `UsageLog` per license per calendar month; `0` on the
plan means unlimited. Exceeding it returns `429` with `reason: quota_exceeded`.

## Deploying

> **Never ship the placeholder secrets.** The values in `.env.example` (and any
> copied from a development `.env`) are public knowledge. Anyone holding the
> `JWT_SECRET` can forge an admin token for your API; anyone holding the
> `ENCRYPTION_KEY` can decrypt the stored bdcourier key. Generate fresh ones:
>
> ```bash
> node -e "const c=require('node:crypto');> console.log('JWT_SECRET='+c.randomBytes(32).toString('hex'));> console.log('ENCRYPTION_KEY='+c.randomBytes(32).toString('hex'))"
> ```
>
> Rotating `JWT_SECRET` signs everyone out (harmless). Rotating
> `ENCRYPTION_KEY` makes stored API keys unreadable — re-enter them under
> **Admin → API keys** afterwards.
>
> `NODE_ENV=production` also matters for more than logging: it switches on
> strict CORS and hides internal error messages.
>
> The server now **refuses to start in production** if `JWT_SECRET`,
> `ENCRYPTION_KEY` or `ADMIN_PASSWORD` is a published placeholder, and prints
> what to fix. In development it warns instead of exiting.
>
> CORS is an allowlist: `CORS_ORIGINS` (comma separated) if set, otherwise
> `WEB_URL`. Origins are only reflected freely in development *and* only when
> neither is configured, so forgetting `NODE_ENV` no longer opens the API to
> every website. The boot log prints the active list.

1. Set `NODE_ENV=production`, a real `WEB_URL`, and fresh 64-hex-char secrets
   for `JWT_SECRET` and `ENCRYPTION_KEY`. Change the seeded admin password.
2. `npm run build` in `web/`, then serve `web/dist` as static files. If the
   API is on another host, build with `VITE_API_URL` set (see above).
3. Run the API behind TLS. The plugin talks to it over HTTPS.
4. Point the plugin's **Portal URL** setting at your deployed API origin.

`.env` is gitignored and must stay that way — it holds the database password
and the bdcourier key.

## Notes

- Subscriptions and licenses expire on an hourly in-process sweep, plus once at
  boot. **Admin → maintenance** exposes the same sweep on demand.
- Cancelling stops renewal but leaves the license working until the period ends.
- Suspending a user immediately kills sign-in *and* every license they own.
