# Driver Booking — Plan 2: Web Apps Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Customer PWA, driver PWA and admin dashboard on top of the existing API, plus the small API additions they need, usable end to end locally (dev login + mock pay) and deployable to the VPS.

**Architecture:** npm workspaces. New `packages/web-kit` (theme, UI components, API client, auth, socket, map, i18n, formatting) shared by `apps/customer`, `apps/driver`, `apps/admin` (React + Vite). Each app talks to `/api/*` on its own origin; Vite dev server and Nginx proxy that path (and `/api/socket.io`) to the API with the prefix stripped.

**Tech Stack:** React 19, Vite 8 + `@vitejs/plugin-react`, React Router, TanStack Query 5, `socket.io-client`, Leaflet + react-leaflet, `vite-plugin-pwa`, react-i18next, Vitest + jsdom + Testing Library. Plain CSS with custom properties.

**Spec:** `docs/superpowers/specs/2026-12-05-driver-booking-apps-design.md` (product rules: `docs/superpowers/specs/2026-12-05-driver-booking-mvp-design.md`)

## Global Constraints

- Look "Warm and local": tokens `--cream #fbf4ea`, `--paper #fffaf3`, `--line #f0dcc4`, `--sand #f6e3cc`, `--ink #3b2417`, `--terracotta #c2522d`, `--marigold #e29b2d`, `--green #2f7d4f`, `--blue #3b6ea8`; wordmark Georgia serif; pill buttons, 18–22 px card radius. Values as in the approved mockups.
- Product name constant `APP_NAME = 'Dilber'`, driver app `'Dilber Driver'` (one place: `packages/web-kit/src/brand.ts`).
- All user-facing strings go through i18n (`t('key')`), English only.
- Money in API is paise; display with `formatRupees`. Times are epoch ms; display in IST.
- Apps call only relative `/api/...`; Socket.IO `path: '/api/socket.io'`. Dev ports: API 4000, customer 5173, driver 5174, admin 5175.
- Dev login + mock pay shown only when `GET /config/public` says `devTools: true` / `paymentsMode: 'mock'`.
- Every admin action that moves money (cancel/refund, waive, adjust end, payout, refund retry) needs a confirm dialog showing the amount.
- Desktop admin ≥ 1024 px; customer/driver designed for 360–430 px phones.
- Tests: `npx vitest run` from root runs api (node env) and web (jsdom env) projects.

## Review Focus

1. Socket reconnects after a network drop → app refetches REST state and the screen shows the true booking state, not a stale one. (Task 3)
2. Driver app left online in a background tab → wake lock lost; on return it is re-acquired and the "may have missed jobs" banner shows. (Task 9)
3. Offer withdrawn or expired while the takeover is open → takeover closes with the right message and Accept can't be sent late. (Task 9)
4. Customer reloads during `pending_payment` → "Pay now" reuses the existing order (no new booking). (Tasks 1, 6)
5. Rejected driver re-uploads → back in the approval queue, admin list marks re-submission. (Tasks 1, 8, 12)

---

### Task 1: API additions for the apps

**Files:**
- Create: `apps/api/src/config-routes.ts`
- Modify: `apps/api/src/app.ts`, `apps/api/src/bookings/routes.ts`, `apps/api/src/bookings/service.ts`, `apps/api/src/trips/service.ts`, `apps/api/src/admin/ops-routes.ts`, `apps/api/src/admin/driver-routes.ts`, `apps/api/src/drivers/profile.ts`, `apps/api/src/drivers/presence.ts`, `apps/api/src/drivers/docs-store.ts`, `apps/api/src/realtime/io.ts`, `apps/api/src/realtime/notifier.ts`, `apps/api/src/recovery.ts`, `apps/api/src/db/migrations/002_resubmitted.sql`
- Test: `apps/api/test/app-additions.test.ts`

**Interfaces (produces):**
- `GET /config/public` → `{ googleClientId: string|null, devTools: boolean, paymentsMode: 'mock'|'razorpay', razorpayKeyId: string|null }`.
- Customer/admin booking view gains `pricing: { hourlyRatePaise, nightSurchargePerHourPaise, nightStartHour, nightEndHour, minHours, commissionPct }` (from the snapshot; driver view does not get it).
- `GET /bookings/:id/pay` (customer owner, state `pending_payment`) → `OrderInfo` of the existing `created` upfront order; 409 `not_payable` otherwise.
- Wrong OTP → 400 `{code:'wrong_otp', message, triesLeft: number}` (`5 - attempts`). Implement via `HttpError` gaining optional `extra: object` merged into the JSON body.
- Admin booking detail `refunds[]` items: `{ id, refundId, amountPaise, status: 'pending'|'failed'|'done', createdAt }`.
- `refund_unconfirmed` alert payload includes `bookingId`.
- Notifier gains `driverPresence(driverId: string, lat: number, lng: number)`; `updateLocation` calls it for every ping; socket notifier emits `driver:presence {driverId, lat, lng}` to `admins`.
- Rejected re-apply: `refreshCompleteness` also handles `rejected` → `pending_approval`/`incomplete`, clears `reject_reason`, `rejected_at`, sets `resubmitted = 1` (new column, migration 002, default 0; cleared on approve/reject). Admin driver list/detail include `resubmitted`.
- `GET /bookings/:id/driver-photo` (customer owner; state `assigned|arriving|in_progress`) → image bytes with `cache-control: no-store`; logs access with viewer id. `readDocument` renamed param `adminId` → `viewerId`. 404 when no photo or wrong state.

- [ ] **Step 1: Failing tests** in `app-additions.test.ts`: config/public in test env → `{devTools:true, paymentsMode:'mock', googleClientId:null, razorpayKeyId:null}`; customer booking view has `pricing.hourlyRatePaise === 20000`, driver view has no `pricing`; `GET /bookings/:id/pay` returns same `orderId` as creation and 409 after payment; wrong OTP body `triesLeft` 4 then 3; refund row status `done` after cancel, `failed` after a throwing gateway; `refund_unconfirmed` alert has `bookingId`; driver socket ping produces `driverPresence` call (FakeNotifier) even with no booking; rejected driver re-uploading photo → `pending_approval`, `reject_reason` null, `resubmitted` 1 in `/admin/drivers`; driver-photo: 200 + JPEG bytes for assigned customer, 404 for another customer, 404 after `completed`, access-log row with customer id.
- [ ] **Step 2:** `npx vitest run apps/api` → new tests FAIL.
- [ ] **Step 3:** Implement. Add `driverPresence` to `FakeNotifier`, `RelayNotifier`, `noopNotifier`.
- [ ] **Step 4:** `npx vitest run apps/api` → all PASS; `npm run build` clean.
- [ ] **Step 5:** Commit `feat(api): additions for web apps`.

---

### Task 2: web-kit foundation (tooling, theme, formatting, API client)

**Files:**
- Modify: root `package.json` (scripts `dev:customer`, `dev:driver`, `dev:admin`, `build:apps`; `build` also type-checks web packages), `vitest.config.ts` → `test.projects`: `api` (node, `apps/api/test`, `packages/shared/test`) and `web` (jsdom, `packages/web-kit/test`, `apps/{customer,driver,admin}/test`, setup file `packages/web-kit/test/setup.ts` with `@testing-library/jest-dom`).
- Create: `packages/web-kit/package.json` (`@dilber/web-kit`, exports `./src/index.ts`, `./styles.css`), `tsconfig.json` (jsx react-jsx, DOM lib), `src/brand.ts`, `src/theme.css`, `src/format.ts`, `src/api.ts`, `src/i18n.ts`, `src/locales/en.json`, `src/index.ts`
- Test: `packages/web-kit/test/format.test.ts`, `packages/web-kit/test/api.test.ts`

**Interfaces (produces):**
- `formatRupees(paise: number): string` → `'₹1,280'` (en-IN grouping, drop `.00`, keep paise when non-zero: `'₹12.50'`).
- `formatDuration(ms: number): string` → `'2 h 14 min'`, `'45 min'`, `'0 min'`.
- `formatClock(ms: number): string` → `'1:42:10'` (h:mm:ss, used by timers).
- `formatIstDateTime(ms: number): string` → `'5 Dec, 9:30 pm'`.
- `class ApiError extends Error { status: number; code: string; extra: Record<string, unknown> }`.
- `api<T>(path: string, opts?: { method?, body?: unknown, form?: FormData }): Promise<T>` — prefixes `/api`, `credentials: 'include'`, JSON in/out, 204 → `null`, non-2xx → `ApiError` from `{code,message,...extra}`, network failure → `ApiError(0,'network')`.
- `errorMessage(e: unknown, t): string` — i18n key `errors.<code>` else `errors.generic`.
- `initI18n()`; `en.json` holds all strings namespaced `common.*`, `errors.*`, `customer.*`, `driver.*`, `admin.*`.

- [ ] **Step 1: Failing tests:** `formatRupees(128000)` → `'₹1,280'`, `formatRupees(1250)` → `'₹12.50'`, `formatRupees(10000000)` → `'₹1,00,000'`; `formatDuration(8040000)` → `'2 h 14 min'`; `formatClock(6130000)` → `'1:42:10'`; `formatIstDateTime(Date.UTC(2026,11,5,16,0))` → `'5 Dec, 9:30 pm'`; `api` with mocked `fetch`: sends `/api/x` with credentials include; 409 `{code:'role_mismatch',message:'m'}` → `ApiError` status 409 code `role_mismatch`; `{code:'wrong_otp',triesLeft:3}` → `extra.triesLeft === 3`; fetch rejection → code `network`; 204 → `null`.
- [ ] **Step 2:** `npm i -D -w packages/web-kit` / root: `jsdom @testing-library/react @testing-library/jest-dom @testing-library/user-event`; deps `react react-dom @tanstack/react-query react-router socket.io-client leaflet react-leaflet i18next react-i18next`, dev `@types/react @types/react-dom @types/leaflet`. Run `npx vitest run --project web` → FAIL.
- [ ] **Step 3:** Implement. `theme.css` defines tokens, base typography, `.card`, `.btn` (`.btn-accent`, `.btn-ghost`, `.btn-danger`), `.sheet`, `.lbl`, `.wordmark`, form inputs, focus rings, `prefers-reduced-motion`.
- [ ] **Step 4:** PASS; `npm run build` clean. **Step 5:** Commit `feat(web-kit): tooling, theme, formatting, api client`.

---

### Task 3: web-kit auth, phone verification, live updates

**Files:**
- Create: `packages/web-kit/src/query.ts`, `src/config.ts`, `src/auth.tsx`, `src/LoginScreen.tsx`, `src/VerifyPhoneScreen.tsx`, `src/socket.tsx`, `src/ConnectionBanner.tsx`
- Test: `packages/web-kit/test/auth.test.tsx`, `test/socket.test.tsx`

**Interfaces (produces):**
- `createQueryClient(): QueryClient`; `usePublicConfig(): UseQueryResult<PublicConfig>`.
- `AuthProvider({ role: 'customer'|'driver'|'admin', children })`, `useAuth(): { user: User|null; loading: boolean; loginWithGoogle(idToken): Promise<void>; devLogin(email): Promise<void>; logout(): Promise<void>; refresh(): Promise<void> }` (`User` from `GET /me`). Google login sends `role: 'customer'` when app role is admin.
- `RequireAuth({ children, needPhone?: boolean })` — redirects to `/login`, then `/verify-phone` when `needPhone && !user.phoneVerified`; shows "This account is a <role>" with logout when `user.role` ≠ app role.
- `LoginScreen` — wordmark, Google Identity Services button (script `https://accounts.google.com/gsi/client` loaded on demand, only when `googleClientId`), dev-login email form when `devTools`; shows `role_mismatch` message.
- `VerifyPhoneScreen` — `+91` prefixed 10-digit input → `POST /me/phone/send`; 6-digit code → `POST /me/phone/verify`; resend disabled for 60 s with countdown; API errors via `errorMessage`.
- `SocketProvider({ children, onEvent?: (name, payload) => void })` — connects when `user` exists (`io({ path: '/api/socket.io', withCredentials: true })`); `useSocket(): { socket: Socket|null; connected: boolean }`; default handlers: `booking:update` → `setQueryData(['booking', id], b)` + invalidate `['bookings']`, `['driver','current']`; on `connect` after a disconnect → `queryClient.invalidateQueries()` (REST is truth). `useSocketEvent(name, handler)` hook.
- `ConnectionBanner` — shows "Reconnecting…" while disconnected for > 2 s after having connected once.

- [ ] **Step 1: Failing tests:** RequireAuth redirects to `/login` with no user (mock api 401), to `/verify-phone` when unverified and `needPhone`; dev-login form hidden when `devTools:false`, visible when true and calls `/auth/dev-login` with app role (admin app → `role:'admin'`); VerifyPhone: send then verify calls endpoints in order, resend button disabled showing `60`, `wrong_code` error rendered; socket test with a fake socket object (inject via `SocketProvider` prop `connect?: () => SocketLike`): `booking:update` updates `['booking',id]` cache; disconnect→connect invalidates all queries (spy).
- [ ] **Step 2–4:** FAIL → implement → PASS. **Step 5:** Commit `feat(web-kit): auth, phone verification, live updates`.

---

### Task 4: web-kit UI components and map

**Files:**
- Create: `packages/web-kit/src/ui/{Button,Card,Sheet,Stepper,OtpTiles,OtpInput,Timer,ConfirmDialog,Spinner,EmptyState,StatusPill}.tsx`, `src/map/MapView.tsx`, `src/map/geocode.ts`, `src/map/leaflet.css` import
- Test: `packages/web-kit/test/ui.test.tsx`, `test/geocode.test.ts`

**Interfaces (produces):**
- `Stepper({ value, min, max, onChange, suffix })`; `OtpTiles({ code })` (four large terracotta tiles, `aria-label="Code 4 8 2 7"`); `OtpInput({ length, onComplete, error?, disabled? })` (numeric keypad, auto-advance, shake on error); `Timer({ since: number, now?: () => number })` re-renders each second showing `formatClock(now - since)`; `ConfirmDialog({ open, title, body, confirmLabel, danger?, onConfirm, onCancel })` (focus trap, Esc closes); `StatusPill({ state })` (label + colour per booking state).
- `MapView({ center, zoom?, markers: {id, lat, lng, kind: 'pickup'|'driver-free'|'driver-busy'|'waiting'|'me'}[], draggablePin?: {lat,lng, onMove}, fitToMarkers?, className })` — OSM tiles `https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png` with attribution; markers as coloured `divIcon`s (no image assets).
- `geocode(query: string, signal?): Promise<{label: string; lat: number; lng: number}[]>` — Nominatim `/search?format=json&countrycodes=in&viewbox=77.35,13.20,77.85,12.75&bounded=1&limit=5&q=`; returns `[]` for < 3 chars; `reverseGeocode(lat,lng): Promise<string>` via `/reverse`.

- [ ] **Step 1: Failing tests:** Stepper clamps at min/max and disables buttons; OtpTiles renders 4 tiles with accessible label; OtpInput calls `onComplete('4827')` after typing 4 digits, ignores letters; Timer with fake `now` shows `1:42:10`; ConfirmDialog calls `onConfirm` on button, `onCancel` on Esc; geocode: `'ab'` → `[]` without fetch, builds URL with bounded viewbox, maps `display_name/lat/lon`. (MapView not unit-tested — covered by the browser run in Task 14.)
- [ ] **Step 2–4:** FAIL → implement → PASS. **Step 5:** Commit `feat(web-kit): ui components and map`.

---

### Task 5: Customer app shell, login, phone, cars

**Files:**
- Create: `apps/customer/{package.json,tsconfig.json,vite.config.ts,index.html}`, `src/main.tsx`, `src/App.tsx` (routes), `src/screens/CarsScreen.tsx`, `src/components/AddCarForm.tsx`, `public/icon.svg` (monogram "D" on terracotta; manifest uses the SVG with `sizes: any`), `src/pwa.ts`
- Test: `apps/customer/test/cars.test.tsx`

**Interfaces:**
- `vite.config.ts`: port 5173, `server.proxy['/api'] = { target: 'http://127.0.0.1:4000', ws: true, rewrite: p => p.replace(/^\/api/, '') }`, `vite-plugin-pwa` manifest `{ name: 'Dilber', short_name: 'Dilber', theme_color: '#c2522d', background_color: '#fbf4ea', display: 'standalone' }`, workbox caching app shell only (no `/api`).
- Routes: `/login`, `/verify-phone`, `/` (Task 6), `/cars`, `/booking/:id` (Task 7), `/history` (Task 7). All but login wrapped in `RequireAuth needPhone`. Bottom nav: Book, History, Cars.
- `CarsScreen` lists `GET /cars`, `AddCarForm` posts `/cars` (make, model, regNo, manual/automatic segmented control), delete with confirm; `car_in_use` error message.

- [ ] **Step 1: Failing tests:** cars list renders from mocked api; adding a car posts body and shows it; delete → confirm → DELETE; 409 `car_in_use` shows message.
- [ ] **Step 2–4:** FAIL → implement → PASS; `npm run build -w apps/customer` (vite build) succeeds.
- [ ] **Step 5:** Commit `feat(customer): app shell, login, cars`.

---

### Task 6: Customer booking and payment

**Files:**
- Create: `apps/customer/src/screens/BookScreen.tsx`, `src/components/PickupPicker.tsx`, `src/payments.ts`
- Test: `apps/customer/test/book.test.tsx`, `test/payments.test.ts`

**Interfaces:**
- `BookScreen`: if `GET /bookings` has a booking in a non-terminal state (`pending_payment|requested|assigned|arriving|in_progress|awaiting_payment`) → redirect to `/booking/:id`. Else: `PickupPicker` (MapView with draggable pin starting at device location or MG Road `12.9756, 77.6066`, search box using `geocode`, reverse-geocoded address shown and editable), car select (or "Add your car" → `/cars`), `Stepper` hours (min from `/settings/public`, max 12), price = `estimateUpfront(hours, Date.now() + 30*60_000, settings).totalPaise` with a "includes night charge" note when `nightBlocks > 0`, button "Find a driver".
- `payments.ts`: `payOrder(order: OrderInfo, ctx: { name, email, phone }): Promise<{ paid: boolean }>` — mock mode: `POST /payments/mock-pay {orderId}`; razorpay: load `https://checkout.razorpay.com/v1/checkout.js` once, open with `key: order.keyId, order_id, amount, currency:'INR', name: APP_NAME, prefill`, on `handler` → `POST /payments/verify`, `modal.ondismiss` → `{paid:false}`.
- On submit: `POST /bookings` → `payOrder` → navigate `/booking/:id` regardless (the live screen handles `pending_payment`).

- [ ] **Step 1: Failing tests:** price shows `₹400` for 2 h at noon (fake `Date.now`), `₹475` for 2 h from 21:30 IST with night note; hours can't go below `minHours`; no car → "Add your car" link; submit posts `{carId, lat, lng, address, hours}` then mock-pay with the returned orderId then navigates; existing active booking redirects; `payOrder` razorpay path with a fake `window.Razorpay` calls verify with handler response and resolves `{paid:true}`, dismiss resolves `{paid:false}`.
- [ ] **Step 2–4:** FAIL → implement → PASS. **Step 5:** Commit `feat(customer): booking and payment`.

---

### Task 7: Customer live booking and history

**Files:**
- Create: `apps/customer/src/screens/BookingScreen.tsx`, `src/components/{Searching,DriverOnTheWay,TripInProgress,TripSummary,BookingClosed,DriverCard}.tsx`, `src/screens/HistoryScreen.tsx`, `src/extra.ts`
- Test: `apps/customer/test/booking.test.tsx`

**Interfaces:**
- `BookingScreen` loads `GET /bookings/:id` (query key `['booking', id]`, refreshed by socket), subscribes to `driver:location` for this booking (stores latest position in state), renders by state:
  - `pending_payment`: "Payment not finished" + "Pay now" (`GET /bookings/:id/pay` → `payOrder`) + Cancel.
  - `requested`: `Searching` (pulse, "Asking verified drivers near <address>", Cancel with confirm "Cancel and get ₹X back").
  - `assigned|arriving`: map (pickup + driver live marker), `DriverCard` (photo `<img src="/api/bookings/:id/driver-photo">` with initials fallback on error, name, `tel:` link), `OtpTiles` with label "Share this code when <name> arrives"; `arriving` shows "<name> has arrived". Cancel with confirm.
  - `in_progress`: `Timer since=startedAt`, `extra.ts` `liveExtra(booking, now): { overMs, extraPaise }` using `finalPrice(hoursBooked, startedAt, now, booking.pricing)` − upfront (≥ 0); banner "Over by N min · extra so far ₹X" when `overMs > 0`; "End trip" with confirm.
  - `awaiting_payment`: `TripSummary` (time driven, billed time = max(booked, rounded up 30 min), paid upfront, extra due) + "Pay ₹X" (`POST /bookings/:id/pay-extra` → `payOrder`).
  - `completed`: summary + "Book again". `unmatched`: "No driver was free. ₹X refunded." `cancelled`: refund line when upfront was paid.
- `HistoryScreen`: `GET /bookings` list with date (`formatIstDateTime`), hours, amount (`finalPaise ?? upfrontPaise`), `StatusPill`; tap → `/booking/:id`.

- [ ] **Step 1: Failing tests** (mock api + render with QueryClient): each state renders its key text; OTP tiles visible in `assigned`; `liveExtra` for booked 2 h at `startedAt + 2h14m` → `{ extraPaise: 10000 }` and 0 before 2 h; awaiting_payment "Pay ₹100" calls pay-extra then mock-pay; `pending_payment` "Pay now" calls `GET /bookings/:id/pay` (not POST /bookings); socket `booking:update` to `cancelled` re-renders the cancelled view (use the Task 3 fake socket).
- [ ] **Step 2–4:** FAIL → implement → PASS. **Step 5:** Commit `feat(customer): live booking and history`.

---

### Task 8: Driver app shell and onboarding

**Files:**
- Create: `apps/driver/{package.json,tsconfig.json,vite.config.ts,index.html}` (port 5174, manifest name "Dilber Driver"), `src/main.tsx`, `src/App.tsx`, `src/screens/OnboardingScreen.tsx`, `src/components/DocUpload.tsx`, `src/image.ts`
- Test: `apps/driver/test/onboarding.test.tsx`, `test/image.test.ts`

**Interfaces:**
- Routes `/login`, `/verify-phone`, `/onboarding`, `/` (Task 9), `/job/:id` (Task 10), `/earnings` (Task 10). A `DriverGate` after `RequireAuth needPhone` loads `GET /driver/profile`: not `approved` → `/onboarding`.
- `OnboardingScreen`: licence number, transmissions checkboxes (≥ 1) → `PUT /driver/profile`; three `DocUpload` (kind, label, `accept="image/*" capture="environment"`) → `downscaleImage` → `POST /driver/documents/:kind` (FormData field `file`); status panel: `incomplete` (checklist), `pending_approval` ("We're reviewing your documents"), `rejected` (reason + "Fix and resubmit" — editing any field re-submits per Task 1).
- `downscaleImage(file: File, maxSide = 1600, quality = 0.85): Promise<Blob>` — canvas resize to JPEG; returns original if already ≤ maxSide and ≤ 1.5 MB.

- [ ] **Step 1: Failing tests:** profile `incomplete` shows checklist with uploaded kinds ticked; saving licence posts `{licenceNo, transmissions}`; upload posts FormData to `/driver/documents/aadhaar`; `rejected` shows reason and "Fix and resubmit"; `pending_approval` shows review text; `downscaleImage` computes target size (pure helper `targetSize(w,h,max)` → `(4000,3000,1600)` → `{w:1600,h:1200}`; `(800,600,1600)` → unchanged).
- [ ] **Step 2–4:** FAIL → implement → PASS. **Step 5:** Commit `feat(driver): app shell and onboarding`.

---

### Task 9: Driver online mode and job takeover

**Files:**
- Create: `apps/driver/src/screens/HomeScreen.tsx`, `src/online.ts`, `src/components/JobTakeover.tsx`, `src/alert.ts`, `public/sounds/ring.wav` (generated by `scripts/make-ring.mjs`: 1 s two-tone 880/660 Hz PCM WAV)
- Test: `apps/driver/test/online.test.ts`, `test/takeover.test.tsx`

**Interfaces:**
- `createOnlineController(deps: { geolocation, wakeLock: () => Promise<WakeLockSentinelLike|null>, emit: (lat,lng) => void, api, now: () => number, document })`: `goOnline(): Promise<void>` (gets position — rejects with `'location_denied'` if denied; `POST /driver/online {lat,lng}`; starts `watchPosition`; emits at most every 10 s or on ≥ 50 m move; acquires wake lock; on `visibilitychange` → visible re-acquires and sets `missedWhileHidden = true` if it was hidden > 5 s), `goOffline()` (clear watch, release lock, `POST /driver/offline`), `state: { online, missedWhileHidden }` with subscribe.
- `alert.ts`: `unlockAudio()` (called inside the Go-online tap; plays muted ring once), `startRing()` (loop + `navigator.vibrate([400,200,400])` repeated), `stopRing()`.
- Dev-only "Use test location" button (rendered only when `devTools`) makes the controller use a fixed MG Road position instead of browser geolocation, for local runs.
- `HomeScreen`: big round toggle (green ONLINE / sand OFFLINE), explanation before first location prompt, `missedWhileHidden` banner, today's earnings + owed (`GET /driver/earnings`; "today" = entries since IST midnight), redirect to `/job/:id` when `GET /driver/bookings/current` returns one.
- `JobTakeover`: listens `offer:new` (also `GET /driver/offers` on mount/reconnect), shows newest offer full-screen with countdown to `expiresAt`, earning, pickup + km, hours, transmission; Accept → `POST /driver/offers/:id/accept` → navigate `/job/:id`; Skip → decline. Closes on `offer:withdrawn` (message "Taken by another driver"), on expiry ("Missed"), and Accept is disabled once `now ≥ expiresAt`; 409 on accept → "Taken by another driver".

- [ ] **Step 1: Failing tests:** controller with fakes: `goOnline` posts location, acquires wake lock; emits throttled (pings at t=0, 3 s, 11 s with 10 m moves → emits at 0 and 11 s; 60 m move at 3 s → emits); denied geolocation → rejects `location_denied`, no POST; hidden 10 s then visible → re-acquires lock, `missedWhileHidden` true; `goOffline` releases and posts. Takeover: renders on `offer:new`, countdown shows 24 at expiresAt−24 s, `offer:withdrawn` closes with message, expiry closes "Missed" and Accept disabled, accept 409 shows taken, accept 200 navigates.
- [ ] **Step 2–4:** FAIL → implement → PASS. **Step 5:** Commit `feat(driver): online mode and job takeover`.

---

### Task 10: Driver current job and earnings

**Files:**
- Create: `apps/driver/src/screens/JobScreen.tsx`, `src/components/{DropoutSheet,EndTripSummary}.tsx`, `src/screens/EarningsScreen.tsx`
- Test: `apps/driver/test/job.test.tsx`

**Interfaces:**
- `JobScreen` (`GET /bookings/:id`, socket-updated) by state:
  - `assigned`: pickup address, "Navigate" → `https://www.google.com/maps/dir/?api=1&destination=<lat>,<lng>`, call customer `tel:`, "I've arrived" → `/driver/bookings/:id/arrived`, "Can't make it" → `DropoutSheet` (flat tyre / emergency / too far / other + text) → `/dropout` → home.
  - `arriving`: `OtpInput` → `/start {otp}`; `wrong_otp` → "Wrong code (N tries left)" from `extra.triesLeft`; 429 → "Too many tries — call support".
  - `in_progress`: `Timer`, customer/car card, call, map link, "End trip" with confirm → `/end` → `EndTripSummary` (earning = `driverShare(finalPaise, pricing?)` is not available to drivers — show the ledger's latest earning from `GET /driver/earnings`).
  - `cancelled` (via socket): "The customer cancelled" + back home.
- `EarningsScreen`: owed balance, entries list (type label, amount ±, date).

- [ ] **Step 1: Failing tests:** assigned → arrived posts; dropout sheet posts reason; arriving wrong OTP shows "3 tries left"; 429 shows support text; in_progress end → confirm → posts → summary shows latest earning; socket cancel shows cancelled view; earnings list renders owed `₹4,960`.
- [ ] **Step 2–4:** FAIL → implement → PASS. **Step 5:** Commit `feat(driver): current job and earnings`.

---

### Task 11: Admin shell and live screen

**Files:**
- Create: `apps/admin/{package.json,tsconfig.json,vite.config.ts,index.html}` (port 5175, no PWA), `src/main.tsx`, `src/App.tsx`, `src/Layout.tsx`, `src/alerts.ts`, `src/screens/LiveScreen.tsx`
- Test: `apps/admin/test/live.test.tsx`

**Interfaces:**
- `Layout`: dark-brown sidebar (Live, Bookings, Drivers [badge = `pending_approval` count], Unpaid extras [badge = count], Payments, Payouts, Settings), logout.
- `alerts.ts`: `useAlerts(): { alerts: {id, kind, payload, at}[]; dismiss(id) }` — collects `admin:alert` events for the session, newest first, max 50; human text per kind (`no_driver` from `booking:update` to `unmatched`, `dropout`, `refund_failed`, `refund_unconfirmed`, `otp_lockout`, `auto_end`, `stale_extra_payment_refunded`), link to `/bookings/:bookingId` when present.
- `LiveScreen`: stats (online drivers from `/admin/drivers/online`, finding = requested count, on trip = in_progress count, today's revenue = sum of captured payments today IST from `/admin/payments`), map (driver markers from `/admin/drivers/online` updated by `driver:presence`, busy if `bookingState` set; waiting customers = `requested` bookings' pickups), alerts column, live bookings list (non-terminal from `/admin/bookings`, updated by `booking:update`).

- [ ] **Step 1: Failing tests:** stats compute from mocked lists; `admin:alert` refund_failed appears at top with link; `booking:update` changes a row's pill; badges show counts.
- [ ] **Step 2–4:** FAIL → implement → PASS. **Step 5:** Commit `feat(admin): shell and live screen`.

---

### Task 12: Admin bookings and drivers

**Files:**
- Create: `apps/admin/src/screens/{BookingsScreen,BookingDetailScreen,DriversScreen,DriverDetailScreen}.tsx`, `src/components/{Timeline,DocViewer,DataTable}.tsx`
- Test: `apps/admin/test/bookings.test.tsx`, `test/drivers.test.tsx`

**Interfaces:**
- `BookingsScreen`: state + date filters → `/admin/bookings?state=&from=&to=`, `DataTable` rows → detail.
- `BookingDetailScreen`: booking summary, `Timeline` (events), offers, payments, refunds (status chip); actions shown by state with `ConfirmDialog` stating amounts: Cancel & refund (`requested|assigned|arriving|pending_payment`, "Refund ₹X"), Requeue (`assigned|arriving`), Adjust end time (`awaiting_payment`, datetime input bounded to [startedAt, endedAt], preview of new extra via `finalPrice`), Waive extra (`awaiting_payment`, "Waive ₹X"), Retry refund (refund `status: 'failed'` → `POST /admin/refunds/:id/retry`).
- `DriversScreen`: status filter tabs (pending / approved / rejected / all), "Re-submitted" tag when `resubmitted`.
- `DriverDetailScreen`: profile, `DocViewer` (fetches `/api/admin/documents/:id` as blob → object URL, revoked on unmount), Approve, Reject (reason required), Suspend/Unsuspend, dropouts count.

- [ ] **Step 1: Failing tests:** filters build query string; detail shows only valid actions per state; waive confirm text includes `₹200` and posts; adjust preview shows new extra; retry refund visible only for failed refund; drivers tabs filter, re-submitted tag; reject requires reason; doc viewer requests blob URL.
- [ ] **Step 2–4:** FAIL → implement → PASS. **Step 5:** Commit `feat(admin): bookings and drivers`.

---

### Task 13: Admin money pages and settings

**Files:**
- Create: `apps/admin/src/screens/{UnpaidScreen,PaymentsScreen,PayoutsScreen,SettingsScreen}.tsx`, `src/week.ts`
- Test: `apps/admin/test/money.test.tsx`, `test/week.test.ts`

**Interfaces:**
- `week.ts`: `istWeek(ms): { from: number; to: number; label: string }` (Mon 00:00 IST → next Mon 00:00 IST), `shiftWeek(range, n)`.
- `PayoutsScreen`: week picker, table from `/admin/payouts?from&to` (name, phone, period earnings, owed), "Record payout" → dialog (amount default owed in rupees, note required) → `POST /admin/payouts` (paise).
- `SettingsScreen`: form grouped Pricing (₹/hour, night ₹/hour, night start/end hour, min hours, commission %), Matching (radii km list, batch size, offer window s, timeout s), Presence (location stale s, dropout stale s), Trips (auto-end extra hours, upfront start offset min); converts rupees↔paise; `PATCH /admin/settings` with only changed fields; API validation issues shown inline.
- `UnpaidScreen`, `PaymentsScreen` (date range): tables.

- [ ] **Step 1: Failing tests:** `istWeek` for Wed 2026-12-09 10:00 IST → Mon 2026-12-07 00:00 IST to Mon 2026-12-14; payout dialog defaults to owed `₹320.00` and posts `amountPaise: 32000`; settings sends `{hourlyRatePaise: 25000}` when ₹/hour changed to 250 and shows API issue for commission 150.
- [ ] **Step 2–4:** FAIL → implement → PASS. **Step 5:** Commit `feat(admin): payouts, payments, settings`.

---

### Task 14: Deployment wiring and end-to-end browser run

**Files:**
- Modify: `deploy/nginx.conf.example` (each app block: `location /api/ { proxy_pass http://127.0.0.1:4000/; proxy_http_version 1.1; Upgrade/Connection headers; Host; X-Forwarded-* }`, `client_max_body_size 6m`), `README.md` (apps section: dev commands, ports, build + copy to `/var/www/dilber/*`, maps attribution/Nominatim usage note, Google OAuth origins = the three app domains), `apps/api/.env.example` (CORS note: not needed with same-origin proxy), `.claude/launch.json` (api, customer, driver, admin dev servers)
- [ ] **Step 1:** `npm run build:apps` builds all three without errors; `npm run build` type-checks; `npx vitest run` all green.
- [ ] **Step 2:** Start API + three dev servers; in the built-in browser run the full flow: customer dev-login → verify phone (code from API console) → add car → book 2 h → mock pay → searching; driver (second tab) dev-login → onboarding uploads → admin approves in admin tab → driver goes online (browser geolocation mocked via a dev-only "Use test location" button that's visible only when `devTools`) → offer takeover → accept → arrived → OTP from customer tab → start → end → customer sees completed. Record screenshots of each app's key screen. Fix anything broken with a failing test first.
- [ ] **Step 3:** Commit `chore: deployment wiring for web apps`.
