# Driver Booking — Plan 1: Backend API Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A fully tested Node API (REST + Socket.IO) that implements every business rule of the v1 spec: auth, phone verification, cars, driver onboarding, pricing, payments, bookings, automatic matching, trip lifecycle, ledger and admin operations.

**Architecture:** npm-workspaces monorepo. `packages/shared` holds pricing and shared types (reused later by the three React PWAs in Plan 2). `apps/api` is a Fastify app built by `buildApp(deps)` with all external effects (clock, Google token verifier, SMS, payment gateway, realtime notifier) injected, so tests run fully offline. SQLite via Node's built-in `node:sqlite` with plain SQL migrations.

**Tech Stack:** Node ≥ 24 (dev machine has 26), TypeScript, Fastify 5, Socket.IO 4, `node:sqlite`, zod, vitest, `google-auth-library`, `razorpay`, `@fastify/cookie`, `@fastify/multipart`, `@fastify/cors`.

**Spec:** `docs/superpowers/specs/2026-12-05-driver-booking-mvp-design.md`

**Plan 2 (separate, after this lands):** customer, driver and admin React PWAs.

## Global Constraints

- Deviation from spec §5 (builder's call): `node:sqlite` + SQL migrations instead of Drizzle/better-sqlite3 — avoids native builds on Windows/Node 26 and on the VPS. Spec §14 leaves library choice to the builder. npm workspaces instead of pnpm (pnpm not installed).
- All money is integer **paise**. All timestamps are integer epoch **milliseconds** (UTC). Night window is evaluated in **IST (UTC+05:30, no DST)**.
- Bangalore only: pickup must be within **40 km** of (12.9716, 77.5946).
- Phone numbers: `^\+91[6-9]\d{9}$`.
- Roles: `customer`, `driver`, `admin`. A Google account maps to exactly one role. Admins come only from the `ADMIN_EMAILS` env allowlist.
- Dev-only shortcuts (dev login, mock payment) must be unreachable when `NODE_ENV=production`.
- Default settings (all editable by admin): `hourlyRatePaise 20000`, `nightSurchargePerHourPaise 5000`, `nightStartHour 22`, `nightEndHour 6`, `minHours 2`, `commissionPct 20`, `matchRadiiKm [3,5,8]`, `matchBatchSize 5`, `offerWindowSec 30`, `matchTimeoutSec 120`, `locationStaleSec 120`, `dropoutStaleSec 300`, `autoEndExtraHours 4`, `upfrontStartOffsetMin 30`.
- Booking states: `pending_payment, requested, assigned, arriving, in_progress, awaiting_payment, completed, unmatched, cancelled`.
- Every state change writes a `booking_events` row and calls `notifier.bookingUpdated(booking)`.

## Review Focus

1. Two drivers accept the same offer at the same instant → exactly one gets `assigned`, the other gets 409. (Task 10)
2. Payment confirmed twice (verify endpoint + webhook, or webhook retried) → booking transitions once and matching starts once. (Task 9)
3. Server restarts while bookings are `requested` → on boot they become `unmatched` and are refunded. (Task 14)
4. Customer cancels at the same moment a driver accepts → final state is consistent: either assigned or cancelled+refunded, never a cancelled booking with a driver still bound to it. (Task 10)
5. A trip that crosses midnight IST and the night window boundary is priced block-by-block correctly. (Task 1)

---

### Task 1: Monorepo scaffold and shared pricing

**Files:**
- Create: `package.json` (workspaces `apps/*`, `packages/*`; scripts `test`, `build`, `dev:api`), `tsconfig.base.json`, `.gitignore` (node_modules, dist, `*.db*`, `.env`, `data/`), `.editorconfig`
- Create: `packages/shared/package.json` (name `@dilber/shared`), `packages/shared/tsconfig.json`, `packages/shared/src/index.ts`, `packages/shared/src/pricing.ts`, `packages/shared/src/types.ts`
- Test: `packages/shared/test/pricing.test.ts`

**Interfaces:**
- Produces (`@dilber/shared`):
  - `type PricingSettings = { hourlyRatePaise: number; nightSurchargePerHourPaise: number; nightStartHour: number; nightEndHour: number; minHours: number; commissionPct: number }`
  - `type PriceBreakdown = { blocks: number; nightBlocks: number; basePaise: number; nightPaise: number; totalPaise: number }`
  - `priceBlocks(startMs: number, blocks: number, s: PricingSettings): PriceBreakdown` — each 30-min block costs `hourlyRatePaise/2`; a block overlapping the IST night window at all adds `nightSurchargePerHourPaise/2`.
  - `estimateUpfront(hours: number, startMs: number, s): PriceBreakdown` = `priceBlocks(startMs, hours*2, s)`
  - `finalPrice(bookedHours: number, startMs: number, endMs: number, s): PriceBreakdown` — `blocks = max(bookedHours*2, ceil((endMs-startMs)/30min))`
  - `driverShare(totalPaise: number, commissionPct: number): number` = `Math.floor(totalPaise * (100 - commissionPct) / 100)`
  - `BookingState` union and `Role` union (values in Global Constraints).

- [ ] **Step 1:** `git init`, create root files, `npm i -D typescript vitest @types/node` at root. Commit the spec and plan with the scaffold later in Step 6.
- [ ] **Step 2: Write the failing tests** — `S = {hourlyRatePaise:20000, nightSurchargePerHourPaise:5000, nightStartHour:22, nightEndHour:6, minHours:2, commissionPct:20}`, helper `ist(h,m,day=5)` → epoch ms of 2026-12-`day` h:m IST.

```ts
test('day trip 2h', () => expect(estimateUpfront(2, ist(12,0), S).totalPaise).toBe(40000));
test('2h from 21:30 has 3 night blocks', () => {
  const p = estimateUpfront(2, ist(21,30), S);
  expect(p.nightBlocks).toBe(3); expect(p.totalPaise).toBe(47500);
});
test('block starting 21:45 overlaps night', () => expect(priceBlocks(ist(21,45),1,S).nightBlocks).toBe(1));
test('block 05:45-06:15 is night, 06:00-06:30 is not', () => {
  expect(priceBlocks(ist(5,45),1,S).nightBlocks).toBe(1);
  expect(priceBlocks(ist(6,0),1,S).nightBlocks).toBe(0);
});
test('crosses midnight', () => expect(estimateUpfront(3, ist(23,0), S).nightBlocks).toBe(6));
test('overtime rounds up to 30 min', () => expect(finalPrice(2, ist(12,0), ist(14,10), S).totalPaise).toBe(50000));
test('early end charges booked hours', () => expect(finalPrice(2, ist(12,0), ist(13,0), S).totalPaise).toBe(40000));
test('exact end has no overtime', () => expect(finalPrice(2, ist(12,0), ist(14,0), S).blocks).toBe(4));
test('driver share', () => expect(driverShare(50000, 20)).toBe(40000));
```

- [ ] **Step 3:** Run `npx vitest run packages/shared` → FAIL (module not found).
- [ ] **Step 4:** Implement `pricing.ts`, `types.ts`, re-export from `index.ts`. Night check per block: convert block start/end to IST minutes-of-day (handle wrap past midnight); night = minutes ≥ `nightStartHour*60` or < `nightEndHour*60`; overlap if any minute in `[start, end)` is night (check start, and whether the window boundary falls inside the block).
- [ ] **Step 5:** Run `npx vitest run packages/shared` → PASS.
- [ ] **Step 6:** Commit `chore: scaffold monorepo, add spec, plan and shared pricing`.

---

### Task 2: API skeleton, config and database

**Files:**
- Create: `apps/api/package.json` (name `@dilber/api`, deps listed in Tech Stack, dev `tsx`), `apps/api/tsconfig.json`, `apps/api/.env.example`
- Create: `apps/api/src/config.ts`, `apps/api/src/db/index.ts`, `apps/api/src/db/migrations/001_init.sql`, `apps/api/src/lib/clock.ts`, `apps/api/src/lib/ids.ts`, `apps/api/src/lib/errors.ts`, `apps/api/src/app.ts`
- Test: `apps/api/test/helpers.ts`, `apps/api/test/app.test.ts`

**Interfaces:**
- Produces:
  - `type Config = { nodeEnv: 'development'|'test'|'production'; port: number; dbPath: string; googleClientId: string|null; adminEmails: string[]; razorpayKeyId: string|null; razorpayKeySecret: string|null; razorpayWebhookSecret: string|null; docsDir: string; docsEncKeyHex: string; corsOrigins: string[] }`; `loadConfig(env: NodeJS.ProcessEnv): Config` (throws if `production` and `docsEncKeyHex` missing or not 64 hex chars).
  - `openDb(path: string): DatabaseSync` — sets `journal_mode=WAL`, `foreign_keys=ON`, `busy_timeout=5000`; applies `migrations/*.sql` in order, tracked in `schema_migrations`.
  - `interface Clock { now(): number }`, `systemClock`, `class FakeClock { now(); set(ms); advance(ms) }`
  - `newId(prefix: string): string` (prefix + `_` + 16 random base32 chars)
  - `class HttpError extends Error { status: number; code: string }`, helpers `badRequest`, `forbidden`, `notFound`, `conflict`
  - `type Deps = { config; db; clock; googleVerifier; sms; payments; notifier }` and `buildApp(deps: Deps): Promise<FastifyInstance>` — registers cookie, cors, multipart, zod error handling (ZodError → 400 `{code:'validation', issues}`), HttpError → its status, `GET /health → {ok:true}`.
  - Test helper `makeTestApp(overrides?) → { app, deps, clock, sms, payments, notifier }` using `:memory:` DB and fakes (fakes defined in Tasks 3, 4, 8, 9).
- Schema (001_init.sql): tables `users(id, role, google_sub UNIQUE, email, name, photo_url, phone, phone_verified INT, status DEFAULT 'active', created_at)`, `sessions(token PK, user_id, created_at, expires_at)`, `phone_otps(user_id PK, phone, code_hash, expires_at, attempts)`, `cars(id, customer_id, make, model, reg_no, transmission CHECK IN ('manual','automatic'), created_at)`, `driver_profiles(user_id PK, licence_no, transmissions TEXT /*csv*/, approval_status DEFAULT 'incomplete', reject_reason, rejected_at, online INT DEFAULT 0, last_lat, last_lng, last_seen_at, dropouts INT DEFAULT 0)`, `driver_documents(id, driver_id, kind CHECK IN ('photo','licence','aadhaar'), file_name, iv, auth_tag, created_at)`, `doc_access_log(id, document_id, admin_id, at)`, `bookings(id, customer_id, car_id, driver_id, pickup_lat, pickup_lng, pickup_address, hours_booked, state, otp, upfront_paise, final_paise, extra_due_paise, extra_waived INT DEFAULT 0, price_snapshot TEXT, assigned_at, arrived_at, started_at, ended_at, created_at)`, `booking_events(id, booking_id, state, actor_id, note, at)`, `booking_offers(id, booking_id, driver_id, round, status CHECK IN ('pending','accepted','declined','expired','withdrawn'), created_at, UNIQUE(booking_id, driver_id))`, `payments(id, booking_id, kind CHECK IN ('upfront','extra'), order_id UNIQUE, payment_id, amount_paise, status CHECK IN ('created','captured','failed'), created_at)`, `refunds(id, payment_id, refund_id, amount_paise, created_at)`, `driver_ledger(id, driver_id, booking_id, type CHECK IN ('earning','adjustment','payout'), amount_paise, note, created_at)`, `settings(key PK, value TEXT /*json*/)`. Indexes on `bookings(state)`, `bookings(customer_id)`, `bookings(driver_id)`, `driver_profiles(online)`.

- [ ] **Step 1: Failing test** `app.test.ts`: `GET /health` → 200 `{ok:true}`; `openDb(':memory:')` twice-applied migrations don't throw and `SELECT count(*) FROM schema_migrations` = 1; `loadConfig({NODE_ENV:'production'})` throws.
- [ ] **Step 2:** `npx vitest run apps/api` → FAIL.
- [ ] **Step 3:** Implement the files above.
- [ ] **Step 4:** `npx vitest run apps/api` → PASS.
- [ ] **Step 5:** Commit `feat(api): skeleton, config, sqlite migrations`.

---

### Task 3: Authentication and sessions

**Files:**
- Create: `apps/api/src/auth/google.ts`, `apps/api/src/auth/sessions.ts`, `apps/api/src/auth/plugin.ts`, `apps/api/src/auth/routes.ts`
- Test: `apps/api/test/auth.test.ts`

**Interfaces:**
- Produces:
  - `interface GoogleVerifier { verify(idToken: string): Promise<{ sub: string; email: string; name: string; picture: string|null }> }`; `createGoogleVerifier(clientId)` (google-auth-library `verifyIdToken`); test `FakeGoogleVerifier` where token `"tok:<sub>:<email>"` verifies, anything else throws.
  - `createSession(db, userId, clock): string` (30-day expiry), `getSessionUser(db, token, clock): User|null`, `deleteSession(db, token)`.
  - Fastify decorators: `req.user: User|null` (from cookie `sid` or `Authorization: Bearer`), `requireRole(...roles: Role[])` preHandler → 401 if no user, 403 if wrong role or `status='suspended'`.
  - Routes: `POST /auth/google {idToken, role:'customer'|'driver'}` → `{token, user}` + cookie; `POST /auth/dev-login {email, role}` (404 in production); `POST /auth/logout`; `GET /me` → `{user}`.
  - Rules: email in `adminEmails` → role `admin` regardless of `role` param. Existing user logging in with a different requested role → 409 `role_mismatch`. New driver → also inserts `driver_profiles` row (`approval_status 'incomplete'`).

- [ ] **Step 1: Failing tests:** new customer login creates user and returns token usable on `GET /me`; same sub with `role:'driver'` → 409; admin-allowlisted email → role admin; bad token → 401; `/auth/dev-login` → 404 when `nodeEnv:'production'`; logout invalidates token; expired session (advance FakeClock 31 days) → 401.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `feat(api): google auth, sessions, roles`.

---

### Task 4: Phone verification

**Files:**
- Create: `apps/api/src/sms/sender.ts`, `apps/api/src/users/phone.ts`, `apps/api/src/users/routes.ts`
- Test: `apps/api/test/phone.test.ts`

**Interfaces:**
- Produces: `interface SmsSender { send(phone: string, text: string): Promise<void> }`, `ConsoleSmsSender` (logs), test `FakeSms { sent: {phone,text}[] }`.
- Routes (customer|driver): `POST /me/phone/send {phone}` → generates 6-digit code, stores sha256 hash, 10-min expiry, attempts 0, sends `"Your Dilber code is 123456"`; rate limit: 60 s between sends (429). `POST /me/phone/verify {code}` → sets `phone`, `phone_verified=1`; wrong code increments attempts; 5 wrong → 429 until a new code is sent; expired → 400 `otp_expired`.
- Produces `requireVerifiedPhone` preHandler (403 `phone_unverified`) used by later tasks.

- [ ] **Step 1: Failing tests:** invalid phone `"9876543210"` → 400; send then verify with code parsed from `FakeSms.sent` → `/me` shows verified; wrong code ×5 then correct → 429; resend within 60 s → 429; verify after 11 min → 400 `otp_expired`.
- [ ] **Step 2–4:** Run FAIL → implement → run PASS.
- [ ] **Step 5:** Commit `feat(api): phone OTP verification`.

---

### Task 5: Settings

**Files:**
- Create: `apps/api/src/settings/store.ts`, `apps/api/src/admin/settings-routes.ts`
- Test: `apps/api/test/settings.test.ts`

**Interfaces:**
- Produces: `type Settings = PricingSettings & { matchRadiiKm: number[]; matchBatchSize: number; offerWindowSec: number; matchTimeoutSec: number; locationStaleSec: number; dropoutStaleSec: number; autoEndExtraHours: number; upfrontStartOffsetMin: number }`; `DEFAULT_SETTINGS`; `getSettings(db): Settings` (defaults merged with stored); `updateSettings(db, patch: Partial<Settings>): Settings` (zod-validated: positive ints, `commissionPct` 0–100, hours 0–23, radii ascending non-empty).
- Routes: `GET /settings/public` (anyone: pricing fields + `minHours`), `GET /admin/settings`, `PATCH /admin/settings` (admin).

- [ ] **Step 1: Failing tests:** defaults returned; patch `hourlyRatePaise: 25000` persists; `commissionPct: 150` → 400; non-admin PATCH → 403.
- [ ] **Step 2–4:** FAIL → implement → PASS. **Step 5:** Commit `feat(api): settings store`.

---

### Task 6: Customer cars

**Files:**
- Create: `apps/api/src/cars/routes.ts`
- Test: `apps/api/test/cars.test.ts`

**Interfaces:**
- Routes (customer, verified phone): `GET /cars`, `POST /cars {make, model, regNo, transmission}` (regNo uppercased, spaces stripped), `DELETE /cars/:id` (only own; 409 if car has a booking not in `completed|unmatched|cancelled`).
- Produces `getOwnCar(db, customerId, carId): Car` (404 if not owned).

- [ ] **Step 1: Failing tests:** add/list/delete own car; other customer's car → 404; unverified phone → 403.
- [ ] **Step 2–4:** FAIL → implement → PASS. **Step 5:** Commit `feat(api): customer cars`.

---

### Task 7: Driver onboarding, encrypted documents, approvals

**Files:**
- Create: `apps/api/src/drivers/docs-store.ts`, `apps/api/src/drivers/routes.ts`, `apps/api/src/admin/driver-routes.ts`
- Test: `apps/api/test/drivers.test.ts`, `apps/api/test/docs-store.test.ts`

**Interfaces:**
- Produces:
  - `encryptBuffer(buf: Buffer, keyHex: string): {data: Buffer; iv: string; authTag: string}`, `decryptBuffer(data, iv, authTag, keyHex): Buffer` (AES-256-GCM).
  - `saveDocument(db, config, driverId, kind, buf): string` (writes `<docsDir>/<id>.bin`), `readDocument(db, config, docId, adminId, clock): Buffer` (logs to `doc_access_log`), `purgeRejectedDocuments(db, config, clock)` — deletes files+rows for drivers with `approval_status='rejected'` and `rejected_at` older than 30 days.
- Routes (driver, verified phone): `GET /driver/profile`, `PUT /driver/profile {licenceNo, transmissions: ('manual'|'automatic')[]}`, `POST /driver/documents/:kind` (multipart, image/jpeg|png|webp, ≤ 5 MB). Profile becomes `pending_approval` when licenceNo, ≥1 transmission and all three document kinds are present.
- Admin routes: `GET /admin/drivers?status=`, `GET /admin/drivers/:id`, `GET /admin/documents/:docId` (streams decrypted image), `POST /admin/drivers/:id/approve`, `POST /admin/drivers/:id/reject {reason}`, `POST /admin/drivers/:id/suspend`, `POST /admin/drivers/:id/unsuspend`.

- [ ] **Step 1: Failing tests:** encrypt/decrypt round-trip and tamper (flip a byte) throws; file on disk ≠ plaintext; profile stays `incomplete` until all docs uploaded then `pending_approval`; 6 MB upload → 400; pdf → 400; admin approve → `approved`; reject stores reason and `rejected_at`; document view writes access-log row; purge after 31 days removes file, not before; driver can't read `/admin/documents/*` → 403.
- [ ] **Step 2–4:** FAIL → implement (tests use a temp `docsDir`) → PASS. **Step 5:** Commit `feat(api): driver onboarding and encrypted documents`.

---

### Task 8: Payment gateway

**Files:**
- Create: `apps/api/src/payments/gateway.ts`, `apps/api/src/payments/razorpay.ts`, `apps/api/src/payments/mock.ts`
- Test: `apps/api/test/gateway.test.ts`

**Interfaces:**
- Produces:
  - `interface PaymentGateway { readonly mode: 'razorpay'|'mock'; keyId: string|null; createOrder(amountPaise: number, receipt: string): Promise<{orderId: string}>; verifyCheckoutSignature(p: {orderId: string; paymentId: string; signature: string}): boolean; verifyWebhook(rawBody: string, signature: string): boolean; refund(paymentId: string, amountPaise: number): Promise<{refundId: string}> }`
  - `RazorpayGateway(keyId, keySecret, webhookSecret)` — signature = HMAC-SHA256(`orderId|paymentId`, keySecret) hex; webhook = HMAC-SHA256(rawBody, webhookSecret); compare with `timingSafeEqual`.
  - `MockGateway` — orders `order_mock_<n>`, valid signature is `"mock_sig"`, webhook signature `"mock_webhook"`, records `refunds: {paymentId, amountPaise}[]` and `orders`.
  - `createGateway(config): PaymentGateway` — Razorpay when key id+secret set, else Mock (and refuse Mock in production: throw).

- [ ] **Step 1: Failing tests:** Razorpay signature verifies a known HMAC computed in the test and rejects a modified one; webhook verify likewise; `createGateway` returns mock without keys and throws in production without keys.
- [ ] **Step 2–4:** FAIL → implement → PASS. **Step 5:** Commit `feat(api): payment gateway abstraction`.

---

### Task 9: Bookings — create, pay, cancel

**Files:**
- Create: `apps/api/src/realtime/notifier.ts`, `apps/api/src/bookings/repo.ts`, `apps/api/src/bookings/service.ts`, `apps/api/src/bookings/routes.ts`, `apps/api/src/payments/routes.ts`, `apps/api/src/lib/geo.ts`
- Test: `apps/api/test/bookings.test.ts`

**Interfaces:**
- Produces:
  - `interface Notifier { bookingUpdated(b: Booking): void; offerNew(driverId: string, offer: OfferView): void; offerWithdrawn(driverId: string, bookingId: string): void; driverLocation(bookingId: string, lat: number, lng: number): void; adminAlert(kind: string, payload: object): void }`; test `FakeNotifier` records calls.
  - `haversineKm(a: {lat,lng}, b: {lat,lng}): number`; `inBangalore(p): boolean` (≤ 40 km from 12.9716, 77.5946).
  - `transition(db, clock, notifier, bookingId, from: BookingState[], to: BookingState, actorId: string|null, patch?: Partial<BookingRow>, note?: string): Booking|null` — single `UPDATE … WHERE id=? AND state IN (…)`; returns null if 0 rows changed; writes event, notifies.
  - `class BookingService` (constructor `{db, clock, notifier, payments, matching}` — `matching` is the `Matcher` interface from Task 10: `{ start(bookingId: string, exclude?: string[]): void; stop(bookingId: string): void }`):
    - `create(customerId, {carId, lat, lng, address, hours}): Promise<{booking, order: {orderId, amountPaise, keyId, mode}}>` — validates own car, `hours` integer ≥ `minHours` and ≤ 12, `inBangalore`, no booking of this customer in `awaiting_payment` (409 `unpaid_extra`) or any active state (409 `active_booking`); price via `estimateUpfront(hours, now + upfrontStartOffsetMin, settings)`; stores `price_snapshot` (settings JSON) and 4-digit `otp`; state `pending_payment`; payment row kind `upfront`.
    - `confirmPayment(orderId, paymentId): Promise<Booking>` — idempotent: if payment already `captured`, return current booking unchanged. Upfront → `requested` and `matching.start(id)`. Extra → `completed`.
    - `cancel(actor: User, bookingId): Promise<Booking>` — customer (own) or admin; allowed from `pending_payment, requested, assigned, arriving`; `matching.stop`; withdraws pending offers; refunds captured upfront in full; → `cancelled`.
    - `refundUpfront(bookingId)` (used by unmatched path too).
  - Routes: `POST /bookings`, `GET /bookings` (customer's, newest first), `GET /bookings/:id` (customer owner, assigned driver, or admin; customer view includes `otp` and driver `{name, photoUrl, phone}` once assigned; driver view never includes `otp`), `POST /bookings/:id/cancel`, `POST /payments/verify {orderId, paymentId, signature}`, `POST /payments/webhook` (raw body; handles `payment.captured` → `confirmPayment`), `POST /payments/mock-pay {orderId}` (only when gateway mode is mock and not production → `confirmPayment(orderId, 'pay_mock_<n>')`).
- In this task, tests pass a `FakeMatcher` recording `start/stop` calls.

- [ ] **Step 1: Failing tests:** create → `pending_payment` with `upfront_paise` 40000 for 2 h at 12:00 IST; hours 1 → 400; pickup in Mysuru (12.2958, 76.6394) → 400 `outside_service_area`; mock-pay → `requested` and `FakeMatcher.start` called once; **verify + webhook for same order → one `requested` event and one `start` call** (Review Focus 2); bad signature → 400; cancel in `requested` → `cancelled`, `MockGateway.refunds` has 40000, `stop` called; cancel `in_progress` → 409; another customer's booking → 404; driver view of booking lacks `otp`.
- [ ] **Step 2–4:** FAIL → implement → PASS. **Step 5:** Commit `feat(api): bookings, payments, cancellation`.

---

### Task 10: Matching engine

**Files:**
- Create: `apps/api/src/matching/engine.ts`, `apps/api/src/matching/offers-routes.ts`
- Test: `apps/api/test/matching.test.ts`

**Interfaces:**
- Consumes: `transition`, `Notifier`, `getSettings`, `haversineKm`, `BookingService.refundUpfront`.
- Produces:
  - `interface Matcher { start(bookingId: string, exclude?: string[]): void; stop(bookingId: string): void }`
  - `class MatchingEngine implements Matcher` (constructor `{db, clock, notifier, onUnmatched: (bookingId) => Promise<void>, timers?: {setTimeout, clearTimeout}}`).
    - Eligible drivers: `approval_status='approved'`, user `status='active'`, `online=1`, `last_seen_at ≥ now − locationStaleSec`, no booking in `assigned|arriving|in_progress`, transmissions include the car's, not in `exclude`, no existing offer row for this booking.
    - Round r uses `matchRadiiKm[min(r, len−1)]`; picks up to `matchBatchSize` nearest; inserts `pending` offers; `notifier.offerNew` each. After `offerWindowSec`: pending offers → `expired` (+ `offerWithdrawn`), next round. When elapsed ≥ `matchTimeoutSec` with booking still `requested` → `transition(… → 'unmatched')`, `onUnmatched(id)`.
    - A round with zero eligible drivers still waits `offerWindowSec` before the next round.
  - `accept(driverId, bookingId): Booking` — driver must have a `pending` offer; then `transition(['requested'] → 'assigned', {driver_id, assigned_at})`; null → 409 `already_taken`; on success other pending offers → `withdrawn` + notify, timers cleared, offer → `accepted`.
  - `decline(driverId, bookingId)` → offer `declined`.
  - Routes (approved driver): `GET /driver/offers` (pending offers with pickup, distance km, hours, transmission, estimated earning = `driverShare(upfront, commissionPct)`), `POST /driver/offers/:bookingId/accept`, `POST /driver/offers/:bookingId/decline`.

- [ ] **Step 1: Failing tests** (vitest fake timers + FakeClock advanced together; helper seeds approved online drivers at given coordinates):
  - nearest 5 of 7 drivers within 3 km get offers; driver at 4 km gets an offer only in round 2 after 30 s.
  - automatic-only driver not offered a manual car.
  - driver with stale location (last seen 3 min ago) not offered.
  - **two accepts on the same booking → first 200, second 409; booking driver is the first** (Review Focus 1).
  - accept withdraws others' offers (`FakeNotifier.offerWithdrawn` called for each).
  - no driver accepts → after 120 s booking `unmatched` and `onUnmatched` called once.
  - **cancel then accept → accept returns 409, booking stays `cancelled` with `driver_id` null; accept then cancel → `cancelled`, refund issued, driver free for a new offer** (Review Focus 4).
  - `start(id, ['drv_x'])` never offers `drv_x`.
- [ ] **Step 2–4:** FAIL → implement → PASS. **Step 5:** Commit `feat(api): automatic matching engine`.

---

### Task 11: Trip lifecycle, extra charges, ledger

**Files:**
- Create: `apps/api/src/trips/service.ts`, `apps/api/src/trips/routes.ts`, `apps/api/src/ledger/ledger.ts`
- Test: `apps/api/test/trips.test.ts`

**Interfaces:**
- Consumes: `transition`, `finalPrice`, `driverShare`, `PaymentGateway`, `Matcher`.
- Produces:
  - `recordEarning(db, clock, driverId, bookingId, amountPaise)`, `adjustEarning(db, clock, driverId, bookingId, deltaPaise, note)`, `recordPayout(db, clock, driverId, amountPaise, note)`, `driverBalance(db, driverId): {earnedPaise, paidPaise, owedPaise}`, `owedByDriver(db, fromMs, toMs): {driverId, name, earnedPaise, paidPaise, owedPaise}[]`.
  - `class TripService` (`{db, clock, notifier, payments, matching}`):
    - `arrived(driverId, bookingId)` `assigned → arriving`.
    - `start(driverId, bookingId, otp)` `arriving → in_progress`, `started_at`; wrong otp → 400 `wrong_otp`; 5 wrong attempts on a booking → 429 and `adminAlert('otp_lockout')`.
    - `end(actor: User | 'system', bookingId)` — driver (assigned) or customer (owner) or system; `in_progress →`; computes `finalPrice(hours_booked, started_at, now, price_snapshot)`; writes `final_paise`; `recordEarning(driverShare(final, snapshot.commissionPct))` (guaranteed, spec §10); `extra = final − upfront`; if `extra > 0` → create order kind `extra`, state `awaiting_payment`, `extra_due_paise`; else `completed`.
    - `dropout(driverId, bookingId, reason)` from `assigned|arriving` → `requested`, `driver_id` null, `dropouts+1`, event note = reason, `matching.start(id, [driverId])`, `adminAlert('dropout')`.
    - `adjustEndTime(adminId, bookingId, endedAtMs)` and `waiveExtra(adminId, bookingId)` — only in `awaiting_payment`; recompute final / set extra to 0 → `completed`; `adjustEarning` by the delta in driver share.
    - `sweep()` (called every 30 s by server): auto-end `in_progress` bookings where `now ≥ started_at + (hours_booked + autoEndExtraHours) h` (actor system, `adminAlert('auto_end')`); auto-dropout `assigned` bookings whose driver `last_seen_at < now − dropoutStaleSec`; set `online=0` for drivers with `last_seen_at < now − locationStaleSec`.
  - Routes: driver `POST /driver/bookings/:id/arrived`, `/start {otp}`, `/end`, `/dropout {reason}`, `GET /driver/bookings/current`, `GET /driver/earnings` (balance + last 50 ledger rows); customer `POST /bookings/:id/end`, `POST /bookings/:id/pay-extra` → `{orderId, amountPaise, keyId, mode}` (existing extra order).

- [ ] **Step 1: Failing tests:** full happy path assigned → arriving → OTP → end exactly at 2 h → `completed`, ledger earning 32000 (40000 × 80%); wrong OTP → 400, 5 wrong → 429; end at 2 h 10 m → `awaiting_payment`, `extra_due_paise` 10000, earning 40000; paying extra via mock-pay → `completed`; customer can end trip; other driver can't start/end → 404; waive → `completed`, earning adjusted to 32000; adjust end time to 2 h → extra 0 → `completed`; sweep at booked + 4 h → auto-ended; dropout → `requested`, matching started excluding driver, `dropouts` = 1; sweep with driver silent 6 min on assigned booking → auto-dropout; new booking while `awaiting_payment` → 409 `unpaid_extra`.
- [ ] **Step 2–4:** FAIL → implement → PASS. **Step 5:** Commit `feat(api): trip lifecycle, extra charges, ledger`.

---

### Task 12: Realtime and driver presence

**Files:**
- Create: `apps/api/src/realtime/io.ts`, `apps/api/src/drivers/presence.ts`
- Test: `apps/api/test/realtime.test.ts`

**Interfaces:**
- Consumes: `getSessionUser`, `Notifier`.
- Produces:
  - `attachRealtime(httpServer, deps): { notifier: Notifier; io: Server }` — handshake auth `{token}` (or `sid` cookie) → user; joins `user:<id>`; admins join `admins`. `bookingUpdated` → emits `booking:update` to customer, driver (without otp) and `admins`; `offerNew` → `offer:new` to driver; `offerWithdrawn` → `offer:withdrawn`; `driverLocation` → `driver:location` to booking's customer and `admins`; `adminAlert` → `admin:alert`.
  - `setOnline(db, clock, driverId, online: boolean)` (only approved drivers, else 403), `updateLocation(db, clock, notifier, driverId, lat, lng)` — sets `last_lat/lng/last_seen_at`; forwards to customer if the driver has a booking in `assigned|arriving|in_progress`.
  - REST: `POST /driver/online`, `POST /driver/offline`. Socket client→server: `driver:location {lat, lng}` (validated numbers, ignored for non-drivers).
- [ ] **Step 1: Failing tests** (real server on port 0 + `socket.io-client`): unauthenticated socket rejected; customer receives `booking:update` after their booking changes; driver location emit reaches the assigned customer; unapproved driver going online → 403.
- [ ] **Step 2–4:** FAIL → implement → PASS. **Step 5:** Commit `feat(api): realtime events and driver presence`.

---

### Task 13: Admin operations

**Files:**
- Create: `apps/api/src/admin/ops-routes.ts`
- Test: `apps/api/test/admin.test.ts`

**Interfaces:**
- Routes (admin): `GET /admin/bookings?state=&from=&to=` (with customer, driver, car summary), `GET /admin/bookings/:id` (+ events, offers, payments, refunds), `POST /admin/bookings/:id/cancel` (BookingService.cancel), `POST /admin/bookings/:id/requeue` (from `assigned|arriving` → `requested`, `matching.start` excluding current driver), `POST /admin/bookings/:id/adjust-end {endedAt}`, `POST /admin/bookings/:id/waive-extra`, `GET /admin/drivers/online` (id, name, lat, lng, last_seen_at, current booking state), `GET /admin/payments?from=&to=`, `GET /admin/unpaid-extra`, `GET /admin/payouts?from=&to=` (`owedByDriver`), `POST /admin/payouts {driverId, amountPaise, note}` (`recordPayout`; amount ≤ owed else 400).
- [ ] **Step 1: Failing tests:** list filters by state; detail includes events in order; requeue sends booking back to matching; payouts show owed 32000 after one trip, recording 32000 payout → owed 0, recording more → 400; non-admin → 403 on every `/admin/*` route (loop over route list).
- [ ] **Step 2–4:** FAIL → implement → PASS. **Step 5:** Commit `feat(api): admin operations`.

---

### Task 14: Server entry, startup recovery, deployment

**Files:**
- Create: `apps/api/src/server.ts`, `apps/api/src/recovery.ts`, `deploy/nginx.conf.example`, `deploy/ecosystem.config.cjs`, `deploy/backup.sh`, `README.md`
- Test: `apps/api/test/recovery.test.ts`

**Interfaces:**
- Produces:
  - `recoverOnBoot(deps, bookingService): Promise<number>` — every booking in `requested` → `unmatched` (note `server_restart`) and `refundUpfront`; returns count.
  - `server.ts`: `loadConfig(process.env)` → `openDb` → real deps (`createGoogleVerifier`, `ConsoleSmsSender`, `createGateway`) → `buildApp` → `attachRealtime` → `recoverOnBoot` → `setInterval(trip.sweep, 30_000)` and daily `purgeRejectedDocuments` → listen on `config.port`. Graceful SIGTERM: stop intervals, close io and db.
  - `deploy/`: Nginx server blocks for `api.` (proxy incl. websocket upgrade headers to `127.0.0.1:4000`), `app.`, `driver.`, `admin.` (static roots `/var/www/dilber/{customer,driver,admin}` with SPA fallback), Let's Encrypt comments; pm2 ecosystem running `node --env-file=.env dist/server.js`; `backup.sh` doing `sqlite3 $DB ".backup $DEST/dilber-$(date +%F).db"`, copying the encrypted docs dir, keeping 14 days.
  - `README.md`: local dev (`npm install`, copy `.env.example`, `npm run dev:api`, dev login and mock payment usage), env vars, VPS deployment steps, the external accounts still needed (Razorpay KYC, Google OAuth client, DLT SMS) and the PWA foreground-only limitation.
- [ ] **Step 1: Failing test:** seed two `requested` bookings with captured payments → `recoverOnBoot` returns 2, both `unmatched`, two refunds in `MockGateway.refunds` (Review Focus 3).
- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5:** `npm run build` succeeds; `npm test` all green; `npm run dev:api` then `curl localhost:4000/health` → `{"ok":true}`.
- [ ] **Step 6:** Commit `feat(api): server entry, boot recovery, deployment files`.
