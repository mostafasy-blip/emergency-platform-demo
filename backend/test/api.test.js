'use strict';

const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('../src/app');

let server;
let baseUrl;

before(async () => {
  const created = createApp();
  server = created.server;
  server.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address();
  baseUrl = `http://127.0.0.1:${port}`;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
});

beforeEach(async () => {
  await fetch(`${baseUrl}/demo/reset`, { method: 'POST' });
});

async function json(path, options) {
  const res = await fetch(`${baseUrl}${path}`, options);
  const body = await res.json().catch(() => null);
  return { status: res.status, body };
}

const sampleAlert = {
  title: 'إنذار حريق',
  hazardType: 'fire',
  severity: 'high',
  instructions: 'غادر المبنى فورًا عبر أقرب مخرج',
};

test('GET /health reports ok status', async () => {
  const { status, body } = await json('/health');
  assert.equal(status, 200);
  assert.equal(body.status, 'ok');
  assert.equal(body.hasActiveAlert, false);
  assert.equal(body.deviceCount, 0);
});

test('GET /demo/alert with no active alert returns active:false', async () => {
  const { status, body } = await json('/demo/alert');
  assert.equal(status, 200);
  assert.equal(body.active, false);
});

test('POST /demo/alert creates an alert, GET /demo/alert returns it', async () => {
  const create = await json('/demo/alert', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(sampleAlert),
  });
  assert.equal(create.status, 201);
  assert.equal(create.body.ok, true);
  assert.equal(create.body.alert.title, sampleAlert.title);

  const get = await json('/demo/alert');
  assert.equal(get.status, 200);
  assert.equal(get.body.active, true);
  assert.equal(get.body.alert.hazardType, 'fire');
  assert.equal(get.body.alert.severity, 'high');
});

test('POST /demo/alert rejects missing fields with 400', async () => {
  const { status, body } = await json('/demo/alert', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: 'x' }),
  });
  assert.equal(status, 400);
  assert.equal(body.error, 'invalid_alert');
});

test('POST /demo/device/register returns a deviceId and token', async () => {
  const { status, body } = await json('/demo/device/register', { method: 'POST' });
  assert.equal(status, 201);
  assert.ok(body.deviceId);
  assert.ok(body.token);
});

test('POST /demo/response with SAFE is recorded and reflected in summary', async () => {
  const reg = await json('/demo/device/register', { method: 'POST' });
  const deviceId = reg.body.deviceId;

  const resp = await json('/demo/response', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ deviceId, response: 'SAFE' }),
  });
  assert.equal(resp.status, 200);
  assert.equal(resp.body.response, 'SAFE');

  const summary = await json('/demo/summary');
  assert.deepEqual(summary.body, { total: 1, safe: 1, needHelp: 0, unknown: 0 });
});

test('POST /demo/response with NEED_HELP is recorded and reflected in summary', async () => {
  const reg = await json('/demo/device/register', { method: 'POST' });
  const deviceId = reg.body.deviceId;

  await json('/demo/response', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ deviceId, response: 'NEED_HELP' }),
  });

  const summary = await json('/demo/summary');
  assert.deepEqual(summary.body, { total: 1, safe: 0, needHelp: 1, unknown: 0 });
});

test('changing SAFE -> NEED_HELP does not inflate counts (and vice versa)', async () => {
  const reg = await json('/demo/device/register', { method: 'POST' });
  const deviceId = reg.body.deviceId;

  await json('/demo/response', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ deviceId, response: 'SAFE' }),
  });
  let summary = await json('/demo/summary');
  assert.deepEqual(summary.body, { total: 1, safe: 1, needHelp: 0, unknown: 0 });

  await json('/demo/response', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ deviceId, response: 'NEED_HELP' }),
  });
  summary = await json('/demo/summary');
  // Total must stay 1 - the same device changed its mind, it did not
  // become a second respondent.
  assert.deepEqual(summary.body, { total: 1, safe: 0, needHelp: 1, unknown: 0 });

  await json('/demo/response', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ deviceId, response: 'SAFE' }),
  });
  summary = await json('/demo/summary');
  assert.deepEqual(summary.body, { total: 1, safe: 1, needHelp: 0, unknown: 0 });
});

test('a registered device with no response counts as UNKNOWN, never SAFE', async () => {
  await json('/demo/device/register', { method: 'POST' });
  await json('/demo/device/register', { method: 'POST' });

  const summary = await json('/demo/summary');
  assert.deepEqual(summary.body, { total: 2, safe: 0, needHelp: 0, unknown: 2 });
  assert.equal(summary.body.total, summary.body.safe + summary.body.needHelp + summary.body.unknown);
});

test('summary invariant (total = safe + needHelp + unknown) holds across a mixed population', async () => {
  const ids = [];
  for (let i = 0; i < 4; i += 1) {
    const reg = await json('/demo/device/register', { method: 'POST' });
    ids.push(reg.body.deviceId);
  }
  await json('/demo/response', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ deviceId: ids[0], response: 'SAFE' }),
  });
  await json('/demo/response', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ deviceId: ids[1], response: 'NEED_HELP' }),
  });
  // ids[2] and ids[3] never respond -> UNKNOWN.

  const summary = await json('/demo/summary');
  assert.deepEqual(summary.body, { total: 4, safe: 1, needHelp: 1, unknown: 2 });
  assert.equal(summary.body.total, summary.body.safe + summary.body.needHelp + summary.body.unknown);
});

test('POST /demo/response for an unregistered device returns 404', async () => {
  const { status, body } = await json('/demo/response', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ deviceId: 'does-not-exist', response: 'SAFE' }),
  });
  assert.equal(status, 404);
  assert.equal(body.error, 'unknown_device');
});

test('POST /demo/response with an invalid response value returns 400', async () => {
  const reg = await json('/demo/device/register', { method: 'POST' });
  const { status, body } = await json('/demo/response', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ deviceId: reg.body.deviceId, response: 'MAYBE' }),
  });
  assert.equal(status, 400);
  assert.equal(body.error, 'invalid_response');
});

test('POST /demo/reset clears alert and devices', async () => {
  await json('/demo/alert', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(sampleAlert),
  });
  await json('/demo/device/register', { method: 'POST' });

  const { status, body } = await json('/demo/reset', { method: 'POST' });
  assert.equal(status, 200);
  assert.equal(body.ok, true);

  const alert = await json('/demo/alert');
  assert.equal(alert.body.active, false);

  const summary = await json('/demo/summary');
  assert.deepEqual(summary.body, { total: 0, safe: 0, needHelp: 0, unknown: 0 });
});

// ---- Operator dashboard: GET /demo/devices --------------------------------

test('GET /demo/devices returns an empty list when no devices are registered', async () => {
  const { status, body } = await json('/demo/devices');
  assert.equal(status, 200);
  assert.deepEqual(body.devices, []);
});

test('a freshly registered device appears as UNKNOWN before responding', async () => {
  const reg = await json('/demo/device/register', { method: 'POST' });
  const { body } = await json('/demo/devices');

  assert.equal(body.devices.length, 1);
  assert.equal(body.devices[0].id, reg.body.deviceId);
  assert.equal(body.devices[0].status, 'UNKNOWN');
  assert.ok(body.devices[0].updatedAt);
});

test('GET /demo/devices shows SAFE after a SAFE response', async () => {
  const reg = await json('/demo/device/register', { method: 'POST' });
  await json('/demo/response', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ deviceId: reg.body.deviceId, response: 'SAFE' }),
  });

  const { body } = await json('/demo/devices');
  assert.equal(body.devices[0].status, 'SAFE');
});

test('GET /demo/devices reflects NEED_HELP replacing SAFE, not a second device', async () => {
  const reg = await json('/demo/device/register', { method: 'POST' });
  await json('/demo/response', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ deviceId: reg.body.deviceId, response: 'SAFE' }),
  });
  await json('/demo/response', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ deviceId: reg.body.deviceId, response: 'NEED_HELP' }),
  });

  const { body } = await json('/demo/devices');
  assert.equal(body.devices.length, 1);
  assert.equal(body.devices[0].status, 'NEED_HELP');

  const summary = await json('/demo/summary');
  assert.deepEqual(summary.body, { total: 1, safe: 0, needHelp: 1, unknown: 0 });
});

test('POST /demo/reset clears dashboard-visible device data too', async () => {
  await json('/demo/device/register', { method: 'POST' });
  await json('/demo/reset', { method: 'POST' });

  const { body } = await json('/demo/devices');
  assert.deepEqual(body.devices, []);
});

test('GET /demo/devices never includes a device token', async () => {
  await json('/demo/device/register', { method: 'POST' });
  const res = await fetch(`${baseUrl}/demo/devices`);
  const raw = await res.text();

  assert.equal(raw.includes('token'), false);
  const body = JSON.parse(raw);
  assert.deepEqual(Object.keys(body.devices[0]).sort(), ['id', 'status', 'updatedAt']);
});

// ---- Operator dashboard: GET /demo/dashboard ------------------------------

test('GET /demo/dashboard serves the operator dashboard page', async () => {
  const res = await fetch(`${baseUrl}/demo/dashboard`);
  const html = await res.text();

  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type') || '', /text\/html/);
  assert.match(html, /مركز عمليات الطوارئ/);
  assert.equal(html.includes('token'), false);
});

test('GET / redirects to the operator dashboard', async () => {
  const res = await fetch(`${baseUrl}/`, { redirect: 'manual' });
  assert.equal(res.status, 302);
  assert.equal(res.headers.get('location'), '/demo/dashboard');
});

// ---- Dashboard branding assets (local files only, never external) --------

test('GET /demo/assets/eagle.png serves the local emblem image', async () => {
  const res = await fetch(`${baseUrl}/demo/assets/eagle.png`);
  const buf = Buffer.from(await res.arrayBuffer());

  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type') || '', /image\/png/);
  assert.ok(buf.length > 0);
});

test('GET /demo/assets/hero-bottom.jpg serves the local background image', async () => {
  const res = await fetch(`${baseUrl}/demo/assets/hero-bottom.jpg`);
  const buf = Buffer.from(await res.arrayBuffer());

  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type') || '', /image\/jpeg/);
  assert.ok(buf.length > 0);
});

test('unknown /demo/assets/* paths 404 instead of leaking the filesystem', async () => {
  const res = await fetch(`${baseUrl}/demo/assets/does-not-exist.png`);
  assert.equal(res.status, 404);
});
