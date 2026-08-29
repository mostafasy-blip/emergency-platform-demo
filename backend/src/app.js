'use strict';

/**
 * Zero-dependency HTTP server for the DISPOSABLE emergency-platform-fast-demo
 * backend. Built directly on Node's built-in `http` module - no Express, no
 * npm install required beyond Node itself. This keeps the demo reliable even
 * on a machine with a flaky or restricted network right before a
 * presentation.
 *
 * SECURITY NOTE (read this before pointing this at anything but a demo LAN):
 * - There is NO authentication, NO authorization, and NO rate limiting.
 * - Device "tokens" are random strings for demo flavor only - they are
 *   never checked on any endpoint.
 * - Nothing here should be exposed beyond a local demo network.
 * - No secrets or tokens are ever written to logs.
 * This absence of auth is intentional and ONLY acceptable because this is a
 * disposable demo project, not the production platform.
 */

const http = require('node:http');
const fs = require('node:fs');
const nodePath = require('node:path');
const store = require('./store');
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

function createApp() {
  const state = store.createStore();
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
          deviceCount: state.devices.size,
          hasActiveAlert: state.alert !== null,
        });
      }

      // ---- POST /demo/reset ----------------------------------------------
      if (method === 'POST' && path === '/demo/reset') {
        store.resetStore(state);
        return sendJson(res, 200, { ok: true });
      }

      // ---- POST /demo/alert ------------------------------------------------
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

        const alert = store.setAlert(state, {
          title: body.title,
          hazardType: body.hazardType,
          severity: body.severity,
          instructions: body.instructions,
        });
        return sendJson(res, 201, { ok: true, alert });
      }

      // ---- GET /demo/alert -------------------------------------------------
      if (method === 'GET' && path === '/demo/alert') {
        const alert = store.getAlert(state);
        if (!alert) {
          return sendJson(res, 200, { active: false });
        }
        return sendJson(res, 200, { active: true, alert });
      }

      // ---- POST /demo/device/register ---------------------------------------
      if (method === 'POST' && path === '/demo/device/register') {
        const device = store.registerDevice(state);
        return sendJson(res, 201, {
          deviceId: device.deviceId,
          token: device.token,
          registeredAt: device.registeredAt,
        });
      }

      // ---- POST /demo/response -----------------------------------------------
      if (method === 'POST' && path === '/demo/response') {
        const body = await readJsonBody(req);
        const { deviceId, response } = body;

        if (typeof deviceId !== 'string' || deviceId.trim() === '') {
          return sendJson(res, 400, { error: 'invalid_request', message: 'deviceId is required' });
        }
        if (!store.VALID_RESPONSES.has(response)) {
          return sendJson(res, 400, {
            error: 'invalid_response',
            message: 'response must be SAFE or NEED_HELP',
          });
        }

        const result = store.recordResponse(state, deviceId, response);
        if (!result.ok && result.reason === 'unknown_device') {
          return sendJson(res, 404, { error: 'unknown_device', message: 'Device is not registered' });
        }
        if (!result.ok) {
          return sendJson(res, 400, { error: 'invalid_response' });
        }

        return sendJson(res, 200, {
          ok: true,
          deviceId: result.device.deviceId,
          response: result.device.response,
          respondedAt: result.device.respondedAt,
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
