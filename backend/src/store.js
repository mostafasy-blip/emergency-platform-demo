'use strict';

/**
 * Application state for the fast demo backend.
 *
 * Split deliberately in two:
 * - The single "active alert" slot stays IN-MEMORY ONLY, unchanged from
 *   every previous revision of this demo - restarting the backend clears
 *   whatever alert was active, and that's fine for a live demo.
 * - Accounts/devices (name, password, medical info, battery, response) are
 *   now REAL, DURABLE storage in a local SQLite database - see db.js. This
 *   is the one deliberate exception to "everything is disposable": battery
 *   readings and personal accounts must survive a plain backend restart.
 *
 * `POST /demo/reset` still wipes both (alert AND the accounts table) - see
 * db.resetAll() - that is unchanged, intentional behavior for starting a
 * fresh demo rehearsal, not a contradiction of the durability above.
 *
 * DEMO-ONLY: the accounts table now holds a real (scrypt-hashed) password
 * and personal medical information a citizen chooses to provide. See the
 * README security notice - this backend and its dashboard still have no
 * login of their own and no rate limiting, so that data is only as safe as
 * the network this backend runs on.
 */

const crypto = require('node:crypto');
const db = require('./db');
const auth = require('./auth');
const geo = require('./geo');

function createStore(dbPath) {
  return {
    alert: null,
    db: db.openDatabase(dbPath),
  };
}

function resetStore(store) {
  store.alert = null;
  db.resetAll(store.db);
}

/**
 * `targetRegion` is optional: {latitude, longitude, radiusKm}. When present,
 * the alert is only "active" (see GET /demo/alert) for a device whose
 * last-known location is within that circle - see isAlertRelevantToDevice()
 * below. Omitting it keeps the exact previous behavior: a global alert
 * active for every device, regardless of location.
 */
function setAlert(store, { title, hazardType, severity, instructions, targetRegion = null }) {
  const alert = {
    id: crypto.randomUUID(),
    title,
    hazardType,
    severity,
    instructions,
    targetRegion,
    createdAt: new Date().toISOString(),
  };
  store.alert = alert;
  return alert;
}

function getAlert(store) {
  return store.alert;
}

/**
 * True if `alert` should be shown as active to `deviceId` specifically.
 * A global alert (no targetRegion) is relevant to every device, unchanged
 * from every earlier revision of this demo. A region-targeted alert is only
 * relevant to a device with a known, in-range last-reported location - a
 * device that never reported one (denied the permission, or hasn't gotten a
 * GPS fix yet) never receives a targeted alert, per explicit design
 * decision - it still receives any future GLOBAL alert normally.
 */
function isAlertRelevantToDevice(store, alert, deviceId) {
  if (!alert.targetRegion) return true;
  if (!deviceId) return false;
  const account = db.findAccountById(store.db, deviceId);
  if (!account || account.latitude == null || account.longitude == null) return false;
  return geo.isWithinRadius(
    alert.targetRegion,
    { latitude: account.latitude, longitude: account.longitude },
    alert.targetRegion.radiusKm
  );
}

/**
 * Creates a new account (name + password + optional medical fields). The
 * account's `name` doubles as the device's display name everywhere in the
 * system (dashboard table, etc.) - there is no more anonymous device
 * registration.
 */
function registerAccount(store, {
  name,
  password,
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
  const { hash, salt } = auth.hashPassword(password);
  return db.createAccount(store.db, {
    name,
    passwordHash: hash,
    passwordSalt: salt,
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
  });
}

/** Verifies name+password and returns the account's public fields, or null. */
function login(store, { name, password }) {
  const account = db.findAccountByName(store.db, name);
  if (!account) {
    return null;
  }
  const valid = auth.verifyPassword(password, account.password_hash, account.password_salt);
  if (!valid) {
    return null;
  }
  return { id: account.id, name: account.name, token: account.token, registeredAt: account.registered_at };
}

function verifyAccountToken(store, id, token) {
  return db.verifyAccountToken(store.db, id, token);
}

/**
 * Returns the caller's OWN full account info (unmasked national id included)
 * once id+token have already been verified by the caller - see
 * POST /demo/account/me in app.js. Never call this without verifying the
 * token first; unlike listDevices() this is not demo-dashboard-safe data.
 */
function getOwnAccount(store, id, token) {
  const account = db.verifyAccountToken(store.db, id, token);
  return account ? db.toOwnAccountView(account) : null;
}

function updateBattery(store, id, batteryPercent) {
  return db.updateBattery(store.db, id, batteryPercent);
}

function updateLocation(store, id, latitude, longitude) {
  return db.updateLocation(store.db, id, latitude, longitude);
}

function findDevicesInRegion(store, region) {
  return db.findDevicesWithinRadius(store.db, region);
}

function recordResponse(store, deviceId, response) {
  return db.recordResponse(store.db, deviceId, response);
}

function getSummary(store) {
  return db.getSummary(store.db);
}

function listDevices(store) {
  return db.listDevices(store.db);
}

function countDevices(store) {
  return db.countAccounts(store.db);
}

module.exports = {
  createStore,
  resetStore,
  setAlert,
  getAlert,
  isAlertRelevantToDevice,
  registerAccount,
  login,
  verifyAccountToken,
  getOwnAccount,
  updateBattery,
  updateLocation,
  findDevicesInRegion,
  recordResponse,
  getSummary,
  listDevices,
  countDevices,
  VALID_RESPONSES: db.VALID_RESPONSES,
};
