# Driven On Demand — on-demand driver booking (v1)

Customers book a professional driver to drive **their own car**, by the hour, in Bangalore.
Design: [docs/superpowers/specs/2026-12-05-driver-booking-mvp-design.md](docs/superpowers/specs/2026-12-05-driver-booking-mvp-design.md)

Contents:

| Path | What |
|---|---|
| `apps/api` | Backend API (Fastify, SQLite, Socket.IO) |
| `apps/customer` | Customer PWA → `app.<domain>` |
| `apps/driver` | Driver PWA → `driver.<domain>` |
| `apps/admin` | Ops dashboard → `admin.<domain>` |
| `packages/web-kit` | Shared theme, components, API client, sign-in, live updates, map |
| `packages/shared` | Pricing rules and types used by the API and the apps |

## Requirements

- Node.js **24 or newer** (runs TypeScript directly — no build step)
- `sqlite3` CLI on the server, for backups only

## Run locally

```bash
npm install
cp apps/api/.env.example apps/api/.env     # defaults work for local development
npm run dev:api                            # http://127.0.0.1:4000
npm test                                   # full test suite
npm run build                              # type-check
```

In three more terminals, start the apps (each proxies `/api` to the API on port 4000):

```bash
npm run dev:customer   # http://customer.localhost:5173
npm run dev:driver     # http://driver.localhost:5174
npm run dev:admin      # http://admin.localhost:5175
```

Open each app on its own `*.localhost` name as above: browsers share cookies across ports on plain
`localhost`, so using `localhost:5173` and `localhost:5174` together would mix up the sign-ins.

Local walkthrough: sign in to each app with the developer login (any email). Phone codes are printed in the
API terminal. In the driver app tick **Use test location** before going online. Approve the driver in the
admin app under Drivers. Customer payments use a **Pay (test)** step.

With no Google or Razorpay keys set, development mode gives you:

- **Developer login**: `POST /auth/dev-login {"email":"me@x.com","role":"customer"|"driver"|"admin"}` returns a token (send it as `Authorization: Bearer <token>`).
- **Fake payments**: create a booking, then `POST /payments/mock-pay {"orderId":"…"}` instead of paying through Razorpay.
- **SMS codes printed to the console** instead of sent.

None of these shortcuts are available when `NODE_ENV=production`.

## Environment variables

See [apps/api/.env.example](apps/api/.env.example). In production, `DOCS_ENC_KEY`, `RAZORPAY_KEY_ID`
and `RAZORPAY_KEY_SECRET` are required; the server refuses to start without them.

## External accounts still needed before launch

| What | Why | Lead time |
|---|---|---|
| Razorpay account (KYC, live keys, webhook → `https://api.<domain>/payments/webhook`, event `payment.captured`) | Taking payments, refunds | Days to weeks |
| Google OAuth client ID (Web); authorized JavaScript origins: `https://app.<domain>`, `https://driver.<domain>`, `https://admin.<domain>` | Sign-in | Minutes |
| SMS provider with DLT registration (e.g. MSG91) | Phone verification codes. Implement `SmsSender` in `apps/api/src/sms/` | 1–3 weeks |
| Domain with `api.`, `app.`, `driver.`, `admin.` subdomains | Hosting | Minutes |

## Build the apps

```bash
npm run build:apps    # → apps/customer/dist, apps/driver/dist, apps/admin/dist
```

Copy each `dist` folder to `/var/www/dilber/{customer,driver,admin}` on the server.

## Deploy to the Ubuntu VPS

1. Install Node 24+, nginx, certbot, sqlite3 and pm2 (`npm i -g pm2`).
2. Clone to `/opt/dilber`, run `npm ci --omit=dev`, create `apps/api/.env` with `NODE_ENV=production`.
3. `pm2 start deploy/ecosystem.config.cjs && pm2 save && pm2 startup`. Run **one instance only**:
   matching timers live in memory.
4. Copy `deploy/nginx.conf.example` to `/etc/nginx/sites-available/dilber`, set your domain, enable it,
   then `sudo certbot --nginx -d api.<domain> -d app.<domain> -d driver.<domain> -d admin.<domain>`.
5. Schedule `deploy/backup.sh` nightly in cron and copy `/var/backups/dilber` off the server.
   **Keep `DOCS_ENC_KEY` somewhere safe and separate**: backups don't include it, and stored driver
   documents can't be read without it.

## Maps

Maps use OpenStreetMap tiles and Nominatim address search (free, no key, attribution shown on the map).
Their usage policies allow light use only. If traffic grows, switch to a paid tile/geocoding provider or Google
Maps: the map lives in `packages/web-kit/src/map/`.

## Known limitations (v1)

- **Driver app must stay open on screen while online.** A web app can't reliably track location or
  ring in the background (especially on iPhone). Drivers who go silent are marked offline after 2 minutes.
  If they're on an accepted booking and silent for 5 minutes, the booking is re-matched.
- A server restart cancels bookings that are still looking for a driver, with a full refund.
- Driver payouts are made outside the system (bank/UPI) and recorded in the dashboard.
