'use strict';

/**
 * Zero-dependency HTTP server for the DISPOSABLE emergency-platform-fast-demo
 * backend. Built directly on Node's built-in `http` module - no Express, no
 * npm install required beyond Node itself. This keeps the demo reliable even
 * on a machine with a flaky or restricted network right before a
 * presentation.
 *
 * SECURITY NOTE (read this before pointing this at anything but a demo LAN):
 * - The operator dashboard still has NO login, NO authorization, and NO
 *   rate limiting - by explicit choice, so it stays a zero-friction internal
 *   tool. It can now show real names, real medical info, and real personal
 *   info (date of birth, gender, personal phone, address - see below), so
 *   that choice matters more than it used to. The one exception is the
 *   national id: GET /demo/devices only ever returns a masked
 *   `maskedNationalId` (last 4 characters) - the full value is stored in
 *   SQLite but never sent to the browser at all - see db.js maskNationalId().
 * - The Android app now DOES have real accounts: a name + scrypt-hashed
 *   password (see auth.js), persisted in a local SQLite database (see
 *   db.js). Each account's device token is a real per-account credential
 *   now (checked on `POST /demo/response`, `POST /demo/battery`,
 *   `POST /demo/location`, and `POST /demo/account/me`) - not just demo
 *   flavor - but there is still no session expiry, no password reset flow,
 *   and no rate limiting on login attempts. `POST /demo/account/me` returns
 *   the caller's own full profile (including the UNMASKED national id) so
 *   the phone app can show a "my info" screen after login - that is
 *   intentionally different from the masked GET /demo/devices dashboard
 *   view, since only the account owner who already proved their token can
 *   reach it.
 * - Each device's last-known location (if it reported one - see
 *   POST /demo/location) is visible on the unauthenticated operator
 *   dashboard, same as the other fields above: it exists so a region-
 *   targeted alert (POST /demo/alert's optional `targetRegion`) can be
 *   composed and previewed (GET /demo/devices/in-region), and so a
 *   responder can see roughly where someone is. Only an approximate
 *   coordinate is stored, not a continuous location trail - this backend
 *   never requests background/continuous tracking.
 * - Nothing here should be exposed beyond a local demo network.
 * - No secrets, tokens, or passwords are ever written to logs.
 * This is still a disposable demo, not the production platform - see the
 * README for the full list of what a real deployment would still need.
 */

const http = require('node:http');
const fs = require('node:fs');
const nodePath = require('node:path');
const store = require('./store');
const geo = require('./geo');
const { DASHBOARD_HTML } = require('./dashboardPage');

const MAX_BODY_BYTES = 1024 * 1024; // 1MB is more than enough for demo payloads.

// ---- Static branding assets for the operator dashboard --------------------
// Two small local image files (a government emblem mark and a decorative
// government-building photo crop), read once into memory and served
// directly - no static-file middleware/dependency, no external CDN, and
// never a reference to a temporary filesystem path outside this project.
const ASSETS_DIR = nodePath.join(__dirname, '..', 'assets');
const STATIC_ASSETS = {
  '/demo/assets/eagle.png': { file: 'brand_eagle.png', contentType: 'image/png' },
  '/demo/assets/hero-bottom.jpg': { file: 'hero_bottom.jpg', contentType: 'image/jpeg' },
};
const assetCache = new Map();

function loadAsset(routePath) {
  if (assetCache.has(routePath)) {
    return assetCache.get(routePath);
  }
  const spec = STATIC_ASSETS[routePath];
  if (!spec) return null;
  try {
    const buffer = fs.readFileSync(nodePath.join(ASSETS_DIR, spec.file));
    const loaded = { buffer, contentType: spec.contentType };
    assetCache.set(routePath, loaded);
    return loaded;
  } catch (err) {
    // Best-effort only - a missing decorative image must never break the
    // dashboard's real functionality.
    return null;
  }
}

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let received = 0;
    const chunks = [];

    req.on('data', (chunk) => {
      received += chunk.length;
      if (received > MAX_BODY_BYTES) {
        reject(Object.assign(new Error('payload_too_large'), { code: 'PAYLOAD_TOO_LARGE' }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (chunks.length === 0) {
        resolve({});
        return;
      }
      const raw = Buffer.concat(chunks).toString('utf8');
      if (raw.trim() === '') {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch (err) {
        reject(Object.assign(new Error('invalid_json'), { code: 'INVALID_JSON' }));
      }
    });

    req.on('error', reject);
  });
}

function createApp(options = {}) {
  const state = store.createStore(options.dbPath);
  const startedAt = Date.now();

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const path = url.pathname;
    const method = req.method;

    try {
      // ---- GET / -> redirect to the operator dashboard ---------------------
      if (method === 'GET' && path === '/') {
        res.writeHead(302, { Location: '/demo/dashboard' });
        return res.end();
      }

      // ---- GET /demo/dashboard -----------------------------------------------
      if (method === 'GET' && path === '/demo/dashboard') {
        const body = DASHBOARD_HTML;
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Content-Length': Buffer.byteLength(body),
        });
        return res.end(body);
      }

      // ---- GET /demo/assets/* (small local branding images only) ------------
      if (method === 'GET' && Object.prototype.hasOwnProperty.call(STATIC_ASSETS, path)) {
        const asset = loadAsset(path);
        if (!asset) {
          return sendJson(res, 404, { error: 'not_found', message: 'Asset unavailable' });
        }
        res.writeHead(200, {
          'Content-Type': asset.contentType,
          'Content-Length': asset.buffer.length,
          'Cache-Control': 'public, max-age=3600',
        });
        return res.end(asset.buffer);
      }

      // ---- GET /health -------------------------------------------------
      if (method === 'GET' && path === '/health') {
        return sendJson(res, 200, {
          status: 'ok',
          uptimeSeconds: Math.round((Date.now() - startedAt) / 1000),
          deviceCount: store.countDevices(state),
          hasActiveAlert: state.alert !== null,
        });
      }

      // ---- POST /demo/reset ----------------------------------------------
      if (method === 'POST' && path === '/demo/reset') {
        store.resetStore(state);
        return sendJson(res, 200, { ok: true });
      }

      // ---- POST /demo/alert ------------------------------------------------
      // `targetRegion` is optional: {latitude, longitude, radiusKm}. When
      // present, this becomes a region-targeted alert - see GET /demo/alert
      // below and store.isAlertRelevantToDevice(). Omitting it (the default)
      // keeps the alert global, exactly as every earlier revision of this
      // demo behaved.
      if (method === 'POST' && path === '/demo/alert') {
        const body = await readJsonBody(req);
        const requiredKeys = ['title', 'hazardType', 'severity', 'instructions'];
        const missing = requiredKeys.filter(
          (key) => typeof body[key] !== 'string' || body[key].trim() === ''
        );

        if (missing.length > 0) {
          return sendJson(res, 400, {
            error: 'invalid_alert',
            message: `Missing/empty required field(s): ${missing.join(', ')}`,
          });
        }

        let targetRegion = null;
        if (body.targetRegion !== undefined && body.targetRegion !== null) {
          const region = {
            latitude: Number(body.targetRegion.latitude),
            longitude: Number(body.targetRegion.longitude),
            radiusKm: Number(body.targetRegion.radiusKm),
          };
          if (!geo.isValidRegion(region)) {
            return sendJson(res, 400, {
              error: 'invalid_target_region',
              message: 'targetRegion requires numeric latitude (-90..90), longitude (-180..180), and a positive radiusKm',
            });
          }
          targetRegion = region;
        }

        const alert = store.setAlert(state, {
          title: body.title,
          hazardType: body.hazardType,
          severity: body.severity,
          instructions: body.instructions,
          targetRegion,
        });
        return sendJson(res, 201, { ok: true, alert });
      }

      // ---- GET /demo/alert -------------------------------------------------
      // Two different callers use this route, deliberately treated
      // differently:
      // - No `?deviceId=` (the operator dashboard's own polling, or a plain
      //   health-check-style call): always reports the raw alert state,
      //   active:true whenever one exists, REGARDLESS of targetRegion - the
      //   operator must always be able to see/monitor an active alert, even
      //   a region-targeted one that doesn't apply to every phone. This is
      //   also exactly the previous behavior, so it stays fully backward
      //   compatible with every existing caller that never passed a deviceId.
      // - `?deviceId=<id>` (every phone's own poll - see ApiClient.kt): asks
      //   "is this alert relevant to ME specifically" - a global alert (no
      //   targetRegion) is relevant to every device; a region-targeted one
      //   is only relevant if that device's last-known location is inside
      //   the circle - see store.isAlertRelevantToDevice().
      if (method === 'GET' && path === '/demo/alert') {
        const alert = store.getAlert(state);
        if (!alert) {
          return sendJson(res, 200, { active: false });
        }
        const deviceId = url.searchParams.get('deviceId');
        if (deviceId && !store.isAlertRelevantToDevice(state, alert, deviceId)) {
          return sendJson(res, 200, { active: false });
        }
        return sendJson(res, 200, { active: true, alert });
      }

      // ---- POST /demo/account/register ---------------------------------------
      // Replaces the old anonymous device registration: creating an account
      // now requires a name (which doubles as the device's display name
      // everywhere) and a password, plus optional emergency/medical fields
      // a responder may need to see during a real NEED_HELP.
      if (method === 'POST' && path === '/demo/account/register') {
        const body = await readJsonBody(req);
        const name = typeof body.name === 'string' ? body.name.trim() : '';
        const password = typeof body.password === 'string' ? body.password : '';

        if (name === '' || name.length > 60) {
          return sendJson(res, 400, {
            error: 'invalid_name',
            message: 'name is required (1-60 characters)',
          });
        }
        if (password.length < 4) {
          return sendJson(res, 400, {
            error: 'invalid_password',
            message: 'password must be at least 4 characters',
          });
        }

        const optionalField = (value, maxLen = 500) =>
          typeof value === 'string' && value.trim() !== '' ? value.trim().slice(0, maxLen) : null;

        const result = store.registerAccount(state, {
          name,
          password,
          bloodType: optionalField(body.bloodType),
          chronicConditions: optionalField(body.chronicConditions),
          allergies: optionalField(body.allergies),
          emergencyContact: optionalField(body.emergencyContact),
          // Personal-info fields (all optional, same demo-safe "typed as-is,
          // never validated against a fixed format" treatment as the
          // medical fields above): national id formats vary by country, so
          // this deliberately does not enforce digit-only/fixed-length.
          nationalId: optionalField(body.nationalId, 50),
          dateOfBirth: optionalField(body.dateOfBirth, 20),
          gender: optionalField(body.gender, 30),
          personalPhone: optionalField(body.personalPhone, 40),
          address: optionalField(body.address, 500),
          medicalNotes: optionalField(body.medicalNotes, 1000),
        });

        if (!result.ok && result.reason === 'name_taken') {
          return sendJson(res, 409, {
            error: 'name_taken',
            message: 'This name is already registered - try logging in instead',
          });
        }

        return sendJson(res, 201, {
          deviceId: result.account.id,
          token: result.account.token,
          name: result.account.name,
          registeredAt: result.account.registeredAt,
        });
      }

      // ---- POST /demo/account/login -------------------------------------------
      if (method === 'POST' && path === '/demo/account/login') {
        const body = await readJsonBody(req);
        const name = typeof body.name === 'string' ? body.name.trim() : '';
        const password = typeof body.password === 'string' ? body.password : '';

        if (name === '' || password === '') {
          return sendJson(res, 400, {
            error: 'invalid_request',
            message: 'name and password are required',
          });
        }

        const account = store.login(state, { name, password });
        if (!account) {
          return sendJson(res, 401, {
            error: 'invalid_credentials',
            message: 'Incorrect name or password',
          });
        }

        return sendJson(res, 200, {
          deviceId: account.id,
          token: account.token,
          name: account.name,
          registeredAt: account.registeredAt,
        });
      }

      // ---- POST /demo/account/me -----------------------------------------------
      // Lets the logged-in phone show the account's OWN medical/personal
      // info in a neat screen after login - the operator dashboard's
      // masked/shared view (GET /demo/devices) is not meant for this, and
      // the login/register responses only ever return the bare AccountAuth
      // shape (id/token/name), not the full profile. Requires the real
      // per-account token, same as /demo/response and /demo/battery. Unlike
      // the dashboard, the national id returned here is NOT masked - this is
      // the account owner looking at their own data on their own phone.
      if (method === 'POST' && path === '/demo/account/me') {
        const body = await readJsonBody(req);
        const { deviceId, token } = body;

        if (typeof deviceId !== 'string' || deviceId.trim() === '' || typeof token !== 'string') {
          return sendJson(res, 400, {
            error: 'invalid_request',
            message: 'deviceId and token are required',
          });
        }

        const account = store.getOwnAccount(state, deviceId, token);
        if (!account) {
          return sendJson(res, 401, { error: 'invalid_token', message: 'Unknown device or token' });
        }

        return sendJson(res, 200, account);
      }

      // ---- POST /demo/battery ---------------------------------------------------
      // Persists the phone's battery percentage against its account, so the
      // dashboard's device table can show a real, durable last-known value.
      if (method === 'POST' && path === '/demo/battery') {
        const body = await readJsonBody(req);
        const { deviceId, token, batteryPercent } = body;

        if (typeof deviceId !== 'string' || deviceId.trim() === '' || typeof token !== 'string') {
          return sendJson(res, 400, {
            error: 'invalid_request',
            message: 'deviceId and token are required',
          });
        }
        if (!Number.isInteger(batteryPercent) || batteryPercent < 0 || batteryPercent > 100) {
          return sendJson(res, 400, {
            error: 'invalid_battery',
            message: 'batteryPercent must be an integer from 0 to 100',
          });
        }

        const account = store.verifyAccountToken(state, deviceId, token);
        if (!account) {
          return sendJson(res, 401, { error: 'invalid_token', message: 'Unknown device or token' });
        }

        const result = store.updateBattery(state, deviceId, batteryPercent);
        return sendJson(res, 200, { ok: true, batteryPercent, batteryUpdatedAt: result.batteryUpdatedAt });
      }

      // ---- POST /demo/location ---------------------------------------------
      // Persists the phone's last-known location, mirroring /demo/battery
      // exactly (real per-account token required). This is what lets a
      // region-targeted alert (see POST /demo/alert's targetRegion) know
      // whether a given device is actually inside the affected circle.
      if (method === 'POST' && path === '/demo/location') {
        const body = await readJsonBody(req);
        const { deviceId, token, latitude, longitude } = body;

        if (typeof deviceId !== 'string' || deviceId.trim() === '' || typeof token !== 'string') {
          return sendJson(res, 400, {
            error: 'invalid_request',
            message: 'deviceId and token are required',
          });
        }
        if (
          typeof latitude !== 'number' || !Number.isFinite(latitude) || latitude < -90 || latitude > 90 ||
          typeof longitude !== 'number' || !Number.isFinite(longitude) || longitude < -180 || longitude > 180
        ) {
          return sendJson(res, 400, {
            error: 'invalid_location',
            message: 'latitude must be -90..90 and longitude must be -180..180',
          });
        }

        const account = store.verifyAccountToken(state, deviceId, token);
        if (!account) {
          return sendJson(res, 401, { error: 'invalid_token', message: 'Unknown device or token' });
        }

        const result = store.updateLocation(state, deviceId, latitude, longitude);
        return sendJson(res, 200, { ok: true, latitude, longitude, locationUpdatedAt: result.locationUpdatedAt });
      }

      // ---- GET /demo/devices/in-region ---------------------------------------
      // Live "who would this reach?" preview for the dashboard's alert
      // composer, BEFORE an operator actually sends a region-targeted alert.
      // Read-only, no side effects - just runs the same radius check
      // POST /demo/alert + GET /demo/alert use.
      if (method === 'GET' && path === '/demo/devices/in-region') {
        const latitude = Number(url.searchParams.get('latitude'));
        const longitude = Number(url.searchParams.get('longitude'));
        const radiusKm = Number(url.searchParams.get('radiusKm'));
        const region = { latitude, longitude, radiusKm };
        if (!geo.isValidRegion(region)) {
          return sendJson(res, 400, {
            error: 'invalid_region',
            message: 'latitude (-90..90), longitude (-180..180), and a positive radiusKm are required',
          });
        }
        return sendJson(res, 200, { devices: store.findDevicesInRegion(state, region) });
      }

      // ---- POST /demo/response -----------------------------------------------
      if (method === 'POST' && path === '/demo/response') {
        const body = await readJsonBody(req);
        const { deviceId, token, response } = body;

        if (typeof deviceId !== 'string' || deviceId.trim() === '' || typeof token !== 'string') {
          return sendJson(res, 400, {
            error: 'invalid_request',
            message: 'deviceId and token are required',
          });
        }
        if (!store.VALID_RESPONSES.has(response)) {
          return sendJson(res, 400, {
            error: 'invalid_response',
            message: 'response must be SAFE or NEED_HELP',
          });
        }

        const account = store.verifyAccountToken(state, deviceId, token);
        if (!account) {
          return sendJson(res, 401, { error: 'invalid_token', message: 'Unknown device or token' });
        }

        const result = store.recordResponse(state, deviceId, response);
        if (!result.ok) {
          return sendJson(res, 400, { error: result.reason || 'invalid_response' });
        }

        return sendJson(res, 200, {
          ok: true,
          deviceId,
          response: result.response,
          respondedAt: result.respondedAt,
        });
      }

      // ---- GET /demo/summary -------------------------------------------------
      if (method === 'GET' && path === '/demo/summary') {
        return sendJson(res, 200, store.getSummary(state));
      }

      // ---- GET /demo/devices ---------------------------------------------------
      // Demo-safe per-device status for the operator dashboard. Never
      // includes the device token - see store.listDevices().
      if (method === 'GET' && path === '/demo/devices') {
        return sendJson(res, 200, { devices: store.listDevices(state) });
      }

      // ---- Fallback 404 --------------------------------------------------------
      return sendJson(res, 404, { error: 'not_found', message: `No route ${method} ${path}` });
    } catch (err) {
      if (err && (err.code === 'INVALID_JSON')) {
        return sendJson(res, 400, { error: 'invalid_json', message: 'Request body is not valid JSON' });
      }
      if (err && err.code === 'PAYLOAD_TOO_LARGE') {
        return sendJson(res, 413, { error: 'payload_too_large', message: 'Request body too large' });
      }
      // Never log request bodies/tokens - just the error message.
      console.error('[demo-backend] error:', err.message);
      return sendJson(res, 500, { error: 'internal_error', message: 'Unexpected server error' });
    }
  });

  return { server, state };
}

module.exports = { createApp };
