# Driver Booking — Web Apps (Customer, Driver, Admin): Design

Date: 2026-12-05
Status: Approved by owner, 2026-12-05
Builds on: `docs/superpowers/specs/2026-12-05-driver-booking-mvp-design.md` (the product spec) and the
finished backend in `apps/api` (merged to `main`).

## 1. Intent

Give the v1 product its three front doors on top of the existing API:

- **Customer PWA** — book a driver for your own car, pay, track, share OTP, pay extra time.
- **Driver PWA** — onboard, go online, receive jobs, run trips, see earnings.
- **Admin dashboard** — run operations day to day.

Later the customer and driver apps become native Android/iOS apps, so logic that talks to the backend
lives in a shared package, not inside screens.

## 2. Goals, non-goals, anti-goals

**Goals**: every flow in the product spec §7, §8 and §12 is usable end to end against the real API,
locally with dev login + mock payments, and in production with Google sign-in + Razorpay.

**Non-goals (v1)**: native apps, push notifications, Kannada/Hindi copy (strings are translatable from day
one, English only), offline booking, dark mode, ratings, scheduled bookings.

**Anti-goals**
- A driver missing a job because the alert was silent or the screen slept.
- A customer unable to find the OTP when the driver arrives.
- A paid booking whose state the customer can't see (always show what's happening and what's next).
- Admin actions that move money (cancel/refund, waive, payouts) without a confirm step.

## 3. Decisions made with the owner

- **Look**: "Warm and local" (direction C): cream background, terracotta + marigold accents, serif
  wordmark, rounded cards and pill buttons. Used across all three apps.
- **Driver job alert**: full-screen takeover with sound, vibration and a countdown.
- **Customer journey**: searching → driver on the way (live map + big 4-tile OTP) → trip timer
  (shows extra building up after booked time) → summary with "Pay ₹X" when extra is due.
- **Admin live screen**: left menu with badges, headline numbers, live map of drivers/waiting customers,
  right column of alerts + live bookings.
- **Structure**: approach A below.
- Product name shown as **Dilber** (placeholder; one constant to change).

Mockups: `.superpowers/brainstorm/*/content/{visual-style,driver-screens,customer-journey,admin-layout}.html`.

## 4. Approaches considered

| Approach | Trade-off |
|---|---|
| **A. Three apps + shared kit (chosen)** | Three builds to deploy; each app small, separately installable, driver can go native alone. |
| B. One role-switching app | One deploy; everyone downloads everything, one home-screen icon, harder to split later. |
| C. React Native + Expo web now | Most native reuse; web-only APIs (wake lock, geolocation, install) clumsier, slower to ship. |

## 5. Architecture

```
packages/
  shared/      (exists) pricing + types
  web-kit/     theme tokens + CSS, UI components, API client, auth, socket hook, map, i18n, money/time format
apps/
  customer/    React + Vite PWA   → app.<domain>
  driver/      React + Vite PWA   → driver.<domain>
  admin/       React + Vite SPA   → admin.<domain>
```

Stack (designer's calls): React 19, Vite, React Router, TanStack Query (server state + refetch on
socket events), `socket.io-client`, Leaflet + react-leaflet with OpenStreetMap tiles, `vite-plugin-pwa`
(manifest + service worker caching the app shell only), react-i18next, Vitest + Testing Library.
Plain CSS with custom properties for the theme (no CSS framework).

**Same-origin API** (designer's call): each app calls `/api/...` on its own host; Nginx (prod) and the
Vite dev server (dev) proxy `/api/*` → the API with the `/api` prefix stripped, including Socket.IO at
`/api/socket.io`. Consequences: no CORS needed; the httpOnly `sid` cookie is scoped to each app's host,
so being logged into admin and the customer app in one browser doesn't collide. (Native apps later use
the API's existing Bearer tokens.)

**One small API addition**: `GET /config/public` →
`{ googleClientId, devTools: boolean, paymentsMode: 'mock'|'razorpay', razorpayKeyId }`, so apps know
whether to show the Google button, the dev-login form, and Razorpay vs the mock "Pay" button.

**Small API additions** (designer's call; one backend task at the start of the plan):
- `GET /config/public` (above).
- Customer booking view includes `pricing` (hourly rate, night surcharge, night hours) from the snapshot.
- `GET /bookings/:id/pay` → the open upfront order for a `pending_payment` booking (so "Pay now" works after
  a reload without creating a new booking).
- Wrong-OTP errors include `triesLeft`.
- Admin booking detail returns refund rows with their id and a `status` (`pending` / `failed` / `done`);
  `refund_unconfirmed` alerts carry `bookingId`.
- Admins receive `driver:location` for every online driver (not only those on a booking), throttled by the
  existing 10 s client interval, so the live map needs no polling.
- **Rejected drivers can re-apply** (owner's decision): any profile change or document upload by a
  `rejected` driver moves them back to `pending_approval` (if complete) or `incomplete`, clearing
  `reject_reason` and `rejected_at` (which also stops the 30-day purge clock). The admin driver list marks
  re-submissions.
- **Customer sees the driver's uploaded photo** (owner's decision): `GET /bookings/:id/driver-photo` returns
  the assigned driver's `photo` document (decrypted) to that booking's customer only while the booking is
  `assigned`, `arriving` or `in_progress`; 404 otherwise. Licence and Aadhaar stay admin-only. Each view is
  written to the access log with the customer as viewer. The customer driver card uses this, falling back
  to initials.
- Driver view of the current booking includes the customer's name and phone (already returned).

## 6. Shared behaviour (web-kit)

- **Auth**: `useAuth()` loads `GET /me`; login screen shows Google Sign-In (Google Identity Services
  button → `POST /auth/google {idToken, role}`) and, when `devTools`, a dev-login email field. Each app
  passes its role (customer / driver; admin uses `role: 'customer'` for Google since admins come from the
  allowlist, and `admin` for dev login). A 409 `role_mismatch` shows "This Google account is registered
  as a <role>." Logout calls `POST /auth/logout`.
- **Phone verification** (customer + driver): required before anything else; send code → enter 6 digits;
  shows resend countdown (60 s) and the API's error messages.
- **Live updates**: one socket per app session (`path: '/api/socket.io'`). Events invalidate or patch
  TanStack Query caches: `booking:update`, `offer:new`, `offer:withdrawn`, `driver:location`,
  `admin:alert`. On reconnect, refetch current state from REST (sockets are a hint, REST is truth).
- **Errors**: API `{code, message}` mapped to friendly copy in i18n; unknown → "Something went wrong.
  Try again." Network loss → a slim banner "Reconnecting…".
- **Money/time**: paise → "₹1,280"; durations "2 h 14 min"; timers tick from server timestamps.
- **Map**: `<MapView>` wrapper around Leaflet (pins, live marker, fit bounds). Address search via a
  `geocode(query)` function using OpenStreetMap Nominatim (debounced, ≥ 3 chars, Bangalore-bounded),
  plus "use my location" and drag-the-pin. Swappable for Google later.

## 7. Customer app

Routes: `/login`, `/verify-phone`, `/` (book), `/cars`, `/booking/:id` (live), `/history`.

1. **Book (home)**: map with draggable pickup pin + search box; car picker (add-car shortcut if none);
   hours stepper (min from `/settings/public`, max 12); live price estimate computed with
   `@dilber/shared` `estimateUpfront` (start = now + 30 min) and shown as "Pay now ₹X", with night
   surcharge noted when it applies; "Find a driver". If the customer already has an active or
   unpaid booking, home shows that booking instead (API returns 409 otherwise).
2. **Pay**: `POST /bookings` → if `paymentsMode='razorpay'` open Razorpay Checkout (script loaded on
   demand) and on success `POST /payments/verify`; if mock, a "Pay (test)" button calls
   `/payments/mock-pay`. Dismissed checkout leaves the booking `pending_payment` with "Pay now" / "Cancel".
3. **Live booking** (`/booking/:id`), one screen that renders by state:
   - `requested`: "Finding your driver…" + cancel (full refund).
   - `assigned`/`arriving`: map with driver's live position, driver card (name, photo, call link
     `tel:`), **OTP in four large tiles**, cancel. `arriving` shows "Ravi has arrived — share the code".
   - `in_progress`: elapsed timer; after booked time, "Over by N min · extra so far ₹X" computed
     client-side with `finalPrice` from the booking's snapshot pricing (display only); "End trip".
   - `awaiting_payment`: summary + "Pay ₹X" (`POST /bookings/:id/pay-extra` → checkout).
   - `completed` / `unmatched` (refund message) / `cancelled` (refund message if paid).
4. **Cars**: list, add (make, model, reg no, manual/automatic), delete (API 409 if in use → message).
5. **History**: past bookings with date, hours, amount, state.

Needs from the API not yet exposed: the booking's pricing snapshot for the client-side extra display.
Add `pricing` (hourly rate, night surcharge, night hours) to the customer booking view.

## 8. Driver app

Routes: `/login`, `/verify-phone`, `/onboarding`, `/` (home), `/job/:id` (current trip), `/earnings`.

1. **Onboarding**: licence number, transmissions (manual/automatic), three uploads (photo, licence,
   Aadhaar) with camera capture on phones (`accept="image/*" capture`), progress per item; then a status
   screen: pending ("We're reviewing your documents"), rejected (reason + re-upload), approved → home.
   Images are downscaled client-side to ≤ 1600 px JPEG before upload (keeps under 5 MB).
2. **Home**: big round Online/Offline button. Going online:
   - asks for location permission (explains why first); without it, can't go online;
   - `POST /driver/online {lat,lng}`; starts `watchPosition` and emits `driver:location` at most every
     10 s (and on ≥ 50 m movement); requests a **Screen Wake Lock** (re-acquired on visibility change);
   - the tap also unlocks audio so the alert can ring later.
   Shows today's earnings and owed/next payout (from `/driver/earnings`). Going offline stops everything.
   If the page becomes hidden while online, show a banner on return: "You were in the background —
   jobs may have been missed."
3. **Incoming job**: on `offer:new`, full-screen takeover: looping ring (bundled short audio file),
   `navigator.vibrate` pattern, countdown to `expiresAt`, earning, pickup + distance, hours, transmission;
   Accept / Skip. Withdrawn or expired → closes with "Job taken by another driver" / "Missed". If several
   arrive, show the newest; the API only ever sends one at a time per driver.
4. **Current job** (`/job/:id`): by state —
   - `assigned`: pickup address, "Navigate" (opens Google Maps directions link), call customer,
     "I've arrived", "Can't make it" (reason picker: flat tyre, emergency, too far, other) → dropout.
   - `arriving`: OTP entry (4 digits, numeric keypad); wrong → shake + "Wrong code (N tries left)";
     locked → "Too many tries — call support".
   - `in_progress`: big elapsed timer, customer/car card, call, map link, "End trip" (confirm).
   - after end: summary of earning, back to home.
   - Customer cancellation arrives via `booking:update` → "The customer cancelled" screen.
5. **Earnings**: owed balance, list of entries (earning / adjustment / payout) with dates.

## 9. Admin dashboard

Routes: `/login`, `/` (live), `/bookings`, `/bookings/:id`, `/drivers`, `/drivers/:id`, `/unpaid`,
`/payments`, `/payouts`, `/settings`. Desktop-first (≥ 1024 px), usable on a tablet.

- **Live**: four stats, Leaflet map (free drivers green, on-job blue, waiting customers amber),
  "Needs attention" from `admin:alert` (kept in memory for the session, newest first, dismissible;
  `refund_failed`/`refund_unconfirmed` alerts link to the booking), live bookings list (non-terminal
  states) updating from `booking:update`. Menu badges: pending driver approvals, unpaid extras.
- **Bookings**: filter by state and date; table → detail page with timeline (events), offers, payments,
  refunds, and actions by state: Cancel & refund, Requeue, Adjust end time, Waive extra, Retry refund.
  Every money action has a confirm dialog stating the amount.
- **Drivers**: filter by approval status; detail with profile, documents (opened through the API
  inside the page, never cached), dropouts, Approve / Reject (reason) / Suspend / Unsuspend.
- **Unpaid extras**, **Payments** (date range): tables.
- **Payouts**: week picker (Mon–Sun IST), per-driver period earnings and owed; "Record payout" (amount
  defaults to owed, note required, confirm).
- **Settings**: form for every setting with units in rupees/hours/km/seconds (converted to API units),
  validation errors from the API shown inline.

## 10. Testing

- web-kit: unit tests for money/time formatting, API client error mapping, socket→cache wiring.
- Each app: component tests (Testing Library) for state-driven screens with a mocked API client — the
  live booking screen per state, the job takeover (countdown, withdraw), OTP entry, settings form.
- One scripted smoke run per app against the real API locally (dev login + mock pay): customer books,
  driver accepts, OTP, end, extra paid; admin sees it live. Done with the built-in browser, not CI.

## 11. Deployment changes

- `deploy/nginx.conf.example`: each app server block gets `location /api/ { proxy_pass http://127.0.0.1:4000/; … websocket headers }`;
  `api.` block stays for Razorpay webhooks. `CORS_ORIGINS` becomes unnecessary.
- `npm run build:apps` builds the three apps to `apps/*/dist` for copying to `/var/www/dilber/*`.
- PWA manifests: names "Dilber" and "Dilber Driver", theme colour terracotta, icons generated from a
  simple wordmark/monogram placeholder.

## 12. Left to the builder

Component breakdown, file layout inside each app, exact copy, icon artwork, animation details, which
TanStack Query keys, chart-free stats rendering.
