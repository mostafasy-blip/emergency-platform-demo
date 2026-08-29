'use strict';

/**
 * In-memory state for the DISPOSABLE fast demo backend.
 *
 * There is no database on purpose: this project is meant to be spun up,
 * demoed, and thrown away. Restarting the process wipes everything.
 *
 * DEMO-ONLY: there is no authentication anywhere in this module or in the
 * routes that use it. Any device/token issued here should never be treated
 * as a real credential. Do not reuse this store design in production code.
 */

const crypto = require('node:crypto');

function createStore() {
  return {
    // Single "active alert" slot. null when no alert is active.
    alert: null,
    // deviceId -> { deviceId, token, registeredAt, response, respondedAt }
    devices: new Map(),
  };
}

function resetStore(store) {
  store.alert = null;
  store.devices.clear();
}

function setAlert(store, { title, hazardType, severity, instructions }) {
  const alert = {
    id: crypto.randomUUID(),
    title,
    hazardType,
    severity,
    instructions,
    createdAt: new Date().toISOString(),
  };
  store.alert = alert;
  return alert;
}

function getAlert(store) {
  return store.alert;
}

function registerDevice(store) {
  const deviceId = crypto.randomUUID();
  // Demo-only random token. Never logged, never checked against anything
  // sensitive - it just lets the demo pretend devices are distinguishable.
  const token = crypto.randomBytes(16).toString('hex');
  const device = {
    deviceId,
    token,
    registeredAt: new Date().toISOString(),
    response: null, // null = UNKNOWN. Silence is NEVER treated as SAFE.
    respondedAt: null,
  };
  store.devices.set(deviceId, device);
  return device;
}

const VALID_RESPONSES = new Set(['SAFE', 'NEED_HELP']);

function recordResponse(store, deviceId, response) {
  if (!VALID_RESPONSES.has(response)) {
    return { ok: false, reason: 'invalid_response' };
  }
  const device = store.devices.get(deviceId);
  if (!device) {
    return { ok: false, reason: 'unknown_device' };
  }
  // Overwriting the field (never appending/counting) is what guarantees a
  // device can flip SAFE <-> NEED_HELP without inflating summary counts.
  device.response = response;
  device.respondedAt = new Date().toISOString();
  return { ok: true, device };
}

function getSummary(store) {
  let safe = 0;
  let needHelp = 0;
  let unknown = 0;

  for (const device of store.devices.values()) {
    if (device.response === 'SAFE') {
      safe += 1;
    } else if (device.response === 'NEED_HELP') {
      needHelp += 1;
    } else {
      // No response recorded yet -> UNKNOWN. Never inferred as SAFE.
      unknown += 1;
    }
  }

  const total = store.devices.size;

  return { total, safe, needHelp, unknown };
}

/**
 * Demo-safe per-device list for the operator dashboard. Deliberately never
 * includes `token` - the dashboard is read over the LAN/USB and must not be
 * able to leak the (already-meaningless-for-security) device tokens.
 */
function listDevices(store) {
  const devices = [];
  for (const device of store.devices.values()) {
    devices.push({
      id: device.deviceId,
      status: device.response ?? 'UNKNOWN',
      updatedAt: device.respondedAt ?? device.registeredAt,
    });
  }
  return devices;
}

module.exports = {
  createStore,
  resetStore,
  setAlert,
  getAlert,
  registerDevice,
  recordResponse,
  getSummary,
  listDevices,
  VALID_RESPONSES,
};
