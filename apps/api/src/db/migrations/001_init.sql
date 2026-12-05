CREATE TABLE users (
  id TEXT PRIMARY KEY,
  role TEXT NOT NULL CHECK (role IN ('customer','driver','admin')),
  google_sub TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL,
  name TEXT NOT NULL,
  photo_url TEXT,
  phone TEXT,
  phone_verified INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended')),
  created_at INTEGER NOT NULL
);

CREATE TABLE sessions (
  token TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE TABLE phone_otps (
  user_id TEXT PRIMARY KEY REFERENCES users(id),
  phone TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  sent_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE cars (
  id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL REFERENCES users(id),
  make TEXT NOT NULL,
  model TEXT NOT NULL,
  reg_no TEXT NOT NULL,
  transmission TEXT NOT NULL CHECK (transmission IN ('manual','automatic')),
  deleted INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

CREATE TABLE driver_profiles (
  user_id TEXT PRIMARY KEY REFERENCES users(id),
  licence_no TEXT,
  transmissions TEXT NOT NULL DEFAULT '',
  approval_status TEXT NOT NULL DEFAULT 'incomplete'
    CHECK (approval_status IN ('incomplete','pending_approval','approved','rejected')),
  reject_reason TEXT,
  rejected_at INTEGER,
  online INTEGER NOT NULL DEFAULT 0,
  last_lat REAL,
  last_lng REAL,
  last_seen_at INTEGER,
  dropouts INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE driver_documents (
  id TEXT PRIMARY KEY,
  driver_id TEXT NOT NULL REFERENCES users(id),
  kind TEXT NOT NULL CHECK (kind IN ('photo','licence','aadhaar')),
  mime TEXT NOT NULL,
  iv TEXT NOT NULL,
  auth_tag TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE doc_access_log (
  id TEXT PRIMARY KEY,
  document_id TEXT NOT NULL,
  admin_id TEXT NOT NULL,
  at INTEGER NOT NULL
);

CREATE TABLE bookings (
  id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL REFERENCES users(id),
  car_id TEXT NOT NULL REFERENCES cars(id),
  driver_id TEXT REFERENCES users(id),
  pickup_lat REAL NOT NULL,
  pickup_lng REAL NOT NULL,
  pickup_address TEXT NOT NULL,
  hours_booked INTEGER NOT NULL,
  state TEXT NOT NULL,
  otp TEXT NOT NULL,
  otp_attempts INTEGER NOT NULL DEFAULT 0,
  upfront_paise INTEGER NOT NULL,
  final_paise INTEGER,
  extra_due_paise INTEGER NOT NULL DEFAULT 0,
  extra_waived INTEGER NOT NULL DEFAULT 0,
  price_snapshot TEXT NOT NULL,
  matching_started_at INTEGER,
  assigned_at INTEGER,
  arrived_at INTEGER,
  started_at INTEGER,
  ended_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX bookings_state ON bookings(state);
CREATE INDEX bookings_customer ON bookings(customer_id);
CREATE INDEX bookings_driver ON bookings(driver_id);

CREATE TABLE booking_events (
  id TEXT PRIMARY KEY,
  booking_id TEXT NOT NULL REFERENCES bookings(id),
  state TEXT NOT NULL,
  actor_id TEXT,
  note TEXT,
  at INTEGER NOT NULL
);
CREATE INDEX booking_events_booking ON booking_events(booking_id);

CREATE TABLE booking_offers (
  id TEXT PRIMARY KEY,
  booking_id TEXT NOT NULL REFERENCES bookings(id),
  driver_id TEXT NOT NULL REFERENCES users(id),
  round INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending','accepted','declined','expired','withdrawn')),
  created_at INTEGER NOT NULL,
  UNIQUE (booking_id, driver_id)
);

CREATE TABLE payments (
  id TEXT PRIMARY KEY,
  booking_id TEXT NOT NULL REFERENCES bookings(id),
  kind TEXT NOT NULL CHECK (kind IN ('upfront','extra')),
  order_id TEXT NOT NULL UNIQUE,
  payment_id TEXT,
  amount_paise INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('created','captured','failed')),
  created_at INTEGER NOT NULL
);

CREATE TABLE refunds (
  id TEXT PRIMARY KEY,
  payment_id TEXT NOT NULL,
  refund_id TEXT NOT NULL,
  amount_paise INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE driver_ledger (
  id TEXT PRIMARY KEY,
  driver_id TEXT NOT NULL REFERENCES users(id),
  booking_id TEXT,
  type TEXT NOT NULL CHECK (type IN ('earning','adjustment','payout')),
  amount_paise INTEGER NOT NULL,
  note TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX driver_ledger_driver ON driver_ledger(driver_id);

CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
