// store.js - Dual-mode persistence store (Cloudflare D1 in production/wrangler dev, JSON file in local Node)
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  INITIAL_PRODUCTS,
  INITIAL_LOCATIONS,
  createEmptyCycle
} from "./initial-data.js";
import {
  WEAK_PINS,
  randomHex,
  generateFourDigitPin,
  generateRecoveryCode,
  normalizeRecoveryCode,
  sha256Hex,
  hashPin,
  verifyPin,
  encryptPin,
  decryptPin,
  createSignedCookie,
  verifySignedCookie,
  sanitizeText,
  escapeCsvCell
} from "../utils/security.js";
import {
  getWibDate,
  getWibDateKey,
  getWibShortDate,
  getWibTimeStr,
  getWibMonthInfo,
  addDaysToDateKey,
  formatDateKeyShort,
  diffDaysDateKeys
} from "../utils/time.js";

const SCHEMA_VERSION = 5;
const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
const DEVICE_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days ("Ingat perangkat ini")
const MAX_LOGIN_FAILS = 5;
const LOCKOUT_MS = 2 * 60 * 1000; // 2 minutes
const MAX_PARALLEL_ACTIVE_BATCHES = 10;

function parseDeviceLabel(userAgent = "", customName = "") {
  const custom = sanitizeText(customName, 50);
  if (custom) return custom;
  const ua = String(userAgent || "");
  let os = "Perangkat Web";
  if (/iPad/i.test(ua)) os = "iPad";
  else if (/iPhone/i.test(ua)) os = "iPhone";
  else if (/Android/i.test(ua)) os = /Mobile/i.test(ua) ? "HP Android" : "Tablet Android";
  else if (/Windows/i.test(ua)) os = "Komputer Windows";
  else if (/Macintosh|Mac OS/i.test(ua)) os = "Mac";
  else if (/Linux/i.test(ua)) os = "Perangkat Linux";

  let browser = "";
  if (/Edg\//i.test(ua)) browser = "Edge";
  else if (/Chrome\//i.test(ua)) browser = "Chrome";
  else if (/Firefox\//i.test(ua)) browser = "Firefox";
  else if (/Safari\//i.test(ua)) browser = "Safari";

  return browser ? `${os} (${browser})` : os;
}

function getLocalDbFilePath() {
  try {
    if (import.meta && import.meta.url && import.meta.url.startsWith("file:")) {
      const dir = path.dirname(fileURLToPath(import.meta.url));
      return path.join(dir, "data-store.json");
    }
  } catch {}
  return path.join(process.cwd(), "src", "db", "data-store.json");
}

function getEnvValue(env, name) {
  if (env && env[name]) return env[name];
  if (typeof process !== "undefined" && process.env && process.env[name]) return process.env[name];
  return "";
}

function findFinishedLocItem(items, productKey, productName) {
  if (!Array.isArray(items)) return null;
  let found = items.find((i) => i.productKey && i.productKey === productKey);
  if (found) return found;
  const kwMap = {
    batagor: "batagor",
    pempek_lenjer: "lenjer",
    pempek_crispy: "crispy",
    pempek_adaan: "adaan"
  };
  const kw = kwMap[productKey] || String(productName || "").toLowerCase().trim();
  if (!kw) return null;
  return items.find((i) => (i.name || "").toLowerCase().includes(kw)) || null;
}

function findRawMaterialLocationItem(locations, ingredientName) {
  if (!locations || !ingredientName) return null;
  const ingName = String(ingredientName).trim().toLowerCase();
  if (!ingName) return null;

  const sources = [
    { locKey: "freezer_dapur", loc: locations.freezer_dapur },
    { locKey: "gudang_kering", loc: locations.gudang_kering }
  ];

  for (const { locKey, loc } of sources) {
    const items = Array.isArray(loc?.items) ? loc.items : [];
    const exact = items.find((i) => String(i?.name || "").trim().toLowerCase() === ingName);
    if (exact) return { locKey, locName: loc.name || locKey, item: exact };
  }

  for (const { locKey, loc } of sources) {
    const items = Array.isArray(loc?.items) ? loc.items : [];
    const matched = items.find((i) => {
      const lName = String(i?.name || "").trim().toLowerCase();
      if (!lName) return false;
      if (ingName.includes("tenggiri") && lName.includes("tenggiri")) return true;
      if (ingName.includes("kulit") && lName.includes("kulit")) return true;
      if (ingName.includes("tapioka") && lName.includes("tapioka")) return true;
      if (ingName.includes("bumbu") && lName.includes("bumbu")) return true;
      if (ingName.includes("tahu") && lName.includes("tahu")) return true;
      if (lName.length >= 4 && (ingName.includes(lName) || lName.includes(ingName))) return true;
      return false;
    });
    if (matched) return { locKey, locName: loc.name || locKey, item: matched };
  }
  return null;
}

class JeolStore {
  constructor() {
    this.localLoaded = false;
    this.resetMemory();
  }

  resetMemory() {
    this.schemaVersion = SCHEMA_VERSION;
    this.products = JSON.parse(JSON.stringify(INITIAL_PRODUCTS));
    this.locations = JSON.parse(JSON.stringify(INITIAL_LOCATIONS));
    this.cycle = createEmptyCycle(this.products);
    this.batches = [];
    this.materialLogs = [];
    this.anomalyActions = {};
    this.users = [];
    this.sessions = {};
    this.trustedDevices = {};
    this.loginAttempts = {};
    this.sessionSecret = "";
    this.isStoreOpened = false;
    this.openedAt = null;
    this.openedBy = null;
    this.closedAt = null;
    this.closeDayRecord = null;
    this.activeBatches = [];
    this.activeBatch = null;
  }

  normalizeActiveBatches(rawBatches, rawSingle = null) {
    if (Array.isArray(rawBatches)) {
      return rawBatches.filter((b) => b && typeof b === "object");
    }
    if (rawSingle && typeof rawSingle === "object") {
      return [rawSingle];
    }
    return [];
  }

  syncActiveBatchAlias() {
    this.activeBatch = this.activeBatches[0] || null;
  }

  findActiveBatchIndex(batchId = null) {
    const cleanId = sanitizeText(batchId, 60);
    if (cleanId) {
      const idx = this.activeBatches.findIndex((b) => b.id === cleanId || b.batchId === cleanId);
      if (idx === -1) {
        throw new Error("Batch aktif tidak ditemukan atau sudah selesai diproses.");
      }
      return idx;
    }
    if (this.activeBatches.length === 1) return 0;
    if (this.activeBatches.length === 0) {
      throw new Error("Tidak ada proses masak aktif yang sedang berjalan.");
    }
    throw new Error("Pilih batch aktif yang ingin diproses terlebih dahulu.");
  }

  // --- Unified Environment & Storage Loader ---
  async load(env = null) {
    if (env && env.DB) {
      await this.loadFromD1(env.DB, env);
      return;
    }
    await this.loadFromLocalDisk(env);
  }

  async ensureLocalSeed(env = null) {
    if (!this.sessionSecret) {
      this.sessionSecret = getEnvValue(env, "SESSION_SECRET") || randomHex(32);
    }
    let changed = false;
    const initEmail = (sanitizeText(getEnvValue(env, "INITIAL_OWNER_EMAIL"), 80) || "owner@jeolfood.id").toLowerCase();
    const initPw = sanitizeText(getEnvValue(env, "INITIAL_OWNER_PASSWORD"), 100) || "jeol2026";
    const initPin = sanitizeText(getEnvValue(env, "INITIAL_OWNER_PIN"), 10) || "8888";

    if (!Array.isArray(this.users) || this.users.length === 0) {
      const { salt, pinHash, pinEncrypted } = await this.buildPinCredentials(initPin, this.sessionSecret);
      const pwSalt = randomHex(16);
      const passwordHash = await hashPin(initPw, pwSalt, this.sessionSecret);
      this.users = [
        {
          id: "USR-OWNER-1",
          name: "Owner Utama",
          role: "owner",
          email: initEmail,
          passwordHash,
          passwordSalt: pwSalt,
          recoveryCodeHash: "",
          recoveryCodeSalt: "",
          pinHash,
          pinSalt: salt,
          pinEncrypted,
          active: true,
          mustRotatePin: initPin === "8888",
          mustChangePassword: initPw === "jeol2026",
          createdAt: getWibShortDate()
        }
      ];
      changed = true;
    } else {
      const primaryOwner = this.users.find((u) => u.active && u.role === "owner");
      if (primaryOwner && (!primaryOwner.passwordHash || !primaryOwner.email)) {
        const pwSalt = randomHex(16);
        primaryOwner.email = primaryOwner.email || initEmail;
        primaryOwner.passwordSalt = pwSalt;
        primaryOwner.passwordHash = await hashPin(initPw, pwSalt, this.sessionSecret);
        primaryOwner.mustChangePassword = initPw === "jeol2026";
        changed = true;
      }
      this.users.forEach((u) => {
        if (u.recoveryCodeHash === undefined) {
          u.recoveryCodeHash = "";
          changed = true;
        }
        if (u.recoveryCodeSalt === undefined) {
          u.recoveryCodeSalt = "";
          changed = true;
        }
        if (u.pinEncrypted === undefined) {
          u.pinEncrypted = "";
          changed = true;
        }
      });
    }
    if (!this.trustedDevices || typeof this.trustedDevices !== "object") {
      this.trustedDevices = {};
      changed = true;
    }
    if (Array.isArray(this.batches)) {
      this.batches.forEach((b) => {
        if (this.normalizeBatchStockFields(b)) changed = true;
      });
    }
    if (changed) this.saveLocalDisk();
  }

  normalizeBatchStockFields(b) {
    if (!b || typeof b !== "object") return false;
    let dirty = false;
    const prod = this.products?.[b.productKey];
    const dateKey = this.getBatchDateKey(b) || getWibDateKey();
    if (!b.dateKey) {
      b.dateKey = dateKey;
      dirty = true;
    }
    const shelfLife = Math.max(1, Math.round(Number(b.shelfLifeDays) || Number(prod?.shelfLifeDays) || 30));
    if (Number(b.shelfLifeDays) !== shelfLife) {
      b.shelfLifeDays = shelfLife;
      dirty = true;
    }
    const expKey = (b.expiryDateKey && /^\d{8}$/.test(b.expiryDateKey))
      ? b.expiryDateKey
      : addDaysToDateKey(dateKey, shelfLife);
    if (b.expiryDateKey !== expKey) {
      b.expiryDateKey = expKey;
      dirty = true;
    }
    if (b.remainingFreezer === undefined || b.remainingFreezer === null || Number(b.remainingFreezer) < 0) {
      b.remainingFreezer = Math.max(0, Number(b.allocatedFreezer) || 0);
      dirty = true;
    }
    if (b.remainingKedai === undefined || b.remainingKedai === null || Number(b.remainingKedai) < 0) {
      b.remainingKedai = Math.max(0, Number(b.allocatedKedai) || 0);
      dirty = true;
    }
    return dirty;
  }

  async loadFromLocalDisk(env = null) {
    if (this.localLoaded) {
      await this.ensureLocalSeed(env);
      return;
    }
    const dbPath = getLocalDbFilePath();
    try {
      if (fs.existsSync(dbPath)) {
        const raw = fs.readFileSync(dbPath, "utf-8");
        const data = JSON.parse(raw);
        if (data && (data.schemaVersion === SCHEMA_VERSION || data.schemaVersion === 4 || data.schemaVersion === 3 || data.schemaVersion === 2)) {
          if (data.products) this.products = data.products;
          if (data.locations) this.locations = data.locations;
          if (data.cycle) this.cycle = data.cycle;
          if (Array.isArray(data.batches)) this.batches = data.batches;
          if (Array.isArray(data.materialLogs)) this.materialLogs = data.materialLogs;
          if (data.anomalyActions) this.anomalyActions = data.anomalyActions;
          if (Array.isArray(data.users)) this.users = data.users;
          if (data.sessions) this.sessions = data.sessions;
          if (data.trustedDevices) this.trustedDevices = data.trustedDevices;
          if (data.loginAttempts) this.loginAttempts = data.loginAttempts;
          if (data.sessionSecret) this.sessionSecret = data.sessionSecret;
          if (data.isStoreOpened !== undefined) this.isStoreOpened = Boolean(data.isStoreOpened);
          if (data.openedAt !== undefined) this.openedAt = data.openedAt;
          if (data.openedBy !== undefined) this.openedBy = data.openedBy;
          if (data.closedAt !== undefined) this.closedAt = data.closedAt;
          if (data.closeDayRecord !== undefined) this.closeDayRecord = data.closeDayRecord;
          this.activeBatches = this.normalizeActiveBatches(data.activeBatches, data.activeBatch);
          this.syncActiveBatchAlias();
        } else {
          this.resetMemory();
        }
      }
    } catch (e) {
      console.warn("Notice: Starting clean local store:", e.message);
      this.resetMemory();
    }
    this.localLoaded = true;
    await this.ensureLocalSeed(env);
  }

  saveLocalDisk() {
    const dbPath = getLocalDbFilePath();
    try {
      const data = {
        schemaVersion: SCHEMA_VERSION,
        products: this.products,
        locations: this.locations,
        cycle: this.cycle,
        batches: this.batches,
        materialLogs: this.materialLogs,
        anomalyActions: this.anomalyActions,
        users: this.users,
        sessions: this.sessions,
        trustedDevices: this.trustedDevices,
        loginAttempts: this.loginAttempts,
        sessionSecret: this.sessionSecret,
        isStoreOpened: this.isStoreOpened,
        openedAt: this.openedAt,
        openedBy: this.openedBy,
        closedAt: this.closedAt,
        closeDayRecord: this.closeDayRecord,
        activeBatches: this.activeBatches,
        activeBatch: this.activeBatch,
        lastSavedAt: new Date().toISOString()
      };
      fs.writeFileSync(dbPath, JSON.stringify(data, null, 2), "utf-8");
    } catch (e) {
      console.warn("Notice: Running in memory-only mode:", e.message);
    }
  }

  // --- D1 Persistence ---
  async ensureD1Bootstrap(db, env) {
    // Idempotent schema upgrades for D1 instances upgraded from v2/v3 -> v4
    for (const stmt of [
      "ALTER TABLE users ADD COLUMN email TEXT NOT NULL DEFAULT ''",
      "ALTER TABLE users ADD COLUMN password_hash TEXT NOT NULL DEFAULT ''",
      "ALTER TABLE users ADD COLUMN password_salt TEXT NOT NULL DEFAULT ''",
      "ALTER TABLE users ADD COLUMN recovery_code_hash TEXT NOT NULL DEFAULT ''",
      "ALTER TABLE users ADD COLUMN recovery_code_salt TEXT NOT NULL DEFAULT ''",
      "ALTER TABLE users ADD COLUMN must_change_password INTEGER NOT NULL DEFAULT 0",
      "ALTER TABLE users ADD COLUMN pin_encrypted TEXT NOT NULL DEFAULT ''",
      "ALTER TABLE batches ADD COLUMN shelf_life_days INTEGER NOT NULL DEFAULT 30",
      "ALTER TABLE batches ADD COLUMN expiry_date_key TEXT NOT NULL DEFAULT ''",
      "ALTER TABLE batches ADD COLUMN remaining_freezer INTEGER NOT NULL DEFAULT -1",
      "ALTER TABLE batches ADD COLUMN remaining_kedai INTEGER NOT NULL DEFAULT -1",
      `CREATE TABLE IF NOT EXISTS trusted_devices (
        id TEXT PRIMARY KEY,
        token_hash TEXT UNIQUE NOT NULL,
        user_id TEXT NOT NULL,
        device_name TEXT NOT NULL,
        user_agent TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        last_used_at TEXT NOT NULL,
        expires_at INTEGER NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      )`
    ]) {
      try { await db.prepare(stmt).run(); } catch {}
    }

    const userCountRow = await db.prepare("SELECT COUNT(*) AS cnt FROM users").first();
    const stateSecretRow = await db.prepare("SELECT value_json FROM app_state WHERE state_key = 'session_secret'").first();

    let secret = getEnvValue(env, "SESSION_SECRET") || (stateSecretRow ? JSON.parse(stateSecretRow.value_json) : "");
    const stmts = [];
    const nowIso = new Date().toISOString();

    if (!secret) {
      secret = randomHex(32);
      stmts.push(
        db.prepare("INSERT OR REPLACE INTO app_state (state_key, value_json, updated_at) VALUES (?, ?, ?)")
          .bind("session_secret", JSON.stringify(secret), nowIso)
      );
    }
    this.sessionSecret = secret;

    const initEmail = (sanitizeText(getEnvValue(env, "INITIAL_OWNER_EMAIL"), 80) || "owner@jeolfood.id").toLowerCase();
    const initPw = sanitizeText(getEnvValue(env, "INITIAL_OWNER_PASSWORD"), 100) || "jeol2026";
    const initPin = sanitizeText(getEnvValue(env, "INITIAL_OWNER_PIN"), 10) || "8888";

    if (!userCountRow || Number(userCountRow.cnt) === 0) {
      const { salt, pinHash, pinEncrypted } = await this.buildPinCredentials(initPin, secret);
      const pwSalt = randomHex(16);
      const pwHash = await hashPin(initPw, pwSalt, secret);
      stmts.push(
        db.prepare("INSERT INTO users (id, name, role, email, password_hash, password_salt, recovery_code_hash, recovery_code_salt, pin_hash, pin_salt, pin_encrypted, active, must_rotate_pin, must_change_password, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
          .bind("USR-OWNER-1", "Owner Utama", "owner", initEmail, pwHash, pwSalt, "", "", pinHash, salt, pinEncrypted, 1, initPin === "8888" ? 1 : 0, initPw === "jeol2026" ? 1 : 0, getWibShortDate())
      );

      Object.values(INITIAL_PRODUCTS).forEach((p) => {
        stmts.push(
          db.prepare("INSERT OR REPLACE INTO products (key, id, category, name, description, per_batch, unit, shelf_life_days, current_stock, est_hpp, selling_price, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
            .bind(p.key, p.id, p.category, p.name, p.description || "", p.perBatch, p.unit, p.shelfLifeDays, 0, p.estHpp, p.sellingPrice, nowIso)
        );
        (p.ingredients || []).forEach((ing) => {
          stmts.push(
            db.prepare("INSERT INTO product_ingredients (product_key, name, qty, unit, cost_per_unit) VALUES (?, ?, ?, ?, ?)")
              .bind(p.key, ing.name, ing.qty, ing.unit, ing.costPerUnit || 0)
          );
        });
      });

      Object.entries(INITIAL_LOCATIONS).forEach(([locKey, loc]) => {
        (loc.items || []).forEach((item, idx) => {
          const itemId = `${locKey}__${idx}_${Date.now().toString(36)}`;
          stmts.push(
            db.prepare("INSERT OR REPLACE INTO location_stocks (id, loc_key, loc_name, loc_type, item_name, qty, unit, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
              .bind(itemId, locKey, loc.name, loc.type, item.name, Number(item.qty) || 0, item.unit || "Pcs", item.status || "")
          );
        });
      });

      const emptyCycle = createEmptyCycle(INITIAL_PRODUCTS);
      stmts.push(
        db.prepare("INSERT OR REPLACE INTO app_state (state_key, value_json, updated_at) VALUES (?, ?, ?)")
          .bind("cycle", JSON.stringify(emptyCycle), nowIso),
        db.prepare("INSERT OR REPLACE INTO app_state (state_key, value_json, updated_at) VALUES (?, ?, ?)")
          .bind("shift_status", JSON.stringify({ isStoreOpened: false, openedAt: null, openedBy: null, closedAt: null, closeDayRecord: null, activeBatches: [], activeBatch: null }), nowIso)
      );
    } else {
      const ownerWithoutPw = await db.prepare("SELECT id FROM users WHERE active = 1 AND role = 'owner' AND (password_hash = '' OR email = '') LIMIT 1").first();
      if (ownerWithoutPw) {
        const pwSalt = randomHex(16);
        const pwHash = await hashPin(initPw, pwSalt, secret);
        stmts.push(
          db.prepare("UPDATE users SET email = ?, password_hash = ?, password_salt = ?, must_change_password = ? WHERE id = ?")
            .bind(initEmail, pwHash, pwSalt, initPw === "jeol2026" ? 1 : 0, ownerWithoutPw.id)
        );
      }
    }

    if (stmts.length > 0) {
      await db.batch(stmts);
    }
  }

  async loadFromD1(db, env) {
    await this.ensureD1Bootstrap(db, env);

    const results = await db.batch([
      db.prepare("SELECT * FROM users WHERE active = 1 ORDER BY created_at ASC"),
      db.prepare("SELECT * FROM products ORDER BY id ASC"),
      db.prepare("SELECT * FROM product_ingredients ORDER BY id ASC"),
      db.prepare("SELECT * FROM location_stocks ORDER BY id ASC"),
      db.prepare("SELECT * FROM batches ORDER BY created_at DESC LIMIT 500"),
      db.prepare("SELECT * FROM material_logs ORDER BY created_at DESC LIMIT 300"),
      db.prepare("SELECT * FROM anomaly_actions"),
      db.prepare("SELECT * FROM app_state"),
      db.prepare("SELECT * FROM trusted_devices WHERE expires_at > ? ORDER BY created_at DESC").bind(Date.now())
    ]);

    const userRows = results[0]?.results || [];
    const prodRows = results[1]?.results || [];
    const ingRows = results[2]?.results || [];
    const locRows = results[3]?.results || [];
    const batchRows = results[4]?.results || [];
    const logRows = results[5]?.results || [];
    const anomRows = results[6]?.results || [];
    const stateRows = results[7]?.results || [];
    const deviceRows = results[8]?.results || [];

    this.users = userRows.map((u) => ({
      id: u.id,
      name: u.name,
      role: u.role,
      email: u.email || "",
      passwordHash: u.password_hash || "",
      passwordSalt: u.password_salt || "",
      recoveryCodeHash: u.recovery_code_hash || "",
      recoveryCodeSalt: u.recovery_code_salt || "",
      pinHash: u.pin_hash,
      pinSalt: u.pin_salt,
      pinEncrypted: u.pin_encrypted || "",
      active: Boolean(u.active),
      mustRotatePin: Boolean(u.must_rotate_pin),
      mustChangePassword: Boolean(u.must_change_password),
      createdAt: u.created_at
    }));

    this.trustedDevices = {};
    deviceRows.forEach((d) => {
      this.trustedDevices[d.token_hash] = {
        id: d.id,
        tokenHash: d.token_hash,
        userId: d.user_id,
        deviceName: d.device_name,
        userAgent: d.user_agent || "",
        createdAt: d.created_at,
        lastUsedAt: d.last_used_at,
        expiresAt: Number(d.expires_at)
      };
    });

    const ingMap = {};
    ingRows.forEach((r) => {
      (ingMap[r.product_key] = ingMap[r.product_key] || []).push({
        name: r.name,
        qty: Number(r.qty),
        unit: r.unit,
        costPerUnit: Number(r.cost_per_unit) || 0
      });
    });

    this.products = {};
    prodRows.forEach((p) => {
      this.products[p.key] = {
        id: p.id,
        key: p.key,
        category: p.category,
        name: p.name,
        description: p.description,
        perBatch: Number(p.per_batch),
        unit: p.unit || "Pcs",
        shelfLifeDays: Number(p.shelf_life_days) || 30,
        currentStock: Number(p.current_stock) || 0,
        estHpp: Number(p.est_hpp) || 0,
        sellingPrice: Number(p.selling_price) || 0,
        ingredients: ingMap[p.key] || []
      };
    });

    const locs = JSON.parse(JSON.stringify(INITIAL_LOCATIONS));
    Object.values(locs).forEach((l) => { l.items = []; });
    locRows.forEach((r) => {
      if (!locs[r.loc_key]) {
        locs[r.loc_key] = { name: r.loc_name, type: r.loc_type, items: [] };
      }
      locs[r.loc_key].items.push({
        id: r.id,
        name: r.item_name,
        qty: Number(r.qty) || 0,
        unit: r.unit,
        status: r.status || ""
      });
    });
    this.locations = locs;

    this.batches = batchRows.map((b) => {
      const batch = {
        id: b.id,
        batchId: b.id,
        dateKey: b.date_key,
        time: b.time,
        operatorId: b.operator_id,
        operator: b.operator_name,
        productKey: b.product_key,
        product: b.product_name,
        batchNum: Number(b.batch_num) || 1,
        usedBahan: b.used_bahan,
        target: Number(b.target) || 0,
        actual: Number(b.actual) || 0,
        rejectQty: Number(b.reject_qty) || 0,
        yield: Number(b.yield) || 0,
        reason: b.reason,
        status: b.status,
        allocatedFreezer: Number(b.allocated_freezer) || 0,
        allocatedKedai: Number(b.allocated_kedai) || 0,
        shelfLifeDays: Number(b.shelf_life_days) || 30,
        expiryDateKey: b.expiry_date_key || "",
        remainingFreezer: (b.remaining_freezer === null || b.remaining_freezer === undefined || Number(b.remaining_freezer) < 0)
          ? (Number(b.allocated_freezer) || 0)
          : Number(b.remaining_freezer),
        remainingKedai: (b.remaining_kedai === null || b.remaining_kedai === undefined || Number(b.remaining_kedai) < 0)
          ? (Number(b.allocated_kedai) || 0)
          : Number(b.remaining_kedai)
      };
      this.normalizeBatchStockFields(batch);
      return batch;
    });

    this.materialLogs = logRows.map((l) => ({
      id: l.id,
      date: l.date_str,
      time: l.time_str,
      type: l.type,
      typeLabel: l.type_label,
      materialName: l.material_name,
      qty: Number(l.qty) || 0,
      unit: l.unit,
      location: l.location,
      partner: l.partner,
      notes: l.notes,
      operator: l.operator_name
    }));

    this.anomalyActions = {};
    anomRows.forEach((a) => {
      this.anomalyActions[a.anomaly_key] = {
        key: a.anomaly_key,
        note: a.note,
        level: a.level,
        area: a.area,
        title: a.title,
        detail: a.detail,
        handledBy: a.handled_by,
        at: a.handled_at
      };
    });

    const stateMap = {};
    stateRows.forEach((s) => {
      try { stateMap[s.state_key] = JSON.parse(s.value_json); } catch {}
    });

    if (stateMap.session_secret && !getEnvValue(env, "SESSION_SECRET")) {
      this.sessionSecret = stateMap.session_secret;
    }
    this.cycle = stateMap.cycle || createEmptyCycle(this.products);
    const shift = stateMap.shift_status || {};
    this.isStoreOpened = Boolean(shift.isStoreOpened);
    this.openedAt = shift.openedAt || null;
    this.openedBy = shift.openedBy || null;
    this.closedAt = shift.closedAt || null;
    this.closeDayRecord = shift.closeDayRecord || null;
    this.activeBatches = this.normalizeActiveBatches(shift.activeBatches, shift.activeBatch);
    this.syncActiveBatchAlias();
  }

  async persist(env = null, dirty = {}) {
    if (!env || !env.DB) {
      this.saveLocalDisk();
      return;
    }

    const db = env.DB;
    const nowIso = new Date().toISOString();
    const stmts = [];

    if (dirty.state) {
      stmts.push(
        db.prepare("INSERT OR REPLACE INTO app_state (state_key, value_json, updated_at) VALUES (?, ?, ?)")
          .bind("cycle", JSON.stringify(this.cycle), nowIso),
        db.prepare("INSERT OR REPLACE INTO app_state (state_key, value_json, updated_at) VALUES (?, ?, ?)")
          .bind("shift_status", JSON.stringify({
            isStoreOpened: this.isStoreOpened,
            openedAt: this.openedAt,
            openedBy: this.openedBy,
            closedAt: this.closedAt,
            closeDayRecord: this.closeDayRecord,
            activeBatches: this.activeBatches,
            activeBatch: this.activeBatch
          }), nowIso)
      );
    }

    if (dirty.products) {
      stmts.push(db.prepare("DELETE FROM product_ingredients"), db.prepare("DELETE FROM products"));
      Object.values(this.products).forEach((p) => {
        stmts.push(
          db.prepare("INSERT INTO products (key, id, category, name, description, per_batch, unit, shelf_life_days, current_stock, est_hpp, selling_price, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
            .bind(p.key, p.id, p.category, p.name, p.description || "", p.perBatch, p.unit || "Pcs", p.shelfLifeDays || 30, p.currentStock || 0, p.estHpp || 0, p.sellingPrice || 0, nowIso)
        );
        (p.ingredients || []).forEach((ing) => {
          stmts.push(
            db.prepare("INSERT INTO product_ingredients (product_key, name, qty, unit, cost_per_unit) VALUES (?, ?, ?, ?, ?)")
              .bind(p.key, ing.name, ing.qty, ing.unit || "Kg", ing.costPerUnit || 0)
          );
        });
      });
    }

    if (dirty.locations) {
      stmts.push(db.prepare("DELETE FROM location_stocks"));
      Object.entries(this.locations).forEach(([locKey, loc]) => {
        (loc.items || []).forEach((item, idx) => {
          const itemId = item.id || `${locKey}__${idx}_${randomHex(3)}`;
          stmts.push(
            db.prepare("INSERT INTO location_stocks (id, loc_key, loc_name, loc_type, item_name, qty, unit, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
              .bind(itemId, locKey, loc.name, loc.type, item.name, Number(item.qty) || 0, item.unit || "Pcs", item.status || "")
          );
        });
      });
    }

    const batchesToInsert = [];
    if (dirty.newBatch) batchesToInsert.push(dirty.newBatch);
    if (Array.isArray(dirty.newBatches)) {
      dirty.newBatches.forEach((b) => {
        if (b) batchesToInsert.push(b);
      });
    }
    if (batchesToInsert.length > 0) {
      batchesToInsert.forEach((b) => {
        stmts.push(
          db.prepare("INSERT OR REPLACE INTO batches (id, date_key, time, operator_id, operator_name, product_key, product_name, batch_num, used_bahan, target, actual, reject_qty, yield, reason, status, allocated_freezer, allocated_kedai, shelf_life_days, expiry_date_key, remaining_freezer, remaining_kedai, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
            .bind(
              b.id,
              b.dateKey || getWibDateKey(),
              b.time || getWibTimeStr(),
              b.operatorId || "",
              b.operator || "Karyawan",
              b.productKey || "",
              b.product || "",
              b.batchNum || 1,
              b.usedBahan || "",
              b.target || 0,
              b.actual || 0,
              b.rejectQty || 0,
              b.yield || 0,
              b.reason || "",
              b.status || "HIJAU",
              b.allocatedFreezer || 0,
              b.allocatedKedai || 0,
              b.shelfLifeDays || 30,
              b.expiryDateKey || "",
              b.remainingFreezer ?? b.allocatedFreezer ?? 0,
              b.remainingKedai ?? b.allocatedKedai ?? 0,
              nowIso
            )
        );
      });
    }

    if (Array.isArray(dirty.updatedBatches) && dirty.updatedBatches.length > 0) {
      dirty.updatedBatches.forEach((b) => {
        stmts.push(
          db.prepare("UPDATE batches SET remaining_freezer = ?, remaining_kedai = ? WHERE id = ?")
            .bind(
              Math.max(0, Number(b.remainingFreezer) || 0),
              Math.max(0, Number(b.remainingKedai) || 0),
              b.id
            )
        );
      });
    }

    const logsToInsert = [];
    if (dirty.newLog) logsToInsert.push(dirty.newLog);
    if (Array.isArray(dirty.newLogs)) {
      dirty.newLogs.forEach((l) => {
        if (l) logsToInsert.push(l);
      });
    }
    if (logsToInsert.length > 0) {
      logsToInsert.forEach((l) => {
        stmts.push(
          db.prepare("INSERT OR REPLACE INTO material_logs (id, date_str, time_str, type, type_label, material_name, qty, unit, location, partner, notes, operator_name, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
            .bind(
              l.id,
              l.date,
              l.time,
              l.type,
              l.typeLabel,
              l.materialName,
              l.qty,
              l.unit,
              l.location,
              l.partner || "",
              l.notes || "",
              l.operator || "Owner",
              nowIso
            )
        );
      });
    }

    if (stmts.length > 0) {
      await db.batch(stmts);
    }
  }

  getSessionSecret(env = null) {
    return getEnvValue(env, "SESSION_SECRET") || this.sessionSecret;
  }

  /**
   * Generates a fresh salt plus matching PBKDF2 hash and AES-GCM ciphertext for a 4-digit PIN.
   */
  async buildPinCredentials(pin, secret) {
    const salt = randomHex(16);
    const [pinHash, pinEncrypted] = await Promise.all([
      hashPin(pin, salt, secret),
      encryptPin(pin, salt, secret)
    ]);
    return { salt, pinHash, pinEncrypted };
  }

  /**
   * Finds active Owner accounts matching an email/username identifier.
   */
  findOwnerCandidates(cleanId, requireField = "passwordHash") {
    return this.users.filter((u) =>
      u.active &&
      u.role === "owner" &&
      (requireField === "recovery" ? Boolean(u.recoveryCodeHash && u.recoveryCodeSalt) : Boolean(u.passwordHash)) &&
      (
        (u.email && u.email.toLowerCase() === cleanId) ||
        u.name.toLowerCase() === cleanId ||
        (cleanId === "owner" && u.email && u.email.toLowerCase() === "owner@jeolfood.id")
      )
    );
  }

  // --- Rate Limit & Auth ---
  async checkRateLimit(ipKey, env = null) {
    const now = Date.now();
    if (env && env.DB) {
      const row = await env.DB.prepare("SELECT fail_count, locked_until FROM login_attempts WHERE ip_key = ?").bind(ipKey).first();
      if (row && Number(row.locked_until) > now) {
        const waitSec = Math.ceil((Number(row.locked_until) - now) / 1000);
        return { blocked: true, waitSec };
      }
      return { blocked: false, failCount: Number(row?.fail_count) || 0 };
    }
    const rec = this.loginAttempts[ipKey];
    if (rec && rec.lockedUntil > now) {
      return { blocked: true, waitSec: Math.ceil((rec.lockedUntil - now) / 1000) };
    }
    return { blocked: false, failCount: rec?.failCount || 0 };
  }

  async recordFailedAttempt(ipKey, env = null) {
    const now = Date.now();
    const cur = await this.checkRateLimit(ipKey, env);
    const nextCount = (cur.failCount || 0) + 1;
    const lockedUntil = nextCount >= MAX_LOGIN_FAILS ? now + LOCKOUT_MS : 0;
    const finalCount = nextCount >= MAX_LOGIN_FAILS ? 0 : nextCount;

    if (env && env.DB) {
      await env.DB.prepare("INSERT OR REPLACE INTO login_attempts (ip_key, fail_count, locked_until, updated_at) VALUES (?, ?, ?, ?)")
        .bind(ipKey, finalCount, lockedUntil, now).run();
    } else {
      this.loginAttempts[ipKey] = { failCount: finalCount, lockedUntil, updatedAt: now };
      this.saveLocalDisk();
    }
    return { remaining: Math.max(0, MAX_LOGIN_FAILS - nextCount), lockedUntil };
  }

  async clearFailedAttempts(ipKey, env = null) {
    if (env && env.DB) {
      await env.DB.prepare("DELETE FROM login_attempts WHERE ip_key = ?").bind(ipKey).run();
    } else if (this.loginAttempts[ipKey]) {
      delete this.loginAttempts[ipKey];
      this.saveLocalDisk();
    }
  }

  async authenticateByPassword({ identifier, password, rememberDevice = true, deviceName = "", userAgent = "" }, env = null, ipKey = "local-client") {
    await this.load(env);
    const rate = await this.checkRateLimit(ipKey, env);
    if (rate.blocked) {
      return {
        success: false,
        status: 429,
        message: `Terlalu banyak percobaan gagal. Tunggu ${rate.waitSec} detik lagi.`
      };
    }

    const cleanId = sanitizeText(identifier, 80).toLowerCase();
    const rawPw = String(password || "");
    if (!cleanId || !rawPw) {
      return { success: false, status: 400, message: "Email / username dan password wajib diisi." };
    }

    const secret = this.getSessionSecret(env);
    const candidates = this.findOwnerCandidates(cleanId, "passwordHash");

    let matchedUser = null;
    for (const u of candidates) {
      const ok = await verifyPin(rawPw, u.passwordSalt, u.passwordHash, secret);
      if (ok && !matchedUser) {
        matchedUser = u;
      }
    }

    if (!matchedUser) {
      await this.recordFailedAttempt(ipKey, env);
      return {
        success: false,
        status: 401,
        message: "Email / username atau password salah."
      };
    }

    await this.clearFailedAttempts(ipKey, env);

    const nowIso = new Date().toISOString();
    const rawDeviceToken = randomHex(32);
    const deviceHash = await sha256Hex(rawDeviceToken);
    const devTtlMs = rememberDevice ? DEVICE_TTL_MS : SESSION_TTL_MS;
    const devExpiresAt = Date.now() + devTtlMs;
    const devId = "DEV-" + randomHex(4).toUpperCase();
    const label = parseDeviceLabel(userAgent, deviceName);
    const createdAtStr = `${getWibShortDate()} ${getWibTimeStr()}`;
    const deviceSummary = {
      id: devId,
      deviceName: label,
      userId: matchedUser.id,
      createdAt: createdAtStr,
      lastUsedAt: createdAtStr,
      expiresAt: devExpiresAt
    };

    if (env && env.DB) {
      await env.DB.batch([
        env.DB.prepare("DELETE FROM trusted_devices WHERE expires_at < ?").bind(Date.now()),
        env.DB.prepare("INSERT INTO trusted_devices (id, token_hash, user_id, device_name, user_agent, created_at, last_used_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
          .bind(deviceSummary.id, deviceHash, matchedUser.id, deviceSummary.deviceName, sanitizeText(userAgent, 180), deviceSummary.createdAt, deviceSummary.lastUsedAt, deviceSummary.expiresAt)
      ]);
    } else {
      Object.keys(this.trustedDevices).forEach((k) => {
        if (this.trustedDevices[k].expiresAt < Date.now()) delete this.trustedDevices[k];
      });
      this.trustedDevices[deviceHash] = {
        ...deviceSummary,
        tokenHash: deviceHash,
        userAgent: sanitizeText(userAgent, 180)
      };
      this.saveLocalDisk();
    }

    const deviceCookie = await createSignedCookie(rawDeviceToken, secret);

    return {
      success: true,
      deviceCookie,
      persistentDevice: Boolean(rememberDevice),
      device: deviceSummary,
      karyawanPinReady: this.hasActiveKaryawanPin(),
      ownerMustRotatePin: Boolean(matchedUser.mustRotatePin),
      ownerMustChangePassword: Boolean(matchedUser.mustChangePassword)
    };
  }

  hasActiveKaryawanPin() {
    return this.users.some((u) => u.active && u.role === "karyawan");
  }

  async verifyDeviceCookie(cookieValue, env = null) {
    if (!cookieValue) return null;
    await this.load(env);
    const rawToken = await verifySignedCookie(cookieValue, this.getSessionSecret(env));
    if (!rawToken) return null;
    const tokenHash = await sha256Hex(rawToken);
    const now = Date.now();
    const nowLabel = `${getWibShortDate()} ${getWibTimeStr()}`;

    if (env && env.DB) {
      const row = await env.DB.prepare(
        "SELECT d.id, d.user_id, d.device_name, d.created_at, d.last_used_at, d.expires_at, u.active, u.name AS user_name FROM trusted_devices d JOIN users u ON d.user_id = u.id WHERE d.token_hash = ?"
      ).bind(tokenHash).first();
      if (!row || !row.active || Number(row.expires_at) < now) {
        if (row) await env.DB.prepare("DELETE FROM trusted_devices WHERE token_hash = ?").bind(tokenHash).run();
        return null;
      }
      if (row.last_used_at !== nowLabel) {
        try {
          await env.DB.prepare("UPDATE trusted_devices SET last_used_at = ? WHERE id = ?").bind(nowLabel, row.id).run();
        } catch {}
      }
      return {
        id: row.id,
        deviceName: row.device_name,
        userId: row.user_id,
        userName: row.user_name,
        createdAt: row.created_at,
        lastUsedAt: nowLabel,
        expiresAt: Number(row.expires_at)
      };
    }

    const dev = this.trustedDevices[tokenHash];
    if (!dev || dev.expiresAt < now) {
      if (dev) {
        delete this.trustedDevices[tokenHash];
        this.saveLocalDisk();
      }
      return null;
    }
    const ownerUser = this.users.find((u) => u.id === dev.userId && u.active);
    if (!ownerUser) {
      delete this.trustedDevices[tokenHash];
      this.saveLocalDisk();
      return null;
    }
    if (dev.lastUsedAt !== nowLabel) {
      dev.lastUsedAt = nowLabel;
      this.saveLocalDisk();
    }
    return {
      id: dev.id,
      deviceName: dev.deviceName,
      userId: dev.userId,
      userName: ownerUser.name,
      createdAt: dev.createdAt,
      lastUsedAt: dev.lastUsedAt,
      expiresAt: dev.expiresAt
    };
  }

  async revokeDeviceCookie(cookieValue, env = null) {
    if (!cookieValue) return;
    await this.load(env);
    const rawToken = await verifySignedCookie(cookieValue, this.getSessionSecret(env));
    if (!rawToken) return;
    const tokenHash = await sha256Hex(rawToken);
    if (env && env.DB) {
      await env.DB.prepare("DELETE FROM trusted_devices WHERE token_hash = ?").bind(tokenHash).run();
    } else if (this.trustedDevices[tokenHash]) {
      delete this.trustedDevices[tokenHash];
      this.saveLocalDisk();
    }
  }

  getTrustedDevices(currentDeviceId = null) {
    const now = Date.now();
    return Object.values(this.trustedDevices || {})
      .filter((d) => Number(d.expiresAt) > now)
      .map((d) => {
        const u = this.users.find((x) => x.id === d.userId);
        return {
          id: d.id,
          deviceName: d.deviceName,
          userId: d.userId,
          userName: u?.name || "Owner",
          createdAt: d.createdAt,
          lastUsedAt: d.lastUsedAt,
          expiresAt: d.expiresAt,
          isCurrentDevice: Boolean(currentDeviceId && d.id === currentDeviceId)
        };
      });
  }

  async revokeDeviceById(deviceId, env = null) {
    await this.load(env);
    const cleanId = sanitizeText(deviceId, 40);
    if (!cleanId) throw new Error("ID perangkat tidak valid.");
    if (env && env.DB) {
      await env.DB.prepare("DELETE FROM trusted_devices WHERE id = ?").bind(cleanId).run();
    } else {
      let found = false;
      Object.keys(this.trustedDevices).forEach((hash) => {
        if (this.trustedDevices[hash].id === cleanId) {
          delete this.trustedDevices[hash];
          found = true;
        }
      });
      if (!found) throw new Error("Perangkat tidak ditemukan.");
      this.saveLocalDisk();
    }
    return { success: true, message: "Akses perangkat berhasil diputuskan." };
  }

  async revokeOtherTrustedDevices(keepDeviceId = null, env = null) {
    let revokedCount = 0;
    if (env && env.DB) {
      const countRow = keepDeviceId
        ? await env.DB.prepare("SELECT COUNT(*) AS cnt FROM trusted_devices WHERE id != ?").bind(keepDeviceId).first()
        : await env.DB.prepare("SELECT COUNT(*) AS cnt FROM trusted_devices").first();
      revokedCount = Number(countRow?.cnt) || 0;
      if (keepDeviceId) {
        await env.DB.prepare("DELETE FROM trusted_devices WHERE id != ?").bind(keepDeviceId).run();
      } else {
        await env.DB.prepare("DELETE FROM trusted_devices").run();
      }
      if (this.trustedDevices) {
        Object.keys(this.trustedDevices).forEach((hash) => {
          if (!keepDeviceId || this.trustedDevices[hash].id !== keepDeviceId) {
            delete this.trustedDevices[hash];
          }
        });
      }
      return revokedCount;
    }

    Object.keys(this.trustedDevices).forEach((hash) => {
      if (!keepDeviceId || this.trustedDevices[hash].id !== keepDeviceId) {
        delete this.trustedDevices[hash];
        revokedCount++;
      }
    });
    if (revokedCount > 0) this.saveLocalDisk();
    return revokedCount;
  }

  async updateOwnerCredentials({ currentPassword, newEmail, newPassword, revokeOtherDevices = false }, actingUserId, keepDeviceId = null, env = null) {
    await this.load(env);
    const target = this.users.find((u) => u.id === actingUserId && u.active && u.role === "owner");
    if (!target) throw new Error("Akun Owner tidak ditemukan.");

    const secret = this.getSessionSecret(env);
    if (target.passwordHash) {
      const ok = await verifyPin(String(currentPassword || ""), target.passwordSalt, target.passwordHash, secret);
      if (!ok) throw new Error("Password saat ini salah.");
    }

    const cleanEmail = sanitizeText(newEmail, 80).toLowerCase().replace(/\s+/g, "");
    if (!cleanEmail || cleanEmail.length < 3) {
      throw new Error("Email / username masuk minimal 3 karakter tanpa spasi.");
    }
    const emailTaken = this.users.some((u) => u.active && u.id !== target.id && u.email && u.email.toLowerCase() === cleanEmail);
    if (emailTaken) {
      throw new Error("Email / username tersebut sudah dipakai akun lain.");
    }

    const wasDefaultPassword = Boolean(target.mustChangePassword);
    let pwHash = target.passwordHash;
    let pwSalt = target.passwordSalt;
    let mustChangePw = wasDefaultPassword;

    if (newPassword && String(newPassword).length > 0) {
      const pw = String(newPassword);
      if (pw.length < 6) {
        throw new Error("Password baru minimal 6 karakter.");
      }
      if (pw === "jeol2026") {
        throw new Error("Gunakan password selain password bawaan.");
      }
      pwSalt = randomHex(16);
      pwHash = await hashPin(pw, pwSalt, secret);
      mustChangePw = false;
    } else if (!pwHash) {
      throw new Error("Password baru wajib diisi minimal 6 karakter.");
    }

    // Automatically mint 1-time recovery code when replacing default password or if none exists yet
    let generatedRecoveryCode = null;
    let recHash = target.recoveryCodeHash || "";
    let recSalt = target.recoveryCodeSalt || "";
    if (!mustChangePw && (wasDefaultPassword || !recHash || !recSalt)) {
      generatedRecoveryCode = generateRecoveryCode();
      recSalt = randomHex(16);
      recHash = await hashPin(normalizeRecoveryCode(generatedRecoveryCode), recSalt, secret);
    }

    if (env && env.DB) {
      await env.DB.prepare(
        "UPDATE users SET email = ?, password_hash = ?, password_salt = ?, recovery_code_hash = ?, recovery_code_salt = ?, must_change_password = ? WHERE id = ?"
      )
        .bind(cleanEmail, pwHash, pwSalt, recHash, recSalt, mustChangePw ? 1 : 0, target.id)
        .run();
    } else {
      target.email = cleanEmail;
      target.passwordHash = pwHash;
      target.passwordSalt = pwSalt;
      target.recoveryCodeHash = recHash;
      target.recoveryCodeSalt = recSalt;
      target.mustChangePassword = mustChangePw;
      this.saveLocalDisk();
    }

    let revokedDevicesCount = 0;
    if (revokeOtherDevices) {
      revokedDevicesCount = await this.revokeOtherTrustedDevices(keepDeviceId, env);
    }

    return {
      success: true,
      email: cleanEmail,
      mustChangePassword: mustChangePw,
      hasRecoveryCode: Boolean(recHash && recSalt),
      recoveryCode: generatedRecoveryCode,
      revokedDevicesCount,
      message: generatedRecoveryCode
        ? "Email & password diperbarui. Simpan kode pemulihan yang baru dibuat!"
        : "Email & password login perangkat berhasil diperbarui."
    };
  }

  async regenerateRecoveryCode({ currentPassword }, actingUserId, env = null) {
    await this.load(env);
    const target = this.users.find((u) => u.id === actingUserId && u.active && u.role === "owner");
    if (!target) throw new Error("Akun Owner tidak ditemukan.");

    const secret = this.getSessionSecret(env);
    if (target.passwordHash) {
      if (!currentPassword) {
        throw new Error("Masukkan password saat ini terlebih dahulu untuk membuat ulang kode pemulihan.");
      }
      const ok = await verifyPin(String(currentPassword), target.passwordSalt, target.passwordHash, secret);
      if (!ok) throw new Error("Password saat ini salah.");
    }

    const recoveryCode = generateRecoveryCode();
    const recSalt = randomHex(16);
    const recHash = await hashPin(normalizeRecoveryCode(recoveryCode), recSalt, secret);

    if (env && env.DB) {
      await env.DB.prepare("UPDATE users SET recovery_code_hash = ?, recovery_code_salt = ? WHERE id = ?")
        .bind(recHash, recSalt, target.id)
        .run();
    } else {
      target.recoveryCodeHash = recHash;
      target.recoveryCodeSalt = recSalt;
      this.saveLocalDisk();
    }

    return {
      success: true,
      recoveryCode,
      hasRecoveryCode: true,
      message: "Kode pemulihan baru berhasil dibuat. Kode lama sudah tidak berlaku."
    };
  }

  async resetPasswordWithRecoveryCode({ identifier, recoveryCode, newPassword, revokeOtherDevices = false }, keepDeviceId = null, env = null, ipKey = "local-client") {
    await this.load(env);
    const rate = await this.checkRateLimit(ipKey, env);
    if (rate.blocked) {
      return {
        success: false,
        status: 429,
        message: `Terlalu banyak percobaan gagal. Tunggu ${rate.waitSec} detik lagi.`
      };
    }

    const cleanId = sanitizeText(identifier, 80).toLowerCase();
    const cleanCode = normalizeRecoveryCode(recoveryCode);
    const pw = String(newPassword || "");

    if (!cleanId || !cleanCode || !pw) {
      return {
        success: false,
        status: 400,
        message: "Email / username, kode pemulihan, dan password baru wajib diisi."
      };
    }
    if (pw.length < 6) {
      return {
        success: false,
        status: 400,
        message: "Password baru minimal 6 karakter."
      };
    }
    if (pw === "jeol2026") {
      return {
        success: false,
        status: 400,
        message: "Gunakan password baru selain password bawaan."
      };
    }

    const secret = this.getSessionSecret(env);
    const candidates = this.findOwnerCandidates(cleanId, "recovery");

    let matchedUser = null;
    for (const u of candidates) {
      const ok = await verifyPin(cleanCode, u.recoveryCodeSalt, u.recoveryCodeHash, secret);
      if (ok && !matchedUser) {
        matchedUser = u;
      }
    }

    if (!matchedUser) {
      await this.recordFailedAttempt(ipKey, env);
      return {
        success: false,
        status: 401,
        message: "Email / username atau kode pemulihan tidak cocok (atau kode pemulihan belum pernah dibuat)."
      };
    }

    await this.clearFailedAttempts(ipKey, env);

    const pwSalt = randomHex(16);
    const pwHash = await hashPin(pw, pwSalt, secret);
    const nextRecoveryCode = generateRecoveryCode();
    const nextRecSalt = randomHex(16);
    const nextRecHash = await hashPin(normalizeRecoveryCode(nextRecoveryCode), nextRecSalt, secret);

    if (env && env.DB) {
      await env.DB.prepare(
        "UPDATE users SET password_hash = ?, password_salt = ?, recovery_code_hash = ?, recovery_code_salt = ?, must_change_password = 0 WHERE id = ?"
      )
        .bind(pwHash, pwSalt, nextRecHash, nextRecSalt, matchedUser.id)
        .run();
    } else {
      matchedUser.passwordHash = pwHash;
      matchedUser.passwordSalt = pwSalt;
      matchedUser.recoveryCodeHash = nextRecHash;
      matchedUser.recoveryCodeSalt = nextRecSalt;
      matchedUser.mustChangePassword = false;
      this.saveLocalDisk();
    }

    let revokedDevicesCount = 0;
    if (revokeOtherDevices) {
      revokedDevicesCount = await this.revokeOtherTrustedDevices(keepDeviceId, env);
    }

    return {
      success: true,
      email: matchedUser.email,
      recoveryCode: nextRecoveryCode,
      hasRecoveryCode: true,
      revokedDevicesCount,
      message: "Password berhasil direset. Simpan kode pemulihan baru Anda sekarang."
    };
  }

  /**
   * Resets a forgotten Owner PIN after verifying Owner email/username + password.
   */
  async resetOwnerPinWithPassword({ identifier, password, customPin = "" }, env = null, ipKey = "local-client") {
    await this.load(env);
    const rate = await this.checkRateLimit(ipKey, env);
    if (rate.blocked) {
      return {
        success: false,
        status: 429,
        message: `Terlalu banyak percobaan gagal. Tunggu ${rate.waitSec} detik lagi.`
      };
    }

    const cleanId = sanitizeText(identifier, 80).toLowerCase();
    const rawPw = String(password || "");
    const cleanCustomPin = String(customPin || "").trim();

    if (!cleanId || !rawPw) {
      return {
        success: false,
        status: 400,
        message: "Email / username dan password Owner wajib diisi."
      };
    }

    if (cleanCustomPin) {
      if (!/^\d{4}$/.test(cleanCustomPin)) {
        return {
          success: false,
          status: 400,
          message: "PIN baru harus berupa tepat 4 digit angka."
        };
      }
      if (WEAK_PINS.has(cleanCustomPin)) {
        return {
          success: false,
          status: 400,
          message: "Gunakan kombinasi 4 angka yang tidak mudah ditebak (hindari 1234, 8888, atau angka kembar)."
        };
      }
    }

    const secret = this.getSessionSecret(env);
    const candidates = this.findOwnerCandidates(cleanId, "passwordHash");
    let matchedUser = null;
    for (const u of candidates) {
      const ok = await verifyPin(rawPw, u.passwordSalt, u.passwordHash, secret);
      if (ok && !matchedUser) {
        matchedUser = u;
      }
    }

    if (!matchedUser) {
      await this.recordFailedAttempt(ipKey, env);
      return {
        success: false,
        status: 401,
        message: "Email / username atau password Owner salah."
      };
    }

    await this.clearFailedAttempts(ipKey, env);

    if (cleanCustomPin && await this.isPinUsed(cleanCustomPin, matchedUser.id, env)) {
      return {
        success: false,
        status: 400,
        message: "PIN tersebut sudah dipakai akun lain. Pilih 4 angka lain atau kosongkan untuk PIN acak otomatis."
      };
    }

    const newPin = cleanCustomPin || (await this.generateUniquePin(env));
    const { salt, pinHash, pinEncrypted } = await this.buildPinCredentials(newPin, secret);

    if (env && env.DB) {
      await env.DB.batch([
        env.DB.prepare("UPDATE users SET pin_hash = ?, pin_salt = ?, pin_encrypted = ?, must_rotate_pin = 0 WHERE id = ?")
          .bind(pinHash, salt, pinEncrypted, matchedUser.id),
        env.DB.prepare("DELETE FROM sessions WHERE user_id = ?").bind(matchedUser.id)
      ]);
    } else {
      Object.keys(this.sessions).forEach((tok) => {
        if (this.sessions[tok].userId === matchedUser.id) delete this.sessions[tok];
      });
    }

    matchedUser.pinHash = pinHash;
    matchedUser.pinSalt = salt;
    matchedUser.pinEncrypted = pinEncrypted;
    matchedUser.mustRotatePin = false;
    if (!env || !env.DB) {
      this.saveLocalDisk();
    }

    return {
      success: true,
      user: { id: matchedUser.id, name: matchedUser.name, role: matchedUser.role },
      generatedPin: newPin,
      isCustom: Boolean(cleanCustomPin),
      message: "PIN Owner baru berhasil dibuat."
    };
  }

  async authenticate(pin, selectedRole = null, env = null, ipKey = "local-client") {
    await this.load(env);
    const rate = await this.checkRateLimit(ipKey, env);
    if (rate.blocked) {
      return {
        success: false,
        status: 429,
        message: `Terlalu banyak percobaan PIN salah. Tunggu ${rate.waitSec} detik lagi.`
      };
    }

    if (selectedRole === "karyawan" && !this.hasActiveKaryawanPin()) {
      return {
        success: false,
        status: 400,
        code: "NO_KARYAWAN_PIN",
        message: "Belum ada akun Karyawan. Owner harus masuk dahulu untuk membuatkan PIN di menu Kelola Akun & PIN."
      };
    }

    const cleanPin = String(pin || "").trim();
    if (!/^\d{4}$/.test(cleanPin)) {
      return { success: false, status: 400, message: "PIN harus berupa 4 digit angka." };
    }

    const candidates = this.users.filter((u) => u.active && (!selectedRole || u.role === selectedRole));
    let matchedUser = null;
    for (const u of candidates) {
      const ok = await verifyPin(cleanPin, u.pinSalt, u.pinHash, this.getSessionSecret(env));
      if (ok && !matchedUser) {
        matchedUser = u;
      }
    }

    if (!matchedUser) {
      await this.recordFailedAttempt(ipKey, env);
      return {
        success: false,
        status: 401,
        message: "PIN salah atau tidak terdaftar untuk akun ini."
      };
    }

    await this.clearFailedAttempts(ipKey, env);

    const rawToken = randomHex(32);
    const tokenHash = await sha256Hex(rawToken);
    const expiresAt = Date.now() + SESSION_TTL_MS;
    const nowIso = new Date().toISOString();

    if (env && env.DB) {
      await env.DB.batch([
        env.DB.prepare("DELETE FROM sessions WHERE expires_at < ?").bind(Date.now()),
        env.DB.prepare("INSERT INTO sessions (token_hash, user_id, user_name, role, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?)")
          .bind(tokenHash, matchedUser.id, matchedUser.name, matchedUser.role, expiresAt, nowIso)
      ]);
    } else {
      Object.keys(this.sessions).forEach((k) => {
        if (this.sessions[k].expiresAt < Date.now()) delete this.sessions[k];
      });
      this.sessions[tokenHash] = {
        userId: matchedUser.id,
        userName: matchedUser.name,
        role: matchedUser.role,
        expiresAt,
        createdAt: nowIso
      };
      this.saveLocalDisk();
    }

    const signedCookie = await createSignedCookie(rawToken, this.getSessionSecret(env));
    return {
      success: true,
      signedCookie,
      user: {
        id: matchedUser.id,
        name: matchedUser.name,
        role: matchedUser.role,
        email: matchedUser.email || "",
        mustRotatePin: Boolean(matchedUser.mustRotatePin),
        mustChangePassword: Boolean(matchedUser.mustChangePassword),
        hasRecoveryCode: Boolean(matchedUser.recoveryCodeHash && matchedUser.recoveryCodeSalt)
      }
    };
  }

  async verifySessionCookie(cookieValue, env = null) {
    if (!cookieValue) return null;
    await this.load(env);
    const rawToken = await verifySignedCookie(cookieValue, this.getSessionSecret(env));
    if (!rawToken) return null;
    const tokenHash = await sha256Hex(rawToken);
    const now = Date.now();

    if (env && env.DB) {
      const row = await env.DB.prepare(
        "SELECT s.user_id, s.user_name, s.role, s.expires_at, u.active, u.email, u.must_rotate_pin, u.must_change_password, u.recovery_code_hash, u.recovery_code_salt FROM sessions s JOIN users u ON s.user_id = u.id WHERE s.token_hash = ?"
      ).bind(tokenHash).first();
      if (!row || !row.active || Number(row.expires_at) < now) {
        if (row) await env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(tokenHash).run();
        return null;
      }
      return {
        id: row.user_id,
        name: row.user_name,
        role: row.role,
        email: row.email || "",
        mustRotatePin: Boolean(row.must_rotate_pin),
        mustChangePassword: Boolean(row.must_change_password),
        hasRecoveryCode: Boolean(row.recovery_code_hash && row.recovery_code_salt),
        tokenHash
      };
    }

    const sess = this.sessions[tokenHash];
    if (!sess || sess.expiresAt < now) {
      if (sess) {
        delete this.sessions[tokenHash];
        this.saveLocalDisk();
      }
      return null;
    }
    const user = this.users.find((u) => u.id === sess.userId && u.active);
    if (!user) {
      delete this.sessions[tokenHash];
      this.saveLocalDisk();
      return null;
    }
    return {
      id: user.id,
      name: user.name,
      role: user.role,
      email: user.email || "",
      mustRotatePin: Boolean(user.mustRotatePin),
      mustChangePassword: Boolean(user.mustChangePassword),
      hasRecoveryCode: Boolean(user.recoveryCodeHash && user.recoveryCodeSalt),
      tokenHash
    };
  }

  async revokeSessionCookie(cookieValue, env = null) {
    if (!cookieValue) return;
    await this.load(env);
    const rawToken = await verifySignedCookie(cookieValue, this.getSessionSecret(env));
    if (!rawToken) return;
    const tokenHash = await sha256Hex(rawToken);
    if (env && env.DB) {
      await env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(tokenHash).run();
    } else if (this.sessions[tokenHash]) {
      delete this.sessions[tokenHash];
      this.saveLocalDisk();
    }
  }

  // --- User & PIN Management (Owner only) ---
  getUsers() {
    return this.users
      .filter((u) => u.active)
      .map((u) => ({
        id: u.id,
        name: u.name,
        role: u.role,
        email: u.email || "",
        mustRotatePin: Boolean(u.mustRotatePin),
        mustChangePassword: Boolean(u.mustChangePassword),
        hasRecoveryCode: Boolean(u.recoveryCodeHash && u.recoveryCodeSalt),
        hasViewablePin: Boolean(u.pinEncrypted),
        createdAt: u.createdAt
      }));
  }

  async isPinUsed(candidatePin, excludeUserId = null, env = null) {
    const secret = this.getSessionSecret(env);
    for (const u of this.users.filter((x) => x.active && (!excludeUserId || x.id !== excludeUserId))) {
      if (await verifyPin(candidatePin, u.pinSalt, u.pinHash, secret)) {
        return true;
      }
    }
    return false;
  }

  async generateUniquePin(env = null) {
    for (let attempt = 0; attempt < 60; attempt++) {
      const candidate = generateFourDigitPin();
      if (WEAK_PINS.has(candidate)) continue;
      if (!(await this.isPinUsed(candidate, null, env))) return candidate;
    }
    throw new Error("Gagal menghasilkan PIN unik. Silakan coba lagi.");
  }

  async revealUserPin(userId, env = null) {
    await this.load(env);
    const target = this.users.find((u) => u.id === userId && u.active);
    if (!target) {
      return { success: false, status: 404, message: "Akun pengguna tidak ditemukan." };
    }
    if (!target.pinEncrypted) {
      return {
        success: false,
        status: 404,
        code: "LEGACY_PIN_UNAVAILABLE",
        message: "PIN akun ini dibuat sebelum fitur Lihat PIN aktif. Klik 'Buat PIN Baru' sekali agar PIN tersimpan aman dan bisa dilihat kapan saja."
      };
    }
    const plainPin = await decryptPin(target.pinEncrypted, target.pinSalt, this.getSessionSecret(env));
    if (!plainPin || !/^\d{4}$/.test(plainPin)) {
      return {
        success: false,
        status: 404,
        code: "LEGACY_PIN_UNAVAILABLE",
        message: "PIN tersimpan tidak dapat dibuka. Klik 'Buat PIN Baru' untuk memperbarui."
      };
    }
    return {
      success: true,
      user: { id: target.id, name: target.name, role: target.role },
      pin: plainPin
    };
  }

  async createUser({ name, role }, env = null) {
    await this.load(env);
    const cleanName = sanitizeText(name, 60);
    if (cleanName.length < 2) {
      throw new Error("Nama pengguna minimal 2 huruf.");
    }
    const cleanRole = role === "owner" ? "owner" : "karyawan";
    const dup = this.users.some((u) => u.active && u.name.toLowerCase() === cleanName.toLowerCase() && u.role === cleanRole);
    if (dup) {
      throw new Error(`Akun "${cleanName}" sudah terdaftar.`);
    }

    const generatedPin = await this.generateUniquePin(env);
    const { salt, pinHash, pinEncrypted } = await this.buildPinCredentials(generatedPin, this.getSessionSecret(env));
    const userObj = {
      id: "USR-" + randomHex(4).toUpperCase(),
      name: cleanName,
      role: cleanRole,
      email: "",
      passwordHash: "",
      passwordSalt: "",
      pinHash,
      pinSalt: salt,
      pinEncrypted,
      active: true,
      mustRotatePin: false,
      mustChangePassword: false,
      createdAt: getWibShortDate()
    };

    if (env && env.DB) {
      await env.DB.prepare("INSERT INTO users (id, name, role, email, password_hash, password_salt, pin_hash, pin_salt, pin_encrypted, active, must_rotate_pin, must_change_password, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
        .bind(userObj.id, userObj.name, userObj.role, "", "", "", userObj.pinHash, userObj.pinSalt, userObj.pinEncrypted, 1, 0, 0, userObj.createdAt).run();
    } else {
      this.users.push(userObj);
      this.saveLocalDisk();
    }

    return {
      user: { id: userObj.id, name: userObj.name, role: userObj.role, hasViewablePin: true, createdAt: userObj.createdAt },
      generatedPin
    };
  }

  async resetUserPin(userId, env = null) {
    await this.load(env);
    const target = this.users.find((u) => u.id === userId && u.active);
    if (!target) throw new Error("Akun pengguna tidak ditemukan.");

    const generatedPin = await this.generateUniquePin(env);
    const { salt, pinHash, pinEncrypted } = await this.buildPinCredentials(generatedPin, this.getSessionSecret(env));

    if (env && env.DB) {
      await env.DB.batch([
        env.DB.prepare("UPDATE users SET pin_hash = ?, pin_salt = ?, pin_encrypted = ?, must_rotate_pin = 0 WHERE id = ?")
          .bind(pinHash, salt, pinEncrypted, userId),
        env.DB.prepare("DELETE FROM sessions WHERE user_id = ?").bind(userId)
      ]);
    } else {
      Object.keys(this.sessions).forEach((tok) => {
        if (this.sessions[tok].userId === userId) delete this.sessions[tok];
      });
    }

    target.pinHash = pinHash;
    target.pinSalt = salt;
    target.pinEncrypted = pinEncrypted;
    target.mustRotatePin = false;
    if (!env || !env.DB) {
      this.saveLocalDisk();
    }

    return {
      user: { id: target.id, name: target.name, role: target.role, hasViewablePin: true },
      generatedPin
    };
  }

  async deleteUser(userId, actingUserId, env = null) {
    await this.load(env);
    const target = this.users.find((u) => u.id === userId && u.active);
    if (!target) throw new Error("Akun pengguna tidak ditemukan.");
    if (userId === actingUserId) {
      throw new Error("Tidak bisa menghapus akun yang sedang Anda pakai.");
    }
    if (target.role === "owner") {
      const ownersCount = this.users.filter((u) => u.active && u.role === "owner").length;
      if (ownersCount <= 1) {
        throw new Error("Minimal harus tersisa 1 akun Owner.");
      }
    }

    if (env && env.DB) {
      await env.DB.batch([
        env.DB.prepare("DELETE FROM sessions WHERE user_id = ?").bind(userId),
        env.DB.prepare("DELETE FROM trusted_devices WHERE user_id = ?").bind(userId),
        env.DB.prepare("DELETE FROM users WHERE id = ?").bind(userId)
      ]);
    } else {
      this.users = this.users.filter((u) => u.id !== userId);
      Object.keys(this.sessions).forEach((tok) => {
        if (this.sessions[tok].userId === userId) delete this.sessions[tok];
      });
      Object.keys(this.trustedDevices).forEach((hash) => {
        if (this.trustedDevices[hash].userId === userId) delete this.trustedDevices[hash];
      });
      this.saveLocalDisk();
    }

    return { success: true, deletedName: target.name };
  }

  // --- Shift / Open & Close Day ---
  getStatus() {
    this.syncActiveBatchAlias();
    return {
      isStoreOpened: this.isStoreOpened,
      openedAt: this.openedAt,
      openedBy: this.openedBy,
      closedAt: this.closedAt,
      activeBatches: this.activeBatches,
      activeBatch: this.activeBatch,
      closeDayRecord: this.closeDayRecord
    };
  }

  async openStore(operatorUser, env = null) {
    await this.load(env);
    const opName = sanitizeText(operatorUser?.name, 60) || "Karyawan";
    const todayStr = getWibShortDate();

    if (this.closeDayRecord || (this.cycle.date && this.cycle.date !== todayStr)) {
      const prevFinal = Number(this.closeDayRecord?.totalPhysical ?? this.cycle.sisaAkhirBuku) || 0;
      const prevKedai = Number(this.closeDayRecord?.physicalKedai ?? this.cycle.sisaFisikKedai) || 0;
      const prevFreezer = Number(this.closeDayRecord?.physicalFreezer ?? (prevFinal - prevKedai)) || 0;

      this.cycle.stokAwal = prevFinal;
      this.cycle.masukProduksi = 0;
      this.cycle.keluarPenjualanRandu = 0;
      this.cycle.keluarSampel = 0;
      this.cycle.sisaAkhirBuku = prevFinal;
      this.cycle.sisaFisikKedai = prevKedai;
      this.cycle.sisaFisikFreezer = prevFreezer;
      this.cycle.totalFisikHitung = prevFinal;
      this.cycle.selisih = 0;
      this.cycle.statusNeraca = "SEIMBANG_COCOK";
      this.cycle.date = todayStr;

      if (Array.isArray(this.cycle.productsBreakdown)) {
        this.cycle.productsBreakdown.forEach((p) => {
          p.stokAwal = Number(p.sisaAkhir ?? p.stokAwal) || 0;
          p.masuk = 0;
          p.keluarJual = 0;
          p.keluarSampel = 0;
          p.sisaAkhir = p.stokAwal;
          p.status = "Cocok ✓";
        });
      }
      this.closeDayRecord = null;
    }

    this.isStoreOpened = true;
    this.openedAt = getWibTimeStr();
    this.openedBy = opName;
    this.closedAt = null;
    await this.persist(env, { state: true });

    return {
      success: true,
      message: `Toko & Dapur resmi dibuka pada ${this.openedAt} oleh ${opName}.`,
      openedAt: this.openedAt,
      openedBy: opName,
      cycle: this.cycle
    };
  }

  async closeStore(data = {}, operatorUser = null, env = null) {
    await this.load(env);
    if (this.activeBatches.length > 0) {
      const names = this.activeBatches.slice(0, 3).map((b) => b.productName).join(", ");
      const more = this.activeBatches.length > 3 ? `, +${this.activeBatches.length - 3} lainnya` : "";
      throw new Error(`Masih ada ${this.activeBatches.length} batch aktif (${names}${more}) yang belum selesai disimpan. Selesaikan atau batalkan semua batch terlebih dahulu sebelum menutup toko.`);
    }

    const opName = sanitizeText(operatorUser?.name, 60) || "Karyawan";
    this.isStoreOpened = false;
    this.closedAt = getWibTimeStr();

    const kedaiCount = Math.max(0, Math.round(Number(data.kedaiCount ?? data.physicalKedai ?? this.cycle.sisaFisikKedai) || 0));
    const freezerCount = Math.max(0, Math.round(Number(data.freezerCount ?? data.physicalFreezer ?? this.cycle.sisaFisikFreezer) || 0));
    const totalCount = kedaiCount + freezerCount;
    const difference = totalCount - (Number(this.cycle.sisaAkhirBuku) || 0);

    this.cycle.sisaFisikKedai = kedaiCount;
    this.cycle.sisaFisikFreezer = freezerCount;
    this.cycle.totalFisikHitung = totalCount;
    this.cycle.selisih = difference;
    this.cycle.statusNeraca = difference === 0 ? "SEIMBANG_COCOK" : "ADA_SELISIH";

    this.closeDayRecord = {
      closedAt: this.closedAt,
      closedBy: opName,
      date: this.cycle.date || getWibShortDate(),
      expectedStock: Number(this.cycle.sisaAkhirBuku) || 0,
      physicalKedai: kedaiCount,
      physicalFreezer: freezerCount,
      totalPhysical: totalCount,
      difference,
      status: difference === 0 ? "COCOK_SEMPURNA" : "ADA_SELISIH",
      notes: sanitizeText(data.notes, 200)
    };

    await this.persist(env, { state: true });

    return {
      success: true,
      message: `Shift berhasil ditutup pada ${this.closedAt}.`,
      record: this.closeDayRecord,
      cycle: this.cycle
    };
  }

  // --- Master & Products ---
  getProducts() {
    return Object.values(this.products);
  }

  getProduct(key) {
    return this.products[key] || null;
  }

  async saveProduct(data, env = null) {
    await this.load(env);
    if (!data || !sanitizeText(data.name, 80)) {
      throw new Error("Nama produk wajib diisi.");
    }
    const cleanName = sanitizeText(data.name, 80);
    const key = sanitizeText(data.key || cleanName.toLowerCase().replace(/[^a-z0-9]/g, "_"), 50);
    if (!key) throw new Error("Kode produk tidak valid.");

    const existing = this.products[key] || {};
    const perBatch = Math.max(1, Math.round(Number(data.perBatch) || existing.perBatch || 100));
    const sellingPrice = Math.max(0, Math.round(Number(data.sellingPrice ?? existing.sellingPrice) || 0));
    const rawIngredients = Array.isArray(data.ingredients) ? data.ingredients : (existing.ingredients || []);
    const ingredients = rawIngredients
      .filter((ing) => sanitizeText(ing.name, 80))
      .map((ing) => ({
        name: sanitizeText(ing.name, 80),
        qty: Math.max(0, Number(ing.qty) || 0),
        unit: sanitizeText(ing.unit, 20) || "Kg",
        costPerUnit: Math.max(0, Math.round(Number(ing.costPerUnit) || 0))
      }));

    if (ingredients.length === 0) {
      throw new Error("Minimal harus ada 1 bahan baku.");
    }

    const totalCost = ingredients.reduce((sum, ing) => sum + ing.qty * ing.costPerUnit, 0);
    const estHpp = perBatch > 0 ? Math.round(totalCost / perBatch) : 0;

    const saved = {
      id: data.id || existing.id || `PROD-${String(Object.keys(this.products).length + 1).padStart(2, "0")}`,
      key,
      category: sanitizeText(data.category, 30) || existing.category || "pempek",
      name: cleanName,
      description: sanitizeText(data.description, 150) || existing.description || "Menu olahan Jeol Food",
      perBatch,
      unit: "Pcs",
      shelfLifeDays: Math.max(1, Math.round(Number(data.shelfLifeDays) || existing.shelfLifeDays || 30)),
      currentStock: Number(data.currentStock ?? existing.currentStock) || 0,
      estHpp,
      sellingPrice,
      ingredients
    };

    this.products[key] = saved;

    if (this.cycle && Array.isArray(this.cycle.productsBreakdown)) {
      const idx = this.cycle.productsBreakdown.findIndex((p) => p.key === key);
      if (idx === -1) {
        this.cycle.productsBreakdown.push({
          key,
          name: saved.name,
          stokAwal: 0,
          masuk: 0,
          keluarJual: 0,
          keluarSampel: 0,
          sisaAkhir: 0,
          status: "Cocok ✓"
        });
      } else {
        this.cycle.productsBreakdown[idx].name = saved.name;
      }
    }

    await this.persist(env, { products: true, state: true });
    return saved;
  }

  async deleteProduct(key, env = null) {
    await this.load(env);
    if (!this.products[key]) return false;
    if (Object.keys(this.products).length <= 1) {
      throw new Error("Minimal harus tersisa 1 menu resep.");
    }
    delete this.products[key];
    if (this.cycle && Array.isArray(this.cycle.productsBreakdown)) {
      this.cycle.productsBreakdown = this.cycle.productsBreakdown.filter((p) => p.key !== key);
    }
    await this.persist(env, { products: true, state: true });
    return true;
  }

  // --- Production Workflow ---
  async startBatch({ productKey, batchNum, batchSize, targetOutput, ingredients }, operatorUser = null, env = null) {
    await this.load(env);
    if (!this.isStoreOpened) {
      throw new Error("Toko belum dibuka. Silakan buka toko terlebih dahulu.");
    }
    if (this.activeBatches.length >= MAX_PARALLEL_ACTIVE_BATCHES) {
      throw new Error(`Maksimal ${MAX_PARALLEL_ACTIVE_BATCHES} batch aktif dapat berjalan bersamaan. Selesaikan atau batalkan salah satu batch terlebih dahulu.`);
    }

    const prod = this.getProduct(productKey);
    if (!prod) throw new Error("Produk tidak ditemukan.");

    const num = Math.max(1, Number(batchNum ?? batchSize) || 1);
    const target = Math.max(1, Math.round(Number(targetOutput) > 0 ? Number(targetOutput) : prod.perBatch * num));
    const todayStr = getWibDateKey();
    const prefix = `BAT-${todayStr}-`;

    const allKnown = [...this.batches, ...this.activeBatches];
    const maxSeq = allKnown.reduce((max, b) => {
      const idStr = String(b?.id || "");
      if (!idStr.startsWith(prefix)) return max;
      const n = parseInt(idStr.slice(prefix.length), 10);
      return Number.isFinite(n) && n > max ? n : max;
    }, 0);
    let seq = maxSeq + 1;
    let nextBatchId = `${prefix}${String(seq).padStart(2, "0")}`;
    while (allKnown.some((b) => b.id === nextBatchId)) {
      seq += 1;
      nextBatchId = `${prefix}${String(seq).padStart(2, "0")}`;
    }

    const requiredIngredients = Array.isArray(ingredients) && ingredients.length > 0
      ? ingredients.map((ing) => ({
          name: sanitizeText(ing.name, 80),
          qty: Math.max(0, Number(Number(ing.qty).toFixed(2)) || 0),
          unit: sanitizeText(ing.unit, 20) || "Kg"
        }))
      : prod.ingredients.map((ing) => ({
          name: ing.name,
          qty: Number((ing.qty * (target / (prod.perBatch || 100))).toFixed(2)),
          unit: ing.unit
        }));

    const operatorName = sanitizeText(operatorUser?.name, 60) || "Karyawan";
    const materialDeductions = [];
    const materialShortages = [];
    const shortageLogs = [];

    if (this.locations && Array.isArray(requiredIngredients)) {
      requiredIngredients.forEach((ing) => {
        const usedQty = Math.max(0, Number(Number(ing.qty).toFixed(2)) || 0);
        if (usedQty <= 0) return;
        const matched = findRawMaterialLocationItem(this.locations, ing.name);
        if (!matched || !matched.item) return;

        const beforeQty = Math.max(0, Number(Number(matched.item.qty).toFixed(2)) || 0);
        const deductedQty = Number(Math.min(beforeQty, usedQty).toFixed(2));
        const afterQty = Math.max(0, Number((beforeQty - deductedQty).toFixed(2)));
        const shortageQty = Number(Math.max(0, usedQty - beforeQty).toFixed(2));
        const unit = matched.item.unit || ing.unit || "Kg";

        matched.item.qty = afterQty;
        materialDeductions.push({
          locKey: matched.locKey,
          locName: matched.locName,
          itemName: matched.item.name,
          ingredientName: ing.name,
          requestedQty: usedQty,
          deductedQty,
          shortageQty,
          unit
        });

        if (shortageQty > 0) {
          materialShortages.push({
            name: matched.item.name,
            ingredientName: ing.name,
            requestedQty: usedQty,
            availableBefore: beforeQty,
            shortageQty,
            unit,
            location: matched.locName
          });

          const logEntry = {
            id: "LOG-SHRT-" + Date.now().toString().slice(-6) + randomHex(2).toUpperCase(),
            date: getWibShortDate(),
            time: getWibTimeStr(),
            type: "SHORTAGE",
            typeLabel: "⚠️ Bahan Kurang",
            materialName: matched.item.name,
            qty: shortageQty,
            unit,
            location: matched.locName,
            partner: `Dapur • ${nextBatchId}`,
            notes: `Produksi ${prod.name} (${nextBatchId}) tetap dijalankan oleh ${operatorName}. Butuh ${usedQty} ${unit}, stok sistem ${beforeQty} ${unit} (kurang ${shortageQty} ${unit}).`,
            operator: operatorName
          };
          this.materialLogs.unshift(logEntry);
          shortageLogs.push(logEntry);
        }
      });
    }

    const newBatch = {
      id: nextBatchId,
      batchId: nextBatchId,
      dateKey: todayStr,
      productKey,
      productName: prod.name,
      batchNum: num,
      targetOutput: target,
      operatorId: operatorUser?.id || "",
      operator: operatorName,
      requiredIngredients,
      materialsDeducted: true,
      materialDeductions,
      materialShortages,
      startedAt: getWibTimeStr(),
      status: "RUNNING"
    };

    this.activeBatches.push(newBatch);
    this.syncActiveBatchAlias();

    await this.persist(env, {
      state: true,
      locations: materialDeductions.length > 0,
      newLogs: shortageLogs.length > 0 ? shortageLogs : undefined
    });
    return newBatch;
  }

  async finishCooking({ batchId, actualOutput, rejectQty, outputs, reasonCode, customNote }, env = null) {
    await this.load(env);
    const idx = this.findActiveBatchIndex(batchId);
    const targetBatch = this.activeBatches[idx];

    let normalizedOutputs = [];
    if (Array.isArray(outputs) && outputs.length > 0) {
      const seenKeys = new Set();
      outputs.forEach((o) => {
        const key = sanitizeText(o?.productKey, 60);
        if (!key) throw new Error("Produk varian tidak valid.");
        if (seenKeys.has(key)) {
          throw new Error("Varian produk yang sama tidak boleh dipilih dua kali.");
        }
        seenKeys.add(key);
        const prod = this.getProduct(key);
        const resolvedName = prod?.name || (key === targetBatch.productKey ? targetBatch.productName : sanitizeText(o?.productName, 80));
        if (!prod && key !== targetBatch.productKey) {
          throw new Error(`Varian produk "${key}" tidak ditemukan.`);
        }
        const a = Math.max(0, Math.round(Number(o?.actualOutput ?? o?.actual) || 0));
        const r = Math.max(0, Math.round(Number(o?.rejectQty) || 0));
        normalizedOutputs.push({
          productKey: key,
          productName: resolvedName || key,
          actual: a,
          rejectQty: r
        });
      });
    } else {
      const a = Math.max(0, Math.round(Number(actualOutput) || 0));
      const r = Math.max(0, Math.round(Number(rejectQty) || 0));
      normalizedOutputs.push({
        productKey: targetBatch.productKey,
        productName: targetBatch.productName,
        actual: a,
        rejectQty: r
      });
    }

    const totalActual = normalizedOutputs.reduce((sum, o) => sum + o.actual, 0);
    const totalReject = normalizedOutputs.reduce((sum, o) => sum + o.rejectQty, 0);
    if (totalActual === 0 && totalReject === 0) {
      throw new Error("Masukkan jumlah hasil bagus atau produk gagal minimal pada satu varian.");
    }

    const target = Math.max(1, Number(targetBatch.targetOutput) || 1);
    const yieldPct = Number(((totalActual / target) * 100).toFixed(1));

    let ragStatus = "HIJAU";
    if (yieldPct < 80.0) ragStatus = "MERAH";
    else if (yieldPct < 90.0) ragStatus = "KUNING";

    const cleanCode = sanitizeText(reasonCode, 120);
    const cleanNote = sanitizeText(customNote, 150);
    let finalReason = cleanCode || (totalReject > 0 ? "Ada produk tidak lolos" : "Normal");
    if (cleanNote) finalReason += ` - ${cleanNote}`;

    targetBatch.outputs = normalizedOutputs;
    targetBatch.isMultiOutput = normalizedOutputs.length > 1;
    targetBatch.actual = totalActual;
    targetBatch.rejectQty = totalReject;
    targetBatch.yield = yieldPct;
    targetBatch.reason = finalReason;
    targetBatch.ragStatus = ragStatus;
    targetBatch.status = "COOKED_WAITING_ALLOCATION";
    this.syncActiveBatchAlias();

    await this.persist(env, { state: true });
    return targetBatch;
  }

  async allocateStock({ batchId, toFreezer, toKedai, allocations }, env = null) {
    await this.load(env);
    const idx = this.findActiveBatchIndex(batchId);
    const targetBatch = this.activeBatches[idx];

    const batchOutputs = Array.isArray(targetBatch.outputs) && targetBatch.outputs.length > 0
      ? targetBatch.outputs
      : [{
          productKey: targetBatch.productKey,
          productName: targetBatch.productName,
          actual: Number(targetBatch.actual) || 0,
          rejectQty: Number(targetBatch.rejectQty) || 0
        }];

    let allocEntries = [];
    if (Array.isArray(allocations) && allocations.length > 0) {
      const allocMap = new Map();
      allocations.forEach((a) => {
        const key = sanitizeText(a?.productKey, 60);
        if (key) allocMap.set(key, a);
      });
      batchOutputs.forEach((out) => {
        const matchedAlloc = allocMap.get(out.productKey);
        const f = Math.max(0, Math.round(Number(matchedAlloc?.toFreezer) || 0));
        const k = Math.max(0, Math.round(Number(matchedAlloc?.toKedai) || 0));
        if (f + k !== out.actual) {
          throw new Error(`Total simpan Freezer + Kedai untuk ${out.productName} (${f + k} Pcs) harus sama dengan hasil bagus (${out.actual} Pcs).`);
        }
        allocEntries.push({ ...out, toFreezer: f, toKedai: k });
      });
    } else {
      if (batchOutputs.length > 1) {
        throw new Error("Lengkapi pembagian Freezer & Kedai untuk setiap varian terlebih dahulu.");
      }
      const single = batchOutputs[0];
      const f = Math.max(0, Math.round(Number(toFreezer) || 0));
      const k = Math.max(0, Math.round(Number(toKedai) || 0));
      if (f + k !== single.actual) {
        throw new Error(`Total simpan ke Freezer + Kedai (${f + k}) harus sama dengan hasil bagus (${single.actual} Pcs).`);
      }
      allocEntries.push({ ...single, toFreezer: f, toKedai: k });
    }

    const isMulti = allocEntries.length > 1;
    const prodDateKey = targetBatch.dateKey || getWibDateKey();
    const rawBahanSummary = (targetBatch.requiredIngredients || []).map((i) => `${i.qty}${i.unit} ${i.name.split(" ")[0]}`).join(", ");
    const totalTarget = Math.max(1, Number(targetBatch.targetOutput) || 1);
    const totalProducedWeight = allocEntries.reduce((sum, e) => sum + Math.max(0, e.actual + e.rejectQty), 0);

    let remainingTargetShare = totalTarget;
    const completedRecords = allocEntries.map((entry, entryIdx) => {
      const prodDef = this.products?.[entry.productKey];
      const shelfLifeDays = Math.max(1, Math.round(Number(prodDef?.shelfLifeDays) || 30));
      const expiryDateKey = addDaysToDateKey(prodDateKey, shelfLifeDays);
      const suffix = entryIdx < 26 ? String.fromCharCode(65 + entryIdx) : String(entryIdx + 1);
      const recordId = isMulti ? `${targetBatch.id}-${suffix}` : targetBatch.id;

      let targetShare = totalTarget;
      if (isMulti) {
        if (entryIdx === allocEntries.length - 1) {
          targetShare = Math.max(1, remainingTargetShare);
        } else {
          const shareRatio = totalProducedWeight > 0
            ? (entry.actual + entry.rejectQty) / totalProducedWeight
            : (1 / allocEntries.length);
          targetShare = Math.max(1, Math.round(totalTarget * shareRatio));
          remainingTargetShare = Math.max(1, remainingTargetShare - targetShare);
        }
      }

      return {
        id: recordId,
        batchId: recordId,
        parentBatchId: isMulti ? targetBatch.id : "",
        dateKey: prodDateKey,
        time: targetBatch.startedAt || getWibTimeStr(),
        operatorId: targetBatch.operatorId || "",
        operator: targetBatch.operator || "Karyawan",
        productKey: entry.productKey,
        product: entry.productName,
        batchNum: targetBatch.batchNum || 1,
        usedBahan: isMulti
          ? `Adonan ${targetBatch.id} (${allocEntries.length} varian) • ${rawBahanSummary}`
          : rawBahanSummary,
        target: targetShare,
        actual: entry.actual,
        rejectQty: entry.rejectQty,
        yield: targetBatch.yield,
        reason: targetBatch.reason,
        status: targetBatch.ragStatus,
        allocatedFreezer: entry.toFreezer,
        allocatedKedai: entry.toKedai,
        shelfLifeDays,
        expiryDateKey,
        remainingFreezer: entry.toFreezer,
        remainingKedai: entry.toKedai
      };
    });

    for (let i = completedRecords.length - 1; i >= 0; i -= 1) {
      this.batches.unshift(completedRecords[i]);
    }

    const totalActual = allocEntries.reduce((sum, e) => sum + e.actual, 0);
    const totalF = allocEntries.reduce((sum, e) => sum + e.toFreezer, 0);
    const totalK = allocEntries.reduce((sum, e) => sum + e.toKedai, 0);

    this.cycle.masukProduksi = (Number(this.cycle.masukProduksi) || 0) + totalActual;
    this.cycle.sisaAkhirBuku = (Number(this.cycle.stokAwal) || 0) + this.cycle.masukProduksi - (Number(this.cycle.keluarPenjualanRandu) || 0) - (Number(this.cycle.keluarSampel) || 0);
    this.cycle.sisaFisikKedai = (Number(this.cycle.sisaFisikKedai) || 0) + totalK;
    this.cycle.sisaFisikFreezer = (Number(this.cycle.sisaFisikFreezer) || 0) + totalF;
    this.cycle.totalFisikHitung = this.cycle.sisaFisikKedai + this.cycle.sisaFisikFreezer;
    this.cycle.selisih = this.cycle.totalFisikHitung - this.cycle.sisaAkhirBuku;
    this.cycle.statusNeraca = this.cycle.selisih === 0 ? "SEIMBANG_COCOK" : "ADA_SELISIH";

    allocEntries.forEach((entry) => {
      if (Array.isArray(this.cycle.productsBreakdown)) {
        let pRow = this.cycle.productsBreakdown.find((p) => p.key === entry.productKey);
        if (!pRow) {
          pRow = {
            key: entry.productKey,
            name: entry.productName,
            stokAwal: 0,
            masuk: 0,
            keluarJual: 0,
            keluarSampel: 0,
            sisaAkhir: 0,
            status: "Cocok ✓"
          };
          this.cycle.productsBreakdown.push(pRow);
        }
        pRow.masuk = (Number(pRow.masuk) || 0) + entry.actual;
        pRow.sisaAkhir = (Number(pRow.stokAwal) || 0) + pRow.masuk - (Number(pRow.keluarJual) || 0) - (Number(pRow.keluarSampel) || 0);
      }

      if (this.products[entry.productKey]) {
        this.products[entry.productKey].currentStock =
          (Number(this.products[entry.productKey].currentStock) || 0) + entry.toKedai;
      }

      if (this.locations) {
        const prodKey = entry.productKey;
        const prodName = entry.productName;

        if (this.locations.freezer_produk_jadi?.items) {
          let fItem = findFinishedLocItem(this.locations.freezer_produk_jadi.items, prodKey, prodName);
          if (!fItem && entry.toFreezer > 0) {
            fItem = { productKey: prodKey, name: `${prodName} (Vakum)`, qty: 0, unit: "Pcs" };
            this.locations.freezer_produk_jadi.items.push(fItem);
          }
          if (fItem) fItem.qty = (Number(fItem.qty) || 0) + entry.toFreezer;
        }

        if (this.locations.kedai_outlet?.items) {
          let kItem = findFinishedLocItem(this.locations.kedai_outlet.items, prodKey, prodName);
          if (!kItem && entry.toKedai > 0) {
            kItem = { productKey: prodKey, name: `${prodName} Fresh`, qty: 0, unit: "Pcs" };
            this.locations.kedai_outlet.items.push(kItem);
          }
          if (kItem) kItem.qty = (Number(kItem.qty) || 0) + entry.toKedai;
        }
      }
    });

    if (this.locations && !targetBatch.materialsDeducted && Array.isArray(targetBatch.requiredIngredients)) {
      targetBatch.requiredIngredients.forEach((ing) => {
        const usedQty = Math.max(0, Number(ing.qty) || 0);
        const matched = findRawMaterialLocationItem(this.locations, ing.name);
        if (matched && matched.item) {
          matched.item.qty = Math.max(0, Number(((Number(matched.item.qty) || 0) - usedQty).toFixed(2)));
        }
      });
    }

    const finishedBatch = {
      ...targetBatch,
      status: "COMPLETED",
      allocatedFreezer: totalF,
      allocatedKedai: totalK,
      completedBatches: completedRecords
    };
    this.activeBatches.splice(idx, 1);
    this.syncActiveBatchAlias();

    await this.persist(env, { state: true, products: true, locations: true, newBatches: completedRecords });
    return finishedBatch;
  }

  async cancelActiveBatch({ batchId }, operatorUser = null, env = null) {
    await this.load(env);
    const idx = this.findActiveBatchIndex(batchId);
    const [removed] = this.activeBatches.splice(idx, 1);

    const refundedMaterials = [];
    if (this.locations && removed?.materialsDeducted && Array.isArray(removed.materialDeductions)) {
      removed.materialDeductions.forEach((d) => {
        const refundQty = Math.max(0, Number(Number(d.deductedQty).toFixed(2)) || 0);
        if (refundQty <= 0) return;

        let targetItem = null;
        const locItems = this.locations?.[d.locKey]?.items;
        if (Array.isArray(locItems) && d.itemName) {
          targetItem = locItems.find((i) => String(i?.name || "").trim().toLowerCase() === String(d.itemName).trim().toLowerCase()) || null;
        }
        if (!targetItem) {
          const fallback = findRawMaterialLocationItem(this.locations, d.itemName || d.ingredientName);
          targetItem = fallback?.item || null;
        }
        if (targetItem) {
          targetItem.qty = Number(((Number(targetItem.qty) || 0) + refundQty).toFixed(2));
          refundedMaterials.push({
            name: targetItem.name,
            qty: refundQty,
            unit: targetItem.unit || d.unit || "Kg"
          });
        }
      });
    }

    this.syncActiveBatchAlias();
    await this.persist(env, { state: true, locations: refundedMaterials.length > 0 });
    return {
      cancelledBatch: removed,
      cancelledBy: sanitizeText(operatorUser?.name, 60) || "Karyawan",
      activeBatches: this.activeBatches,
      locations: this.locations,
      refundedMaterials
    };
  }

  // --- Inventory: Restock Raw Materials from Supplier ---
  async restockMaterial({ materialKey, qty, supplier, notes }, operatorUser = null, env = null) {
    await this.load(env);
    const rawQty = Number(qty);
    if (!Number.isFinite(rawQty) || rawQty <= 0) {
      throw new Error("Jumlah bahan masuk harus lebih dari 0.");
    }
    const quantity = Number(rawQty.toFixed(2));
    const supp = sanitizeText(supplier, 80) || "Supplier Langganan";
    const note = sanitizeText(notes, 150) || "Penerimaan bahan baku fisik";

    const materialMap = {
      ikan_tenggiri: { name: "Daging Ikan Tenggiri Giling", locKey: "freezer_dapur", unit: "Kg" },
      ikan_kulit: { name: "Daging Ikan Kulit / Campur", locKey: "freezer_dapur", unit: "Kg" },
      tapioka: { name: "Tepung Tapioka Super", locKey: "gudang_kering", unit: "Kg" },
      bumbu: { name: "Bumbu & Garam Racik", locKey: "gudang_kering", unit: "Kg" },
      tahu_putih: { name: "Tahu Putih Segar (Supplier Pabrik)", locKey: "gudang_kering", unit: "Pcs" }
    };

    const targetDef = materialMap[materialKey] || {
      name: sanitizeText(materialKey, 60) || "Bahan Baku",
      locKey: "gudang_kering",
      unit: "Kg"
    };
    const loc = this.locations[targetDef.locKey];
    let foundItem = null;
    let targetLocation = "";

    if (loc && Array.isArray(loc.items)) {
      foundItem = loc.items.find(
        (i) =>
          i.name.toLowerCase().includes(targetDef.name.toLowerCase()) ||
          (targetDef.name.toLowerCase().includes("ikan tenggiri") && i.name.toLowerCase().includes("ikan tenggiri"))
      );
      if (foundItem) {
        foundItem.qty = Number(((Number(foundItem.qty) || 0) + quantity).toFixed(2));
        targetLocation = loc.name;
      } else {
        foundItem = { name: targetDef.name, qty: quantity, unit: targetDef.unit, status: "Tersedia" };
        loc.items.push(foundItem);
        targetLocation = loc.name;
      }
    }

    const logEntry = {
      id: "LOG-IN-" + Date.now().toString().slice(-6) + randomHex(1).toUpperCase(),
      date: getWibShortDate(),
      time: getWibTimeStr(),
      type: "RESTOCK",
      typeLabel: "📥 Bahan Masuk",
      materialName: targetDef.name,
      qty: quantity,
      unit: targetDef.unit,
      location: targetLocation || loc?.name || "Gudang",
      partner: supp,
      notes: note,
      operator: sanitizeText(operatorUser?.name, 60) || "Owner"
    };

    this.materialLogs.unshift(logEntry);
    await this.persist(env, { locations: true, newLog: logEntry });

    return {
      success: true,
      message: `Berhasil mencatat masuk ${quantity} ${targetDef.unit} ${targetDef.name}.`,
      item: foundItem,
      locations: this.locations,
      log: logEntry
    };
  }

  sortBatchesFifo(a, b) {
    const expA = String(a.expiryDateKey || addDaysToDateKey(this.getBatchDateKey(a) || getWibDateKey(), a.shelfLifeDays || 30));
    const expB = String(b.expiryDateKey || addDaysToDateKey(this.getBatchDateKey(b) || getWibDateKey(), b.shelfLifeDays || 30));
    if (expA !== expB) return expA.localeCompare(expB);
    const dkA = String(this.getBatchDateKey(a) || "");
    const dkB = String(this.getBatchDateKey(b) || "");
    if (dkA !== dkB) return dkA.localeCompare(dkB);
    return String(a.id || "").localeCompare(String(b.id || ""));
  }

  enrichBatchWithExpiry(b, todayKey = getWibDateKey()) {
    const dateKey = this.getBatchDateKey(b) || todayKey;
    const prod = this.products?.[b.productKey];
    const shelfLifeDays = Math.max(1, Math.round(Number(b.shelfLifeDays) || Number(prod?.shelfLifeDays) || 30));
    const expiryDateKey = (b.expiryDateKey && /^\d{8}$/.test(b.expiryDateKey))
      ? b.expiryDateKey
      : addDaysToDateKey(dateKey, shelfLifeDays);
    const daysLeft = diffDaysDateKeys(todayKey, expiryDateKey);

    let expiryLevel = "hijau";
    let expiryStatusLabel = "Aman";
    if (daysLeft <= 0) {
      expiryLevel = "merah";
      expiryStatusLabel = "Kedaluwarsa";
    } else if (daysLeft <= 7) {
      expiryLevel = "merah";
      expiryStatusLabel = "Kritis";
    } else if (daysLeft <= 14) {
      expiryLevel = "kuning";
      expiryStatusLabel = "Mendekati Expired";
    }

    const remainingFreezer = Math.max(
      0,
      Number(b.remainingFreezer === undefined || b.remainingFreezer === null || Number(b.remainingFreezer) < 0 ? b.allocatedFreezer : b.remainingFreezer) || 0
    );
    const remainingKedai = Math.max(
      0,
      Number(b.remainingKedai === undefined || b.remainingKedai === null || Number(b.remainingKedai) < 0 ? b.allocatedKedai : b.remainingKedai) || 0
    );

    return {
      ...b,
      dateKey,
      productionDateLabel: formatDateKeyShort(dateKey),
      shelfLifeDays,
      expiryDateKey,
      expiryDateLabel: formatDateKeyShort(expiryDateKey),
      daysLeft,
      isExpired: daysLeft <= 0,
      expiryLevel,
      expiryStatusLabel,
      remainingFreezer,
      remainingKedai,
      remainingTotal: remainingFreezer + remainingKedai
    };
  }

  getFinishedBatchStockList() {
    const todayKey = getWibDateKey();
    const enriched = (this.batches || [])
      .map((b) => this.enrichBatchWithExpiry(b, todayKey))
      .filter((b) => b.remainingTotal > 0)
      .sort((a, b) => this.sortBatchesFifo(a, b));

    const firstFreezerByProduct = new Set();
    const firstKedaiByProduct = new Set();

    return enriched.map((b) => {
      const key = String(b.productKey || b.product || "");
      let isFifoPriorityFreezer = false;
      let isFifoPriorityKedai = false;
      if (b.remainingFreezer > 0 && !firstFreezerByProduct.has(key)) {
        firstFreezerByProduct.add(key);
        isFifoPriorityFreezer = true;
      }
      if (b.remainingKedai > 0 && !firstKedaiByProduct.has(key)) {
        firstKedaiByProduct.add(key);
        isFifoPriorityKedai = true;
      }
      return {
        ...b,
        isFifoPriorityFreezer,
        isFifoPriorityKedai
      };
    });
  }

  deductFifoBatchStock(productKey, productName, qty, mode = "freezer_to_kedai") {
    let remainingToDeduct = Math.max(0, Math.round(Number(qty) || 0));
    if (remainingToDeduct <= 0) return { updatedBatches: [], deductedBatches: [] };

    const prodKeyLower = String(productKey || "").toLowerCase();
    const prodFirstWord = String(productName || "").toLowerCase().split(" ")[0];

    const matching = (this.batches || [])
      .filter((b) => {
        this.normalizeBatchStockFields(b);
        const bKey = String(b.productKey || "").toLowerCase();
        const bName = String(b.product || "").toLowerCase();
        return (
          (prodKeyLower && bKey === prodKeyLower) ||
          (prodFirstWord && bName.includes(prodFirstWord))
        );
      })
      .sort((a, b) => this.sortBatchesFifo(a, b));

    const updatedBatches = [];
    const deductedBatches = [];

    for (const b of matching) {
      if (remainingToDeduct <= 0) break;
      const avail = mode === "kedai_out"
        ? (Number(b.remainingKedai) || 0)
        : (Number(b.remainingFreezer) || 0);
      if (avail <= 0) continue;

      const take = Math.min(avail, remainingToDeduct);
      if (mode === "freezer_to_kedai") {
        b.remainingFreezer = Math.max(0, (Number(b.remainingFreezer) || 0) - take);
        b.remainingKedai = (Number(b.remainingKedai) || 0) + take;
      } else if (mode === "freezer_out") {
        b.remainingFreezer = Math.max(0, (Number(b.remainingFreezer) || 0) - take);
      } else if (mode === "kedai_out") {
        b.remainingKedai = Math.max(0, (Number(b.remainingKedai) || 0) - take);
      }

      remainingToDeduct -= take;
      updatedBatches.push(b);
      deductedBatches.push({
        id: b.id,
        batchNum: b.batchNum || 1,
        dateKey: b.dateKey,
        expiryDateKey: b.expiryDateKey,
        qty: take
      });
    }

    return { updatedBatches, deductedBatches };
  }

  // --- Inventory: Transfer Finished Products (Freezer -> Kedai) ---
  async transferStock({ productKey, qty, notes }, operatorUser = null, env = null) {
    await this.load(env);
    const quantity = Math.round(Number(qty) || 0);
    if (quantity <= 0) {
      throw new Error("Jumlah produk yang dipindah harus lebih dari 0.");
    }

    const prod = this.products[productKey];
    const prodName = prod?.name || productKey;
    const freezerLoc = this.locations.freezer_produk_jadi;
    const kedaiLoc = this.locations.kedai_outlet;

    const fItem = findFinishedLocItem(freezerLoc.items, productKey, prodName);
    let kItem = findFinishedLocItem(kedaiLoc.items, productKey, prodName);

    if (!fItem || Number(fItem.qty) < quantity) {
      const avail = fItem ? Number(fItem.qty) : 0;
      throw new Error(`Stok di Freezer Cadangan kurang (Tersedia: ${avail} Pcs, Diminta: ${quantity} Pcs).`);
    }

    fItem.qty = Number(fItem.qty) - quantity;
    if (kItem) {
      kItem.qty = (Number(kItem.qty) || 0) + quantity;
    } else {
      kedaiLoc.items.push({ productKey, name: `${prodName} Fresh`, qty: quantity, unit: "Pcs" });
    }

    const { updatedBatches, deductedBatches } = this.deductFifoBatchStock(productKey, prodName, quantity, "freezer_to_kedai");

    this.cycle.sisaFisikFreezer = Math.max(0, (Number(this.cycle.sisaFisikFreezer) || 0) - quantity);
    this.cycle.sisaFisikKedai = (Number(this.cycle.sisaFisikKedai) || 0) + quantity;
    if (prod) prod.currentStock = (Number(prod.currentStock) || 0) + quantity;

    const cleanNote = sanitizeText(notes, 100);
    const fifoSummary = deductedBatches
      .map((d) => `B#${d.batchNum} (${d.qty} Pcs, Exp ${formatDateKeyShort(d.expiryDateKey)})`)
      .join(", ");
    const combinedNotes = cleanNote
      ? (fifoSummary ? `${cleanNote} • FIFO: ${fifoSummary}` : cleanNote)
      : (fifoSummary ? `FIFO: ${fifoSummary}` : "Pemindahan stok siap jual");

    const logEntry = {
      id: "LOG-TRF-" + Date.now().toString().slice(-6) + randomHex(1).toUpperCase(),
      date: getWibShortDate(),
      time: getWibTimeStr(),
      type: "TRANSFER",
      typeLabel: "🔄 Pindah ke Kedai",
      materialName: prodName,
      qty: quantity,
      unit: "Pcs",
      location: "Freezer Cadangan ➔ Kedai",
      partner: sanitizeText(operatorUser?.name, 60) || "Owner",
      notes: sanitizeText(combinedNotes, 150)
    };

    this.materialLogs.unshift(logEntry);
    await this.persist(env, { state: true, products: true, locations: true, newLog: logEntry, updatedBatches });

    return {
      success: true,
      message: `Berhasil memindahkan ${quantity} Pcs ${prodName} ke Kedai.`,
      locations: this.locations,
      cycle: this.cycle,
      finishedBatchStock: this.getFinishedBatchStockList(),
      movedBatches: deductedBatches,
      log: logEntry
    };
  }

  getMaterialLogs() {
    return this.materialLogs || [];
  }

  // --- Outflow: Special Sample ---
  async recordSample({ productKey, qty, purpose, reason }, operatorUser = null, env = null) {
    await this.load(env);
    const quantity = Math.round(Number(qty) || 0);
    if (quantity <= 0) throw new Error("Jumlah sampel harus lebih dari 0.");

    const samplePurpose = sanitizeText(purpose || reason, 80) || "Tester Pelanggan";
    const prod = this.products[productKey];
    const prodName = prod?.name || productKey;

    this.cycle.keluarSampel = (Number(this.cycle.keluarSampel) || 0) + quantity;
    this.cycle.sisaAkhirBuku = (Number(this.cycle.stokAwal) || 0) + (Number(this.cycle.masukProduksi) || 0) - (Number(this.cycle.keluarPenjualanRandu) || 0) - this.cycle.keluarSampel;
    this.cycle.sisaFisikFreezer = Math.max(0, (Number(this.cycle.sisaFisikFreezer) || 0) - quantity);
    this.cycle.totalFisikHitung = (Number(this.cycle.sisaFisikKedai) || 0) + this.cycle.sisaFisikFreezer;
    this.cycle.selisih = this.cycle.totalFisikHitung - this.cycle.sisaAkhirBuku;
    this.cycle.statusNeraca = this.cycle.selisih === 0 ? "SEIMBANG_COCOK" : "ADA_SELISIH";

    if (Array.isArray(this.cycle.productsBreakdown) && productKey) {
      const pRow = this.cycle.productsBreakdown.find((p) => p.key === productKey);
      if (pRow) {
        pRow.keluarSampel = (Number(pRow.keluarSampel) || 0) + quantity;
        pRow.sisaAkhir = (Number(pRow.stokAwal) || 0) + (Number(pRow.masuk) || 0) - (Number(pRow.keluarJual) || 0) - pRow.keluarSampel;
      }
    }

    if (this.locations?.freezer_produk_jadi?.items && productKey) {
      const fItem = findFinishedLocItem(this.locations.freezer_produk_jadi.items, productKey, prodName);
      if (fItem) fItem.qty = Math.max(0, (Number(fItem.qty) || 0) - quantity);
    }

    const { updatedBatches } = this.deductFifoBatchStock(productKey, prodName, quantity, "freezer_out");

    const logEntry = {
      id: "LOG-SMP-" + Date.now().toString().slice(-6) + randomHex(1).toUpperCase(),
      date: getWibShortDate(),
      time: getWibTimeStr(),
      type: "SAMPLE",
      typeLabel: "🍽️ Sampel / Tester",
      materialName: prodName,
      qty: quantity,
      unit: "Pcs",
      location: "Freezer Cadangan",
      partner: samplePurpose,
      notes: "Pengeluaran sampel",
      operator: sanitizeText(operatorUser?.name, 60) || "Owner"
    };
    this.materialLogs.unshift(logEntry);

    await this.persist(env, { state: true, locations: true, newLog: logEntry, updatedBatches });

    return {
      success: true,
      message: `Pengeluaran sampel ${quantity} Pcs (${samplePurpose}) berhasil dicatat.`,
      cycle: this.cycle,
      locations: this.locations,
      finishedBatchStock: this.getFinishedBatchStockList()
    };
  }

  // --- Outflow: Randu POS Daily Sales Import ---
  async importRanduSales(payload = null, operatorUser = null, env = null) {
    await this.load(env);
    const isLegacyArray = Array.isArray(payload);
    const rawItems = isLegacyArray ? payload : (Array.isArray(payload?.items) ? payload.items : []);
    const meta = (!isLegacyArray && payload?.meta && typeof payload.meta === "object") ? payload.meta : {};

    if (!Array.isArray(rawItems) || rawItems.length === 0) {
      throw new Error("Silakan pilih berkas CSV penjualan yang berisi minimal 1 produk.");
    }

    const items = rawItems.map((item) => {
      const rawQty = Math.max(0, Math.round(Number(item.rawQty ?? item.qty ?? item.qtySold) || 0));
      const pcsMultiplier = Math.max(1, Math.round(Number(item.pcsMultiplier) || 1));
      const pcsQty = Math.max(0, Math.round(Number(item.pcsQty ?? item.qty ?? (rawQty * pcsMultiplier)) || 0));
      const isProduction = item.isProduction !== false;
      return {
        key: sanitizeText(item.key, 60),
        name: sanitizeText(item.name, 100),
        category: sanitizeText(item.category, 60),
        rawQty,
        pcsMultiplier,
        qty: pcsQty,
        pcsQty,
        omzet: Math.max(0, Math.round(Number(item.omzet ?? item.sales) || 0)),
        isProduction,
        isMatchedRecipe: Boolean(item.isMatchedRecipe && item.key && this.products?.[item.key])
      };
    });

    const prodItems = items.filter((i) => i.isProduction);
    const nonProdItems = items.filter((i) => !i.isProduction);

    const totalProductionPcs = prodItems.reduce((sum, item) => sum + item.pcsQty, 0);
    const totalNonProdQty = nonProdItems.reduce((sum, item) => sum + item.rawQty, 0);
    const totalOmzet = Math.max(
      items.reduce((sum, item) => sum + item.omzet, 0),
      Math.round(Number(meta.totalRevenue) || 0)
    );
    const operatorName = sanitizeText(operatorUser?.name, 60) || "Owner";
    const cleanFilename = sanitizeText(meta.filename, 100) || "Randu_POS.csv";
    const totalTx = Math.max(0, Math.round(Number(meta.totalTransactions) || 0));

    // Aggregate by matched recipe SKU, deduct Kedai & FIFO, update daily ledger
    const matchedTotalsByKey = new Map();
    let matchedProductionPcs = 0;
    let unmatchedProductionPcs = 0;

    prodItems.forEach((item) => {
      let resolvedKey = "";
      if (item.key && this.products?.[item.key]) {
        resolvedKey = item.key;
      } else {
        const lower = item.name.toLowerCase();
        for (const prod of Object.values(this.products || {})) {
          const pName = String(prod.name || "").toLowerCase();
          if (lower === pName) {
            resolvedKey = prod.key;
            break;
          }
          const tokens = pName
            .replace(/[()]/g, " ")
            .split(/\s+/)
            .filter((t) => t.length >= 4 && !["pempek", "super", "bulat", "satuan", "jumbo", "snack"].includes(t));
          if (tokens.some((t) => lower.includes(t))) {
            resolvedKey = prod.key;
            break;
          }
        }
      }

      if (resolvedKey) {
        matchedTotalsByKey.set(resolvedKey, (matchedTotalsByKey.get(resolvedKey) || 0) + item.pcsQty);
        matchedProductionPcs += item.pcsQty;
      } else {
        unmatchedProductionPcs += item.pcsQty;
      }
    });

    this.cycle.keluarPenjualanRandu = totalProductionPcs;
    this.cycle.sisaAkhirBuku = (Number(this.cycle.stokAwal) || 0) + (Number(this.cycle.masukProduksi) || 0) - this.cycle.keluarPenjualanRandu - (Number(this.cycle.keluarSampel) || 0);
    this.cycle.selisih = (Number(this.cycle.totalFisikHitung) || 0) - this.cycle.sisaAkhirBuku;
    this.cycle.statusNeraca = this.cycle.selisih === 0 ? "SEIMBANG_COCOK" : "ADA_SELISIH";

    const updatedBatchesMap = new Map();
    if (Array.isArray(this.cycle.productsBreakdown)) {
      this.cycle.productsBreakdown.forEach((pRow) => {
        const soldQty = matchedTotalsByKey.get(pRow.key) || 0;
        pRow.keluarJual = soldQty;
        if (soldQty > 0) {
          if (this.locations?.kedai_outlet?.items) {
            const kItem = findFinishedLocItem(this.locations.kedai_outlet.items, pRow.key, pRow.name);
            if (kItem) kItem.qty = Math.max(0, (Number(kItem.qty) || 0) - soldQty);
          }
          if (this.products?.[pRow.key]) {
            this.products[pRow.key].currentStock = Math.max(0, (Number(this.products[pRow.key].currentStock) || 0) - soldQty);
          }
          const { updatedBatches } = this.deductFifoBatchStock(pRow.key, pRow.name, soldQty, "kedai_out");
          updatedBatches.forEach((b) => updatedBatchesMap.set(b.id, b));
        }
        pRow.sisaAkhir = (Number(pRow.stokAwal) || 0) + (Number(pRow.masuk) || 0) - (Number(pRow.keluarJual) || 0) - (Number(pRow.keluarSampel) || 0);
      });
    }

    const dailyNotes = [
      `Omzet Rp ${totalOmzet.toLocaleString("id-ID")}`,
      `${matchedTotalsByKey.size} SKU cocok (${matchedProductionPcs} Pcs)`
    ];
    if (unmatchedProductionPcs > 0) dailyNotes.push(`${unmatchedProductionPcs} Pcs belum di Master Resep`);
    if (totalNonProdQty > 0) dailyNotes.push(`${totalNonProdQty} non-produksi diabaikan dari stok`);

    const logEntry = {
      id: "LOG-POS-" + Date.now().toString().slice(-6) + randomHex(2).toUpperCase(),
      date: getWibShortDate(),
      time: getWibTimeStr(),
      type: "OUTFLOW",
      typeLabel: "🧾 Penjualan POS Randu",
      materialName: `Sync Harian POS (${cleanFilename})`,
      qty: totalProductionPcs,
      unit: "Pcs",
      location: "Stok Transit Kedai / Outlet",
      partner: totalTx > 0 ? `Randu POS • ${totalTx} transaksi` : "Randu POS",
      notes: dailyNotes.join(" • "),
      operator: operatorName
    };
    this.materialLogs.unshift(logEntry);

    await this.persist(env, {
      state: true,
      products: true,
      locations: true,
      updatedBatches: Array.from(updatedBatchesMap.values()),
      newLog: logEntry
    });

    return {
      success: true,
      message: `Penjualan harian (${totalProductionPcs.toLocaleString("id-ID")} Pcs / Rp ${totalOmzet.toLocaleString("id-ID")}) berhasil disinkronkan.`,
      items,
      totalQty: totalProductionPcs,
      matchedProductionPcs,
      unmatchedProductionPcs,
      totalNonProdQty,
      totalOmzet,
      log: logEntry,
      newCycle: this.cycle,
      locations: this.locations,
      finishedBatchStock: this.getFinishedBatchStockList()
    };
  }

  // --- Anomaly Actions Persistence ---
  getAnomalyActions() {
    return this.anomalyActions || {};
  }

  async saveAnomalyAction(payload, actingUser = null, env = null) {
    await this.load(env);
    const key = sanitizeText(payload.key, 120);
    const note = sanitizeText(payload.note, 200);
    if (!key || !note) throw new Error("Data tindakan anomali belum lengkap.");

    const record = {
      key,
      note,
      level: sanitizeText(payload.level, 20) || "kuning",
      area: sanitizeText(payload.area, 40) || "Produksi",
      title: sanitizeText(payload.title, 120) || key,
      detail: sanitizeText(payload.detail, 200) || "",
      handledBy: sanitizeText(actingUser?.name, 60) || "Owner",
      at: new Date().toISOString()
    };

    if (env && env.DB) {
      await env.DB.prepare("INSERT OR REPLACE INTO anomaly_actions (anomaly_key, note, level, area, title, detail, handled_by, handled_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
        .bind(record.key, record.note, record.level, record.area, record.title, record.detail, record.handledBy, record.at).run();
    } else {
      this.anomalyActions[key] = record;
      this.saveLocalDisk();
    }
    return record;
  }

  async deleteAnomalyAction(key, env = null) {
    await this.load(env);
    const cleanKey = sanitizeText(key, 120);
    if (env && env.DB) {
      await env.DB.prepare("DELETE FROM anomaly_actions WHERE anomaly_key = ?").bind(cleanKey).run();
    } else if (this.anomalyActions[cleanKey]) {
      delete this.anomalyActions[cleanKey];
      this.saveLocalDisk();
    }
    return true;
  }

  // --- Periodic Filter Helpers (100% Dynamic WIB Dates) ---
  getBatchDateKey(b) {
    if (b.dateKey && /^\d{8}$/.test(b.dateKey)) return b.dateKey;
    const m = String(b.id || b.batchId || "").match(/(\d{8})/);
    return m ? m[1] : null;
  }

  normalizeDateKey(input) {
    if (!input) return null;
    const digits = String(input).trim().replace(/[^0-9]/g, "");
    return /^\d{8}$/.test(digits) ? digits : null;
  }

  getBatchesByPeriod(period = "today", startDate = null, endDate = null) {
    const normStart = this.normalizeDateKey(startDate);
    const normEnd = this.normalizeDateKey(endDate);
    if (normStart || normEnd) {
      let fromKey = normStart || normEnd;
      let toKey = normEnd || normStart;
      if (fromKey > toKey) [fromKey, toKey] = [toKey, fromKey];
      return this.batches.filter((b) => {
        const k = this.getBatchDateKey(b);
        return Boolean(k && k >= fromKey && k <= toKey);
      });
    }

    const todayKey = getWibDateKey();
    const thisMonthPrefix = getWibMonthInfo(0).prefix;
    const lastMonthPrefix = getWibMonthInfo(-1).prefix;
    const start7 = getWibDateKey(new Date(Date.now() - 6 * 24 * 60 * 60 * 1000));

    return this.batches.filter((b) => {
      const k = this.getBatchDateKey(b);
      if (!k) return false;
      if (period === "7d") return k >= start7 && k <= todayKey;
      if (period === "this_month") return k.startsWith(thisMonthPrefix);
      if (period === "last_month") return k.startsWith(lastMonthPrefix);
      return k === todayKey;
    });
  }

  getYieldTrendByPeriod(period = "today", startDate = null, endDate = null) {
    const list = this.getBatchesByPeriod(period, startDate, endDate);
    const normStart = this.normalizeDateKey(startDate);
    const normEnd = this.normalizeDateKey(endDate);
    const isSingleDay = (normStart && normEnd && normStart === normEnd) || (!normStart && !normEnd && period === "today");
    if (isSingleDay) {
      return list
        .slice()
        .sort((a, b) => String(a.id).localeCompare(String(b.id)))
        .map((b) => ({
          date: `B-${String(b.id).split("-").pop()}`,
          yield: Number(b.yield) || 0,
          status: b.status || "HIJAU"
        }));
    }

    const byDay = {};
    list.forEach((b) => {
      const k = this.getBatchDateKey(b);
      if (!k) return;
      (byDay[k] = byDay[k] || []).push(b);
    });

    const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
    return Object.keys(byDay)
      .sort()
      .map((k) => {
        const m = Number(k.slice(4, 6)) - 1;
        const d = Number(k.slice(6, 8));
        const rows = byDay[k];
        const sumTarget = rows.reduce((s, r) => s + (Number(r.target) || 0), 0);
        const sumActual = rows.reduce((s, r) => s + (Number(r.actual) || 0), 0);
        const avg = sumTarget > 0 ? Math.round((sumActual / sumTarget) * 1000) / 10 : 0;
        const st = avg < 80 ? "MERAH" : avg < 90 ? "KUNING" : "HIJAU";
        return { date: `${d} ${MONTHS_SHORT[m] || ""}`, yield: avg, status: st };
      });
  }

  // --- Reports & CSV Export (Formula Injection Safe) ---
  getAuditCSV(period = "today", startDate = null, endDate = null) {
    const list = this.getBatchesByPeriod(period, startDate, endDate);
    const normStart = this.normalizeDateKey(startDate);
    const normEnd = this.normalizeDateKey(endDate);
    let title = "Hari_Ini";
    if (normStart || normEnd) {
      let fromKey = normStart || normEnd;
      let toKey = normEnd || normStart;
      if (fromKey > toKey) [fromKey, toKey] = [toKey, fromKey];
      title = fromKey === toKey ? fromKey : `${fromKey}_sd_${toKey}`;
    } else if (period === "last_month") title = getWibMonthInfo(-1).label.replace(/\s+/g, "_");
    else if (period === "this_month") title = getWibMonthInfo(0).label.replace(/\s+/g, "_");
    else if (period === "7d") title = "7_Hari_Terakhir";

    let csv = "\uFEFFBatch ID,Timestamp,PIC Produksi,SKU Produk,Konsumsi Bahan (BOM),Target Output (Pcs),Finished Goods (Pcs),Reject / Waste (Pcs),Yield Rate (%),Root Cause / Deviasi,Status SLA\r\n";
    list.forEach((b) => {
      csv += [
        escapeCsvCell(b.id),
        escapeCsvCell(b.time || ""),
        escapeCsvCell(b.operator || "Karyawan"),
        escapeCsvCell(b.product || ""),
        escapeCsvCell(b.usedBahan || ""),
        Number(b.target) || 0,
        Number(b.actual) || 0,
        Number(b.rejectQty) || 0,
        `${Number(b.yield) || 0}%`,
        escapeCsvCell(b.reason || ""),
        escapeCsvCell(b.status || "HIJAU")
      ].join(",") + "\r\n";
    });
    return {
      csv,
      filename: `Executive_Production_Report_Jeol_${title}.csv`
    };
  }
}

export const store = new JeolStore();
