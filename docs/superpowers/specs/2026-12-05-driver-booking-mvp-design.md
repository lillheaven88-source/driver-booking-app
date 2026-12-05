# Driver Booking MVP: Design

Date: 2026-12-05
Status: Approved by owner ("start building"), 2026-12-05

**External accounts:** none are assumed to exist yet. The build must run fully
locally with: Razorpay **test mode** (keys via env; a mock checkout fallback when
no keys are set), Google sign-in via env client ID (plus a dev-only login bypass
when `NODE_ENV=development`), and an SMS provider interface with a **console
logger** implementation used until a real DLT-registered provider is configured.

## 1. Intent

An on-demand **driver-only** booking service. A customer who owns a car books a
professional driver to drive *the customer's own car* (this is not a ride-hailing
service: the driver arrives without a vehicle). The platform matches an available
driver automatically, collects the payment online, and keeps a share; the rest is
owed to the driver.

Start small and iterate: web PWAs first for customers and drivers, plus an ops
dashboard. Native Android/iOS apps come later and must be able to reuse the same
backend API.

## 2. Goals, non-goals, anti-goals

**Goals (v1)**
- Customer can book a driver for N hours, pay upfront, and get matched
  automatically with a nearby online driver.
- Driver can sign up, get approved, go online, receive and accept requests, and
  run a trip (OTP start, end trip).
- Ops can see live bookings and online drivers, approve drivers, set pricing and
  commission, see payments, and track what each driver is owed.
- Launch in **Bangalore only**.

**Non-goals (v1)**: ratings/reviews, scheduled (future) bookings, one-way or
outstation trips, cancellation fees, promo codes, cash payments, automatic driver
payouts (Razorpay Route), native apps, multi-city.

**Anti-goals** (failure even if it technically works)
- A booking that is paid but never served, with no refund path.
- A driver starting a trip without the customer present (hence the OTP).
- An unvetted driver receiving bookings.
- Backend shaped so that native apps would need a rewrite of the API.

## 3. Constraints (decided by the owner)

- Backend: Node.js. Database: SQLite. Hosting: owner's single Ubuntu VPS.
- Frontends: PWAs for customer and driver; web dashboard for ops.
- Auth: Google sign-in.
- Payments: Razorpay. Online only; no cash.
- Pricing: hourly only.
- Matching: automatic from day one.
- Trip start: a 4-digit OTP shown in the customer's app, entered by the driver.

## 4. Approaches considered

| Approach | Trade-off |
|---|---|
| **A. API + three React PWAs in one repo (chosen)** | Slightly more setup; API is exactly what native apps will call later; React code largely carries over to React Native. |
| B. Single Next.js app serving all three | One deploy, but websockets need a custom server, apps harder to keep apart, PWA setup fiddlier. |
| C. Server-rendered Express + templates | Fastest to screens, but feels less app-like and nothing carries to native. Works against the roadmap. |

Owner picked **A**: live updates are central to automatic matching, and the
API-first split matches the native-later roadmap.

## 5. Architecture

Monorepo (pnpm workspaces), TypeScript throughout:

```
apps/
  api/        Fastify + Socket.IO + Drizzle (better-sqlite3)
  customer/   React + Vite PWA
  driver/     React + Vite PWA
  admin/      React + Vite (dashboard; PWA not required)
packages/
  shared/     types, zod schemas, API client, pricing helpers, UI components
```

- **API**: REST (JSON) for commands/queries; Socket.IO for realtime (booking
  offers to drivers, driver location, booking status changes). All business rules
  live in the API; frontends are thin.
- **Database**: SQLite in WAL mode, migrations via Drizzle. Nightly backup of the
  DB file (e.g. `sqlite3 .backup` via cron, copied off the VPS).
- **Deploy**: Nginx reverse proxy with TLS (Let's Encrypt); API under pm2; the
  three frontends built to static files and served by Nginx on separate
  subdomains (e.g. `app.`, `driver.`, `admin.`, `api.`).
- **Maps**: Google Maps JavaScript API for picking the pickup location and showing
  driver location; distance for matching computed server-side with haversine
  (no routing API needed in v1).

## 6. Users and auth

- Three roles: `customer`, `driver`, `admin`. One `users` table with a role; a
  Google account is tied to exactly one role (a driver uses a separate login from
  any customer account).
- **Login**: Google sign-in (Google Identity Services) → API verifies the ID token
  → issues its own session (httpOnly cookie, or bearer token for future native).
- **Phone verification is required** after first login for customers and drivers
  (they must be able to call each other). Via SMS OTP provider (e.g. MSG91 or
  Twilio) — provider is the builder's call.
- **Admins** are added manually (seed script / allowlist of emails).

## 7. Customer flow

1. Sign in with Google → verify phone.
2. Add a car: make, model, registration number, transmission (manual/automatic).
   A customer may have several cars; one is chosen per booking.
3. Create a booking: pick car, pickup location (map pin + address text), and hours
   (minimum 2, set in dashboard). App shows the price breakdown.
4. Pay the upfront amount via Razorpay Checkout. Booking is only created as
   `requested` (and matching starts) after payment is verified server-side.
5. Matching (section 9). On success the customer sees driver name, photo, phone,
   live location while arriving, and the **4-digit OTP**.
6. Customer can cancel before the trip starts → full refund via Razorpay refund
   API. (No cancellation fees in v1.)
7. During the trip the customer sees elapsed time.
8. On trip end: if there is overtime, an in-app payment request for the extra
   amount; otherwise done. Booking history list.

## 8. Driver flow

1. Sign in with Google → verify phone → submit profile: name, photo, driving
   licence (number + image), Aadhaar (image), transmission types they can drive.
2. Status `pending_approval` until ops approves. Rejected drivers see a message.
3. Approved driver toggles **Go online**. While online and the app is open, the
   app sends location every ~10s over Socket.IO. Going offline, closing the app,
   or no location update for 2 minutes marks them offline.
4. Incoming request: full-screen offer with pickup location, distance, hours,
   car transmission, and estimated earning; sound + vibration; accept within the
   offer window.
5. After accepting: navigate (link out to Google Maps), mark "arrived", enter the
   customer's OTP → trip starts (clock starts at OTP entry).
6. End trip → overtime calculated → booking awaits any overtime payment.
7. Earnings screen: per-trip earnings and amount owed / paid so far.
8. A driver can only have one active booking at a time and receives no offers
   while on one.
9. **Driver drops out** (designer's call): before the OTP is entered, the driver
   can tap "Can't make it" (with a reason). The booking goes back to `requested`
   and matching restarts, skipping that driver. Each drop-out is logged against
   the driver and shown to ops. If a driver on an `assigned` booking stops
   sending location for 5 minutes, the same thing happens automatically. If the
   driver hasn't marked "arrived" within 45 minutes of accepting, the customer
   can cancel for a full refund. Ops can cancel (refund) or put a booking back
   into matching at any point before the trip starts.

**Known PWA limitation**: no reliable background location or loud background
alerts (especially iOS). Drivers must keep the app open in the foreground while
online. The app should use the Screen Wake Lock API to stop the screen sleeping.
This is the main reason the driver app goes native first later.

## 9. Matching

- Triggered when a booking becomes `requested` (after payment).
- Eligible drivers: approved, online, not on an active booking, location updated
  within the last 2 minutes, can drive the car's transmission.
- Round 1: nearest up to 5 eligible drivers within 3 km get the offer
  simultaneously. First to accept wins (atomic DB update guards against two
  accepts); others' offers are withdrawn.
- No accept within 30s → next round with a wider radius (5 km, then 8 km),
  excluding drivers who declined.
- No accept after ~2 minutes total → booking `unmatched`, customer is told no
  drivers are available, **automatic full refund**.
- Radii, batch size, offer window and total timeout are settings in the dashboard.
- Matching runs in the API process (single instance; timers held in memory, with
  state persisted in DB so a restart can mark in-flight matching as unmatched and
  refund).

## 10. Pricing and payments

- **Rates** (all set in dashboard): base hourly rate, minimum hours (default 2),
  night surcharge per hour for time after 22:00 (end time configurable, e.g.
  06:00), overtime block size (30 min), platform commission % (default 20–25%).
  Prices in INR, stored as integer paise.
- **Upfront** (estimate) = booked hours × hourly rate + night surcharge for the
  booked hours that would fall in the night window if the trip started 30
  minutes after payment.
- **Final price** (designer's call), computed at trip end from the *actual*
  start (OTP entry) and end times, in 30-minute blocks:
  - each block is charged half the hourly rate; a block that overlaps the night
    window at all also gets half the hourly night surcharge;
  - billable time = max(booked hours, actual duration rounded up to 30 min);
  - amount due at end = final price − upfront paid, if positive. If it is zero
    or negative, nothing is due and nothing is refunded (early ends are not
    refunded).
  This means a late start that drifts into the night window is collected at the
  end along with any overtime, as one "extra charges" payment.
- No grace period in v1 (builder may add a configurable one, default 0).
- **Ending the trip** (designer's call): either the driver or the customer can
  end the trip in their app. The customer sees the running timer and the extra
  charge building up. The trip auto-ends at booked hours + 4 hours, and ops is
  alerted. Ops can change a trip's end time or waive extra charges from the
  dashboard before the extra payment is made.
- **Overtime collection**: on trip end, if overtime > 0 the booking becomes
  `awaiting_payment` and the customer gets a Razorpay payment for the extra
  amount. Ops sees unpaid overtime in the dashboard and follows up manually. The
  customer cannot create a new booking while they have unpaid overtime.
- **Razorpay**: Orders API + Checkout; signature verified server-side; webhook
  (`payment.captured`, `refund.processed`) as the source of truth; idempotent
  handling. Refunds via the refund API.
- **Driver earnings** (designer's call; owner did not object): per booking,
  driver share = final price × (1 − commission %), written to the ledger when
  the trip ends. The driver's share of extra charges is **guaranteed** even if
  the customer never pays them; the platform carries that loss. If ops waives
  or reduces extra charges, the ledger entry is adjusted to match. Recorded in a ledger. Ops pays drivers weekly outside the
  system (bank/UPI) and marks the payout as paid in the dashboard. No Razorpay
  Route in v1.
- GST/invoicing: out of scope for v1 (owner to confirm with accountant before
  launch).

## 11. Booking states

```
pending_payment → requested → assigned → arriving → in_progress → completed
                       │            │          │             └→ awaiting_payment → completed
                       └→ unmatched (refunded)
     cancelled (refunded) ← from requested / assigned / arriving
```

`assigned` covers the driver en route; `arriving` is set when the driver marks
they have arrived and are waiting for the OTP. Every state change is timestamped (booking events table) and pushed to the
customer, driver and admin dashboard over Socket.IO.

## 12. Admin dashboard (v1)

- **Live bookings**: list + map, filter by state; booking detail with timeline.
- **Online drivers**: map of online drivers and their status.
- **Driver approvals**: view documents, approve / reject (with reason), suspend.
- **Settings**: pricing, commission, matching parameters.
- **Payments**: payments, refunds, unpaid overtime.
- **Payouts**: amount owed per driver for a period; mark as paid.
- Admin can manually cancel a booking (with refund).

## 13. Data model (outline)

`users` (id, role, google_sub, email, name, phone, phone_verified, photo,
status) · `driver_profiles` (user_id, licence_no, licence_img, aadhaar_img,
transmissions, approval_status, reject_reason, online, last_lat, last_lng,
last_seen_at) · `cars` (id, customer_id, make, model, reg_no, transmission) ·
`bookings` (id, customer_id, car_id, driver_id, pickup_lat, pickup_lng,
pickup_address, hours_booked, state, otp, upfront_amount, overtime_amount,
started_at, ended_at, price_snapshot json) · `booking_events` · `booking_offers`
(booking_id, driver_id, round, status) · `payments` (booking_id, kind
upfront/overtime, razorpay_order_id, payment_id, amount, status) · `refunds` ·
`driver_ledger` (driver_id, booking_id, amount, type earning/payout) ·
`settings` (key, value) · `sessions`.

Document images (designer's call; owner should confirm with a lawyer before
launch): stored on the VPS disk outside the web root, **encrypted at rest**
(AES-256-GCM with the key in an env file, not in the DB or the backups), served
only to admins through the API, and every view is logged. Store only the Aadhaar
image, not the number. Images of rejected applicants are deleted 30 days after
rejection. The off-VPS backup includes the encrypted files but never the key.

## 13a. Language

English only in v1 (designer's call). All UI strings go through an i18n library
(e.g. react-i18next) from day one, so Kannada and Hindi can be added later
without rewriting screens.

## 14. Left to the builder

- Exact library choices within the stack (UI kit, state management, SMS provider,
  map component), file layout inside each app, test strategy.
- Exact UI design and copy.
- Session mechanism details, rate limiting, logging.
- Grace period on overtime (default 0).

## 15. Later (not v1)

Ratings, scheduled bookings, cancellation fees, one-way/outstation pricing,
Razorpay Route for automatic payouts, push notifications, native apps (driver
first), multi-city, GST invoices.
