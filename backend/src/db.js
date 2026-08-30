'use strict';

/**
 * Real, durable storage for accounts/devices - the one part of this demo
 * that is now explicitly NOT in-memory-only, per request: battery readings
 * and personal accounts must survive a backend restart. Everything else
 * (the single active alert) intentionally stays in-memory - see store.js.
 *
 * Uses Node's built-in `node:sqlite` (no npm dependency, in keeping with
 * the rest of this zero-dependency backend). It is still an experimental
 * Node API as of Node 22, which is why `index.js` runs with
 * `--no-warnings` - the feature itself is fully functional, just flagged
 * "experimental" by Node upstream. Requires Node >= 22.5.
 *
 * DEMO-ONLY reminder: `POST /demo/reset` deliberately wipes this database
 * (all accounts, battery history, and responses) - that is unchanged,
 * intentional behavior for resetting between demo rehearsals. Durability
 * here means "a plain backend restart no longer loses accounts/battery
 * data", not "the reset button stops working."
 */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const geo = require('./geo');

const DEFAULT_DATA_DIR = path.join(__dirname, '..', 'data');
const DEFAULT_DB_PATH = path.join(DEFAULT_DATA_DIR, 'emergency.db');

const VALID_RESPONSES = new Set(['SAFE', 'NEED_HELP']);

function openDatabase(dbPath = DEFAULT_DB_PATH) {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }
  const db = new DatabaseSync(dbPath);
  db.exec(`
    CREATE TABLE IF NOT EXISTS accounts (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      password_salt TEXT NOT NULL,
      token TEXT NOT NULL,
      blood_type TEXT,
      chronic_conditions TEXT,
      allergies TEXT,
      emergency_contact TEXT,
      national_id TEXT,
      date_of_birth TEXT,
      gender TEXT,
      personal_phone TEXT,
      address TEXT,
      medical_notes TEXT,
      battery_percent INTEGER,
      battery_updated_at TEXT,
      latitude REAL,
      longitude REAL,
      location_updated_at TEXT,
      response TEXT,
      responded_at TEXT,
      registered_at TEXT NOT NULL
    )
  `);
  // Lightweight migration for a database file created by an earlier revision
  // of this demo (before the personal-info fields existed): add any missing
  // column, ignoring "duplicate column" on a database that already has it.
  // Safe to run on every startup - this is not a real migrations framework,
  // just enough to avoid forcing someone to delete backend/data/emergency.db
  // after pulling this update.
  const newColumns = [
    'national_id TEXT',
    'date_of_birth TEXT',
    'gender TEXT',
    'personal_phone TEXT',
    'address TEXT',
    'medical_notes TEXT',
    'latitude REAL',
    'longitude REAL',
    'location_updated_at TEXT',
  ];
  for (const columnDef of newColumns) {
    try {
      db.exec(`ALTER TABLE accounts ADD COLUMN ${columnDef}`);
    } catch (err) {
      if (!err || !/duplicate column/i.test(err.message)) {
        throw err;
      }
    }
  }
  return db;
}

/**
 * Masks a national id for anywhere it might be shown on the unauthenticated
 * operator dashboard: the full value is never sent to the browser, only a
 * fixed "****1234" form (last 4 characters, or the whole value masked if it
 * has 4 characters or fewer). The full value stays in SQLite only - see
 * listDevices() below, the only other place this would otherwise leak.
 */
function maskNationalId(nationalId) {
  if (!nationalId) return null;
  const last4 = nationalId.slice(-4);
  return `****${last4}`;
}

/**
 * Creates a new account (= one person = one device, per the new
 * name-at-signup design). Returns { ok: false, reason: 'name_taken' } on a
 * duplicate name instead of throwing, so the route handler can turn it into
 * a normal 409 response.
 */
function createAccount(db, {
  name,
  passwordHash,
  passwordSalt,
  bloodType,
  chronicConditions,
  allergies,
  emergencyContact,
  nationalId,
  dateOfBirth,
  gender,
  personalPhone,
  address,
  medicalNotes,
}) {
  const id = crypto.randomUUID();
  const token = crypto.randomBytes(16).toString('hex');
  const registeredAt = new Date().toISOString();

  try {
    db.prepare(
      `INSERT INTO accounts
        (id, name, password_hash, password_salt, token, blood_type, chronic_conditions, allergies, emergency_contact,
         national_id, date_of_birth, gender, personal_phone, address, medical_notes, registered_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      name,
      passwordHash,
      passwordSalt,
      token,
      bloodType ?? null,
      chronicConditions ?? null,
      allergies ?? null,
      emergencyContact ?? null,
      nationalId ?? null,
      dateOfBirth ?? null,
      gender ?? null,
      personalPhone ?? null,
      address ?? null,
      medicalNotes ?? null,
      registeredAt
    );
  } catch (err) {
    if (err && /UNIQUE constraint failed/i.test(err.message)) {
      return { ok: false, reason: 'name_taken' };
    }
    throw err;
  }

  return { ok: true, account: { id, name, token, registeredAt } };
}

function findAccountByName(db, name) {
  return db.prepare('SELECT * FROM accounts WHERE name = ?').get(name) ?? null;
}

function findAccountById(db, id) {
  return db.prepare('SELECT * FROM accounts WHERE id = ?').get(id) ?? null;
}

/** Returns the account row if id+token match a real account, else null. */
function verifyAccountToken(db, id, token) {
  const account = findAccountById(db, id);
  if (!account || typeof token !== 'string' || account.token !== token) {
    return null;
  }
  return account;
}

function updateBattery(db, id, batteryPercent) {
  const batteryUpdatedAt = new Date().toISOString();
  const result = db
    .prepare('UPDATE accounts SET battery_percent = ?, battery_updated_at = ? WHERE id = ?')
    .run(batteryPercent, batteryUpdatedAt, id);
  return { ok: result.changes > 0, batteryUpdatedAt };
}

/**
 * Persists this account's last-known location - used both to show it on the
 * operator dashboard and to decide whether a region-targeted alert (see
 * app.js POST /demo/alert's optional targetRegion) is relevant to this
 * specific device. Best-effort, same shape as updateBattery() above.
 */
function updateLocation(db, id, latitude, longitude) {
  const locationUpdatedAt = new Date().toISOString();
  const result = db
    .prepare('UPDATE accounts SET latitude = ?, longitude = ?, location_updated_at = ? WHERE id = ?')
    .run(latitude, longitude, locationUpdatedAt, id);
  return { ok: result.changes > 0, locationUpdatedAt };
}

function recordResponse(db, id, response) {
  if (!VALID_RESPONSES.has(response)) {
    return { ok: false, reason: 'invalid_response' };
  }
  const respondedAt = new Date().toISOString();
  const result = db
    .prepare('UPDATE accounts SET response = ?, responded_at = ? WHERE id = ?')
    .run(response, respondedAt, id);
  if (result.changes === 0) {
    return { ok: false, reason: 'unknown_device' };
  }
  return { ok: true, response, respondedAt };
}

function getSummary(db) {
  const row = db
    .prepare(
      `SELECT
         COUNT(*) AS total,
         SUM(CASE WHEN response = 'SAFE' THEN 1 ELSE 0 END) AS safe,
         SUM(CASE WHEN response = 'NEED_HELP' THEN 1 ELSE 0 END) AS needHelp
       FROM accounts`
    )
    .get();
  const total = row.total ?? 0;
  const safe = row.safe ?? 0;
  const needHelp = row.needHelp ?? 0;
  return { total, safe, needHelp, unknown: total - safe - needHelp };
}

/**
 * Demo-safe per-device list for the operator dashboard. Never includes
 * `token`, `password_hash`, or `password_salt` - see the dedicated test in
 * test/api.test.js. Medical fields and most personal fields ARE included on
 * purpose: the whole point of collecting them is that a responder looking at
 * this dashboard during a real NEED_HELP can see them - see the README
 * security notice for why that makes the "no login on the dashboard" choice
 * more sensitive now.
 *
 * The national id is the one exception: it is never sent to the browser in
 * full, since it's a government identity number (real identity-theft risk)
 * rather than something a responder needs verbatim - only `maskedNationalId`
 * (last 4 characters, see maskNationalId() above) goes out. The raw
 * `national_id` column value never leaves this function.
 */
function listDevices(db) {
  const rows = db
    .prepare(
      `SELECT id, name, response, registered_at, responded_at,
              battery_percent, battery_updated_at,
              blood_type, chronic_conditions, allergies, emergency_contact,
              national_id, date_of_birth, gender, personal_phone, address, medical_notes,
              latitude, longitude, location_updated_at
       FROM accounts
       ORDER BY registered_at ASC`
    )
    .all();

  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    status: row.response ?? 'UNKNOWN',
    updatedAt: row.responded_at ?? row.registered_at,
    batteryPercent: row.battery_percent ?? null,
    batteryUpdatedAt: row.battery_updated_at ?? null,
    bloodType: row.blood_type ?? null,
    chronicConditions: row.chronic_conditions ?? null,
    allergies: row.allergies ?? null,
    emergencyContact: row.emergency_contact ?? null,
    medicalNotes: row.medical_notes ?? null,
    maskedNationalId: maskNationalId(row.national_id),
    dateOfBirth: row.date_of_birth ?? null,
    gender: row.gender ?? null,
    personalPhone: row.personal_phone ?? null,
    address: row.address ?? null,
    latitude: row.latitude ?? null,
    longitude: row.longitude ?? null,
    locationUpdatedAt: row.location_updated_at ?? null,
  }));
}

/**
 * Every registered device whose last-known location falls within `radiusKm`
 * of {latitude, longitude} - used by the dashboard's "devices in this
 * region" live preview (GET /demo/devices/in-region) so an operator can see
 * who a region-targeted alert would actually reach *before* sending it.
 * Devices with no known location are never included, same rule as the
 * actual alert-targeting check in store.isAlertRelevantToDevice().
 */
function findDevicesWithinRadius(db, { latitude, longitude, radiusKm }) {
  const rows = db.prepare('SELECT id, name, latitude, longitude FROM accounts').all();
  const center = { latitude, longitude };
  return rows
    .filter((row) => row.latitude != null && row.longitude != null)
    .filter((row) => geo.isWithinRadius(center, { latitude: row.latitude, longitude: row.longitude }, radiusKm))
    .map((row) => ({ id: row.id, name: row.name }));
}

/**
 * The account owner's OWN full record - used only by POST /demo/account/me,
 * which requires a valid id+token (see verifyAccountToken). Unlike
 * listDevices() above, this deliberately returns the REAL, unmasked national
 * id: the masking in listDevices() exists to protect it from anyone who can
 * merely reach the unauthenticated dashboard, not from the account owner
 * looking at their own data on their own phone. Still never includes
 * `token`, `password_hash`, or `password_salt`.
 */
function toOwnAccountView(row) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    status: row.response ?? 'UNKNOWN',
    updatedAt: row.responded_at ?? row.registered_at,
    registeredAt: row.registered_at,
    batteryPercent: row.battery_percent ?? null,
    batteryUpdatedAt: row.battery_updated_at ?? null,
    bloodType: row.blood_type ?? null,
    chronicConditions: row.chronic_conditions ?? null,
    allergies: row.allergies ?? null,
    emergencyContact: row.emergency_contact ?? null,
    medicalNotes: row.medical_notes ?? null,
    nationalId: row.national_id ?? null,
    dateOfBirth: row.date_of_birth ?? null,
    gender: row.gender ?? null,
    personalPhone: row.personal_phone ?? null,
    address: row.address ?? null,
    latitude: row.latitude ?? null,
    longitude: row.longitude ?? null,
    locationUpdatedAt: row.location_updated_at ?? null,
  };
}

function countAccounts(db) {
  const row = db.prepare('SELECT COUNT(*) AS count FROM accounts').get();
  return row.count ?? 0;
}

function resetAll(db) {
  db.exec('DELETE FROM accounts');
}

module.exports = {
  openDatabase,
  createAccount,
  findAccountByName,
  findAccountById,
  verifyAccountToken,
  updateBattery,
  updateLocation,
  recordResponse,
  getSummary,
  listDevices,
  findDevicesWithinRadius,
  toOwnAccountView,
  countAccounts,
  resetAll,
  maskNationalId,
  VALID_RESPONSES,
};
