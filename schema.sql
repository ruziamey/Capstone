-- schema.sql - Cloudflare D1 Database Schema for Jeol Smart Stock Control
-- Compatible with SQLite / Cloudflare D1

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('karyawan', 'owner')),
  email TEXT NOT NULL DEFAULT '',
  password_hash TEXT NOT NULL DEFAULT '',
  password_salt TEXT NOT NULL DEFAULT '',
  recovery_code_hash TEXT NOT NULL DEFAULT '',
  recovery_code_salt TEXT NOT NULL DEFAULT '',
  pin_hash TEXT NOT NULL,
  pin_salt TEXT NOT NULL,
  pin_encrypted TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1,
  must_rotate_pin INTEGER NOT NULL DEFAULT 0,
  must_change_password INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS trusted_devices (
  id TEXT PRIMARY KEY,
  token_hash TEXT UNIQUE NOT NULL,
  user_id TEXT NOT NULL,
  device_name TEXT NOT NULL,
  user_agent TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  last_used_at TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  user_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('karyawan', 'owner')),
  expires_at INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS login_attempts (
  ip_key TEXT PRIMARY KEY,
  fail_count INTEGER NOT NULL DEFAULT 0,
  locked_until INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS products (
  key TEXT PRIMARY KEY,
  id TEXT NOT NULL,
  category TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  per_batch INTEGER NOT NULL DEFAULT 100,
  unit TEXT NOT NULL DEFAULT 'Pcs',
  shelf_life_days INTEGER NOT NULL DEFAULT 30,
  current_stock INTEGER NOT NULL DEFAULT 0,
  est_hpp INTEGER NOT NULL DEFAULT 0,
  selling_price INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS product_ingredients (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_key TEXT NOT NULL,
  name TEXT NOT NULL,
  qty REAL NOT NULL DEFAULT 0,
  unit TEXT NOT NULL DEFAULT 'Kg',
  cost_per_unit INTEGER NOT NULL DEFAULT 0,
  FOREIGN KEY (product_key) REFERENCES products(key) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS location_stocks (
  id TEXT PRIMARY KEY,
  loc_key TEXT NOT NULL,
  loc_name TEXT NOT NULL,
  loc_type TEXT NOT NULL,
  item_name TEXT NOT NULL,
  qty REAL NOT NULL DEFAULT 0,
  unit TEXT NOT NULL DEFAULT 'Pcs',
  status TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS batches (
  id TEXT PRIMARY KEY,
  date_key TEXT NOT NULL,
  time TEXT NOT NULL,
  operator_id TEXT,
  operator_name TEXT NOT NULL DEFAULT 'Karyawan',
  product_key TEXT NOT NULL,
  product_name TEXT NOT NULL,
  batch_num INTEGER NOT NULL DEFAULT 1,
  used_bahan TEXT NOT NULL DEFAULT '',
  target INTEGER NOT NULL DEFAULT 0,
  actual INTEGER NOT NULL DEFAULT 0,
  reject_qty INTEGER NOT NULL DEFAULT 0,
  yield REAL NOT NULL DEFAULT 0,
  reason TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'HIJAU',
  allocated_freezer INTEGER NOT NULL DEFAULT 0,
  allocated_kedai INTEGER NOT NULL DEFAULT 0,
  shelf_life_days INTEGER NOT NULL DEFAULT 30,
  expiry_date_key TEXT NOT NULL DEFAULT '',
  remaining_freezer INTEGER NOT NULL DEFAULT 0,
  remaining_kedai INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS material_logs (
  id TEXT PRIMARY KEY,
  date_str TEXT NOT NULL,
  time_str TEXT NOT NULL,
  type TEXT NOT NULL,
  type_label TEXT NOT NULL,
  material_name TEXT NOT NULL,
  qty REAL NOT NULL DEFAULT 0,
  unit TEXT NOT NULL DEFAULT 'Kg',
  location TEXT NOT NULL DEFAULT '',
  partner TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  operator_name TEXT NOT NULL DEFAULT 'Owner',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS anomaly_actions (
  anomaly_key TEXT PRIMARY KEY,
  note TEXT NOT NULL,
  level TEXT NOT NULL,
  area TEXT NOT NULL,
  title TEXT NOT NULL,
  detail TEXT NOT NULL,
  handled_by TEXT NOT NULL,
  handled_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS app_state (
  state_key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
