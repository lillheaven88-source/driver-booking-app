# Dilber — on-demand driver booking (v1)

Customers book a professional driver to drive **their own car**, by the hour, in Bangalore.
Design: [docs/superpowers/specs/2026-12-05-driver-booking-mvp-design.md](docs/superpowers/specs/2026-12-05-driver-booking-mvp-design.md)

This repository currently contains the **backend API** (`apps/api`) and shared pricing code
(`packages/shared`). The customer, driver and admin web apps come next.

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
| Google OAuth client ID (Web) with your app domains as authorized origins | Sign-in | Minutes |
| SMS provider with DLT registration (e.g. MSG91) | Phone verification codes. Implement `SmsSender` in `apps/api/src/sms/` | 1–3 weeks |
| Domain with `api.`, `app.`, `driver.`, `admin.` subdomains | Hosting | Minutes |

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

## Known limitations (v1)

- **Driver app must stay open on screen while online.** A web app can't reliably track location or
  ring in the background (especially on iPhone). Drivers who go silent are marked offline after 2 minutes.
  If they're on an accepted booking and silent for 5 minutes, the booking is re-matched.
- A server restart cancels bookings that are still looking for a driver, with a full refund.
- Driver payouts are made outside the system (bank/UPI) and recorded in the dashboard.
