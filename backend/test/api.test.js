'use strict';

const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { createApp } = require('../src/app');

let server;
let baseUrl;

before(async () => {
  // ':memory:' keeps each test run's SQLite data isolated and disk-free -
  // see db.js. Production/index.js still uses the real on-disk file.
  const created = createApp({ dbPath: ':memory:' });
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

function postJson(path, payload) {
  return json(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

const sampleAlert = {
  title: 'إنذار حريق',
  hazardType: 'fire',
  severity: 'high',
  instructions: 'غادر المبنى فورًا عبر أقرب مخرج',
};

let accountCounter = 0;
/** Registers a fresh account with a guaranteed-unique name and returns its body. */
async function registerAccount(overrides = {}) {
  accountCounter += 1;
  const { body } = await postJson('/demo/account/register', {
    name: `مستخدم-${accountCounter}-${Math.random().toString(36).slice(2, 8)}`,
    password: 'secret123',
    ...overrides,
  });
  return body;
}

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
  const create = await postJson('/demo/alert', sampleAlert);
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
  const { status, body } = await postJson('/demo/alert', { title: 'x' });
  assert.equal(status, 400);
  assert.equal(body.error, 'invalid_alert');
});

// ---- Account registration --------------------------------------------------

test('POST /demo/account/register creates an account and returns deviceId+token', async () => {
  const { status, body } = await postJson('/demo/account/register', {
    name: 'أحمد',
    password: 'secret123',
  });
  assert.equal(status, 201);
  assert.ok(body.deviceId);
  assert.ok(body.token);
  assert.equal(body.name, 'أحمد');
  assert.ok(body.registeredAt);
});

test('POST /demo/account/register accepts optional medical/emergency fields', async () => {
  const { status, body } = await postJson('/demo/account/register', {
    name: 'سارة',
    password: 'secret123',
    bloodType: 'O+',
    chronicConditions: 'سكري',
    allergies: 'بنسلين',
    emergencyContact: '+9611234567',
  });
  assert.equal(status, 201);

  const devices = await json('/demo/devices');
  const me = devices.body.devices.find((d) => d.id === body.deviceId);
  assert.equal(me.bloodType, 'O+');
  assert.equal(me.chronicConditions, 'سكري');
  assert.equal(me.allergies, 'بنسلين');
  assert.equal(me.emergencyContact, '+9611234567');
});

test('POST /demo/account/register accepts optional personal-info fields', async () => {
  const { status, body } = await postJson('/demo/account/register', {
    name: 'ريم',
    password: 'secret123',
    dateOfBirth: '1995-03-14',
    gender: 'أنثى',
    personalPhone: '+963991112233',
    address: 'دمشق - المزة',
  });
  assert.equal(status, 201);

  const devices = await json('/demo/devices');
  const me = devices.body.devices.find((d) => d.id === body.deviceId);
  assert.equal(me.dateOfBirth, '1995-03-14');
  assert.equal(me.gender, 'أنثى');
  assert.equal(me.personalPhone, '+963991112233');
  assert.equal(me.address, 'دمشق - المزة');
});

test('a national id is masked to its last 4 characters on GET /demo/devices and the full value never leaves the server', async () => {
  const { status, body } = await postJson('/demo/account/register', {
    name: 'وائل',
    password: 'secret123',
    nationalId: '01234567890123',
  });
  assert.equal(status, 201);

  const res = await fetch(`${baseUrl}/demo/devices`);
  const raw = await res.text();
  assert.equal(raw.includes('01234567890123'), false);
  assert.equal(raw.includes('nationalId'), false); // only the masked key name is ever sent

  const parsed = JSON.parse(raw);
  const me = parsed.devices.find((d) => d.id === body.deviceId);
  assert.equal(me.maskedNationalId, '****0123');
});

test('an account with no national id has a null maskedNationalId, not a masked empty string', async () => {
  const account = await registerAccount();
  const { body } = await json('/demo/devices');
  const me = body.devices.find((d) => d.id === account.deviceId);
  assert.equal(me.maskedNationalId, null);
});

test('POST /demo/account/register accepts a free-text medicalNotes field and it round-trips on GET /demo/devices', async () => {
  const { status, body } = await postJson('/demo/account/register', {
    name: 'سامر',
    password: 'secret123',
    chronicConditions: 'سكري، ضغط دم',
    allergies: 'بنسلين، أسبرين',
    medicalNotes: 'يحتاج جرعة أنسولين يومية، يفضل عدم تحريكه بسرعة',
  });
  assert.equal(status, 201);

  const { body: devices } = await json('/demo/devices');
  const me = devices.devices.find((d) => d.id === body.deviceId);
  assert.equal(me.chronicConditions, 'سكري، ضغط دم');
  assert.equal(me.allergies, 'بنسلين، أسبرين');
  assert.equal(me.medicalNotes, 'يحتاج جرعة أنسولين يومية، يفضل عدم تحريكه بسرعة');
});

// ---- POST /demo/account/me (the logged-in phone's own "my info" screen) --

test('POST /demo/account/me returns the caller\'s own full profile, including the UNMASKED national id', async () => {
  const account = await registerAccount({
    bloodType: 'O+',
    chronicConditions: 'سكري',
    allergies: 'بنسلين',
    emergencyContact: '0999111222',
    nationalId: '01234567890123',
    dateOfBirth: '1990-01-01',
    gender: 'ذكر',
    personalPhone: '0999333444',
    address: 'حلب',
    medicalNotes: 'ملاحظة تجريبية',
  });

  const { status, body } = await postJson('/demo/account/me', {
    deviceId: account.deviceId,
    token: account.token,
  });

  assert.equal(status, 200);
  assert.equal(body.id, account.deviceId);
  assert.equal(body.bloodType, 'O+');
  assert.equal(body.chronicConditions, 'سكري');
  assert.equal(body.allergies, 'بنسلين');
  assert.equal(body.emergencyContact, '0999111222');
  // Unlike GET /demo/devices, this endpoint is authenticated with the
  // account's own token, so it returns the REAL national id, not a masked one.
  assert.equal(body.nationalId, '01234567890123');
  assert.equal(body.maskedNationalId, undefined);
  assert.equal(body.dateOfBirth, '1990-01-01');
  assert.equal(body.gender, 'ذكر');
  assert.equal(body.personalPhone, '0999333444');
  assert.equal(body.address, 'حلب');
  assert.equal(body.medicalNotes, 'ملاحظة تجريبية');
  assert.equal(body.token, undefined);
  assert.equal(body.password_hash, undefined);
});

test('POST /demo/account/me rejects a wrong token with 401', async () => {
  const account = await registerAccount();
  const { status, body } = await postJson('/demo/account/me', {
    deviceId: account.deviceId,
    token: 'not-the-real-token',
  });
  assert.equal(status, 401);
  assert.equal(body.error, 'invalid_token');
});

test('POST /demo/account/me rejects a missing deviceId/token with 400', async () => {
  const { status, body } = await postJson('/demo/account/me', {});
  assert.equal(status, 400);
  assert.equal(body.error, 'invalid_request');
});

test('POST /demo/account/register rejects a missing/empty name with 400', async () => {
  const { status, body } = await postJson('/demo/account/register', { password: 'secret123' });
  assert.equal(status, 400);
  assert.equal(body.error, 'invalid_name');
});

test('POST /demo/account/register rejects a too-short password with 400', async () => {
  const { status, body } = await postJson('/demo/account/register', { name: 'خالد', password: 'ab' });
  assert.equal(status, 400);
  assert.equal(body.error, 'invalid_password');
});

test('POST /demo/account/register rejects a duplicate name with 409', async () => {
  await postJson('/demo/account/register', { name: 'ليلى', password: 'secret123' });
  const { status, body } = await postJson('/demo/account/register', { name: 'ليلى', password: 'different1' });
  assert.equal(status, 409);
  assert.equal(body.error, 'name_taken');
});

// ---- Login ------------------------------------------------------------------

test('POST /demo/account/login succeeds with the correct name+password', async () => {
  await postJson('/demo/account/register', { name: 'يوسف', password: 'secret123' });
  const { status, body } = await postJson('/demo/account/login', { name: 'يوسف', password: 'secret123' });
  assert.equal(status, 200);
  assert.ok(body.deviceId);
  assert.ok(body.token);
  assert.equal(body.name, 'يوسف');
});

test('POST /demo/account/login rejects a wrong password with 401', async () => {
  await postJson('/demo/account/register', { name: 'مريم', password: 'secret123' });
  const { status, body } = await postJson('/demo/account/login', { name: 'مريم', password: 'wrongpass' });
  assert.equal(status, 401);
  assert.equal(body.error, 'invalid_credentials');
});

test('POST /demo/account/login rejects an unknown name with 401', async () => {
  const { status, body } = await postJson('/demo/account/login', { name: 'لا-يوجد', password: 'secret123' });
  assert.equal(status, 401);
  assert.equal(body.error, 'invalid_credentials');
});

// ---- Battery ------------------------------------------------------------------

test('POST /demo/battery persists a valid reading with a correct token', async () => {
  const account = await registerAccount();
  const { status, body } = await postJson('/demo/battery', {
    deviceId: account.deviceId,
    token: account.token,
    batteryPercent: 42,
  });
  assert.equal(status, 200);
  assert.equal(body.ok, true);
  assert.equal(body.batteryPercent, 42);
  assert.ok(body.batteryUpdatedAt);

  const devices = await json('/demo/devices');
  const me = devices.body.devices.find((d) => d.id === account.deviceId);
  assert.equal(me.batteryPercent, 42);
});

test('POST /demo/battery rejects a wrong/missing token with 401', async () => {
  const account = await registerAccount();
  const { status, body } = await postJson('/demo/battery', {
    deviceId: account.deviceId,
    token: 'not-the-real-token',
    batteryPercent: 50,
  });
  assert.equal(status, 401);
  assert.equal(body.error, 'invalid_token');
});

test('POST /demo/battery rejects an out-of-range percentage with 400', async () => {
  const account = await registerAccount();
  const { status, body } = await postJson('/demo/battery', {
    deviceId: account.deviceId,
    token: account.token,
    batteryPercent: 150,
  });
  assert.equal(status, 400);
  assert.equal(body.error, 'invalid_battery');
});

// ---- Location + region-targeted alerts -------------------------------------

const DAMASCUS = { latitude: 33.5138, longitude: 36.2765 };
const ALEPPO = { latitude: 36.2021, longitude: 37.1343 }; // ~300km from Damascus

test('POST /demo/location persists a valid reading with a correct token', async () => {
  const account = await registerAccount();
  const { status, body } = await postJson('/demo/location', {
    deviceId: account.deviceId,
    token: account.token,
    latitude: DAMASCUS.latitude,
    longitude: DAMASCUS.longitude,
  });
  assert.equal(status, 200);
  assert.equal(body.ok, true);
  assert.ok(body.locationUpdatedAt);

  const devices = await json('/demo/devices');
  const me = devices.body.devices.find((d) => d.id === account.deviceId);
  assert.equal(me.latitude, DAMASCUS.latitude);
  assert.equal(me.longitude, DAMASCUS.longitude);
  assert.ok(me.locationUpdatedAt);
});

test('POST /demo/location rejects a wrong/missing token with 401', async () => {
  const account = await registerAccount();
  const { status, body } = await postJson('/demo/location', {
    deviceId: account.deviceId,
    token: 'not-the-real-token',
    latitude: DAMASCUS.latitude,
    longitude: DAMASCUS.longitude,
  });
  assert.equal(status, 401);
  assert.equal(body.error, 'invalid_token');
});

test('POST /demo/location rejects an out-of-range latitude/longitude with 400', async () => {
  const account = await registerAccount();
  const { status, body } = await postJson('/demo/location', {
    deviceId: account.deviceId,
    token: account.token,
    latitude: 200,
    longitude: 36.28,
  });
  assert.equal(status, 400);
  assert.equal(body.error, 'invalid_location');
});

test('a device with no reported location shows latitude/longitude as null', async () => {
  const account = await registerAccount();
  const { body } = await json('/demo/devices');
  const me = body.devices.find((d) => d.id === account.deviceId);
  assert.equal(me.latitude, null);
  assert.equal(me.longitude, null);
  assert.equal(me.locationUpdatedAt, null);
});

test('GET /demo/devices/in-region returns only devices within the given radius', async () => {
  const near = await registerAccount();
  await postJson('/demo/location', { deviceId: near.deviceId, token: near.token, latitude: 33.52, longitude: 36.28 });
  const far = await registerAccount();
  await postJson('/demo/location', { deviceId: far.deviceId, token: far.token, latitude: ALEPPO.latitude, longitude: ALEPPO.longitude });
  const noLocation = await registerAccount();

  const { status, body } = await json(
    `/demo/devices/in-region?latitude=${DAMASCUS.latitude}&longitude=${DAMASCUS.longitude}&radiusKm=10`
  );
  assert.equal(status, 200);
  const ids = body.devices.map((d) => d.id);
  assert.ok(ids.includes(near.deviceId));
  assert.ok(!ids.includes(far.deviceId));
  assert.ok(!ids.includes(noLocation.deviceId));
});

test('GET /demo/devices/in-region rejects an invalid region with 400', async () => {
  const { status, body } = await json('/demo/devices/in-region?latitude=200&longitude=36&radiusKm=10');
  assert.equal(status, 400);
  assert.equal(body.error, 'invalid_region');
});

test('POST /demo/alert accepts an optional targetRegion and returns it on the alert', async () => {
  const { status, body } = await postJson('/demo/alert', {
    ...sampleAlert,
    targetRegion: { latitude: DAMASCUS.latitude, longitude: DAMASCUS.longitude, radiusKm: 15 },
  });
  assert.equal(status, 201);
  assert.deepEqual(body.alert.targetRegion, { latitude: DAMASCUS.latitude, longitude: DAMASCUS.longitude, radiusKm: 15 });
});

test('POST /demo/alert rejects a malformed targetRegion with 400', async () => {
  const { status, body } = await postJson('/demo/alert', {
    ...sampleAlert,
    targetRegion: { latitude: 999, longitude: 36.28, radiusKm: 15 },
  });
  assert.equal(status, 400);
  assert.equal(body.error, 'invalid_target_region');
});

test('a region-targeted alert is active for a device inside the circle', async () => {
  const inside = await registerAccount();
  await postJson('/demo/location', { deviceId: inside.deviceId, token: inside.token, latitude: 33.52, longitude: 36.28 });

  await postJson('/demo/alert', {
    ...sampleAlert,
    targetRegion: { latitude: DAMASCUS.latitude, longitude: DAMASCUS.longitude, radiusKm: 10 },
  });

  const { body } = await json(`/demo/alert?deviceId=${inside.deviceId}`);
  assert.equal(body.active, true);
});

test('a region-targeted alert is NOT active for a device outside the circle', async () => {
  const outside = await registerAccount();
  await postJson('/demo/location', { deviceId: outside.deviceId, token: outside.token, latitude: ALEPPO.latitude, longitude: ALEPPO.longitude });

  await postJson('/demo/alert', {
    ...sampleAlert,
    targetRegion: { latitude: DAMASCUS.latitude, longitude: DAMASCUS.longitude, radiusKm: 10 },
  });

  const { body } = await json(`/demo/alert?deviceId=${outside.deviceId}`);
  assert.equal(body.active, false);
});

test('a region-targeted alert is NOT active for a device with no known location', async () => {
  const noLocation = await registerAccount();

  await postJson('/demo/alert', {
    ...sampleAlert,
    targetRegion: { latitude: DAMASCUS.latitude, longitude: DAMASCUS.longitude, radiusKm: 10 },
  });

  const withDevice = await json(`/demo/alert?deviceId=${noLocation.deviceId}`);
  assert.equal(withDevice.body.active, false);
});

test('GET /demo/alert with no deviceId always reports a region-targeted alert as active too - the dashboard must always see it to monitor it, even though individual phones outside the region will not', async () => {
  await postJson('/demo/alert', {
    ...sampleAlert,
    targetRegion: { latitude: DAMASCUS.latitude, longitude: DAMASCUS.longitude, radiusKm: 10 },
  });

  const { body } = await json('/demo/alert');
  assert.equal(body.active, true);
  assert.deepEqual(body.alert.targetRegion, { latitude: DAMASCUS.latitude, longitude: DAMASCUS.longitude, radiusKm: 10 });
});

test('a GLOBAL alert (no targetRegion) is still active for every device, deviceId or not - full backward compatibility', async () => {
  const account = await registerAccount();
  await postJson('/demo/alert', sampleAlert);

  const withDevice = await json(`/demo/alert?deviceId=${account.deviceId}`);
  assert.equal(withDevice.body.active, true);

  const withoutDevice = await json('/demo/alert');
  assert.equal(withoutDevice.body.active, true);
});

// ---- Response (now requires a token) ---------------------------------------

test('POST /demo/response with SAFE is recorded and reflected in summary', async () => {
  const account = await registerAccount();

  const resp = await postJson('/demo/response', {
    deviceId: account.deviceId,
    token: account.token,
    response: 'SAFE',
  });
  assert.equal(resp.status, 200);
  assert.equal(resp.body.response, 'SAFE');

  const summary = await json('/demo/summary');
  assert.deepEqual(summary.body, { total: 1, safe: 1, needHelp: 0, unknown: 0 });
});

test('POST /demo/response with NEED_HELP is recorded and reflected in summary', async () => {
  const account = await registerAccount();

  await postJson('/demo/response', {
    deviceId: account.deviceId,
    token: account.token,
    response: 'NEED_HELP',
  });

  const summary = await json('/demo/summary');
  assert.deepEqual(summary.body, { total: 1, safe: 0, needHelp: 1, unknown: 0 });
});

test('changing SAFE -> NEED_HELP does not inflate counts (and vice versa)', async () => {
  const account = await registerAccount();

  await postJson('/demo/response', { deviceId: account.deviceId, token: account.token, response: 'SAFE' });
  let summary = await json('/demo/summary');
  assert.deepEqual(summary.body, { total: 1, safe: 1, needHelp: 0, unknown: 0 });

  await postJson('/demo/response', { deviceId: account.deviceId, token: account.token, response: 'NEED_HELP' });
  summary = await json('/demo/summary');
  // Total must stay 1 - the same device changed its mind, it did not
  // become a second respondent.
  assert.deepEqual(summary.body, { total: 1, safe: 0, needHelp: 1, unknown: 0 });

  await postJson('/demo/response', { deviceId: account.deviceId, token: account.token, response: 'SAFE' });
  summary = await json('/demo/summary');
  assert.deepEqual(summary.body, { total: 1, safe: 1, needHelp: 0, unknown: 0 });
});

test('a registered account with no response counts as UNKNOWN, never SAFE', async () => {
  await registerAccount();
  await registerAccount();

  const summary = await json('/demo/summary');
  assert.deepEqual(summary.body, { total: 2, safe: 0, needHelp: 0, unknown: 2 });
  assert.equal(summary.body.total, summary.body.safe + summary.body.needHelp + summary.body.unknown);
});

test('summary invariant (total = safe + needHelp + unknown) holds across a mixed population', async () => {
  const accounts = [];
  for (let i = 0; i < 4; i += 1) {
    accounts.push(await registerAccount());
  }
  await postJson('/demo/response', { deviceId: accounts[0].deviceId, token: accounts[0].token, response: 'SAFE' });
  await postJson('/demo/response', { deviceId: accounts[1].deviceId, token: accounts[1].token, response: 'NEED_HELP' });
  // accounts[2] and accounts[3] never respond -> UNKNOWN.

  const summary = await json('/demo/summary');
  assert.deepEqual(summary.body, { total: 4, safe: 1, needHelp: 1, unknown: 2 });
  assert.equal(summary.body.total, summary.body.safe + summary.body.needHelp + summary.body.unknown);
});

test('POST /demo/response with a wrong/missing token returns 401, not a silent write', async () => {
  const account = await registerAccount();
  const { status, body } = await postJson('/demo/response', {
    deviceId: account.deviceId,
    token: 'not-the-real-token',
    response: 'SAFE',
  });
  assert.equal(status, 401);
  assert.equal(body.error, 'invalid_token');

  const summary = await json('/demo/summary');
  assert.deepEqual(summary.body, { total: 1, safe: 0, needHelp: 0, unknown: 1 });
});

test('POST /demo/response for an unregistered deviceId returns 401 (token can never match)', async () => {
  const { status, body } = await postJson('/demo/response', {
    deviceId: 'does-not-exist',
    token: 'whatever',
    response: 'SAFE',
  });
  assert.equal(status, 401);
  assert.equal(body.error, 'invalid_token');
});

test('POST /demo/response with an invalid response value returns 400', async () => {
  const account = await registerAccount();
  const { status, body } = await postJson('/demo/response', {
    deviceId: account.deviceId,
    token: account.token,
    response: 'MAYBE',
  });
  assert.equal(status, 400);
  assert.equal(body.error, 'invalid_response');
});

test('POST /demo/reset clears alert and accounts', async () => {
  await postJson('/demo/alert', sampleAlert);
  await registerAccount();

  const { status, body } = await postJson('/demo/reset', {});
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

test('a freshly registered account appears as UNKNOWN before responding', async () => {
  const account = await registerAccount({ name: 'زياد' });
  const { body } = await json('/demo/devices');

  assert.equal(body.devices.length, 1);
  assert.equal(body.devices[0].id, account.deviceId);
  assert.equal(body.devices[0].name, 'زياد');
  assert.equal(body.devices[0].status, 'UNKNOWN');
  assert.ok(body.devices[0].updatedAt);
  assert.equal(body.devices[0].batteryPercent, null);
});

test('GET /demo/devices shows SAFE after a SAFE response', async () => {
  const account = await registerAccount();
  await postJson('/demo/response', { deviceId: account.deviceId, token: account.token, response: 'SAFE' });

  const { body } = await json('/demo/devices');
  assert.equal(body.devices[0].status, 'SAFE');
});

test('GET /demo/devices reflects NEED_HELP replacing SAFE, not a second device', async () => {
  const account = await registerAccount();
  await postJson('/demo/response', { deviceId: account.deviceId, token: account.token, response: 'SAFE' });
  await postJson('/demo/response', { deviceId: account.deviceId, token: account.token, response: 'NEED_HELP' });

  const { body } = await json('/demo/devices');
  assert.equal(body.devices.length, 1);
  assert.equal(body.devices[0].status, 'NEED_HELP');

  const summary = await json('/demo/summary');
  assert.deepEqual(summary.body, { total: 1, safe: 0, needHelp: 1, unknown: 0 });
});

test('POST /demo/reset clears dashboard-visible device data too', async () => {
  await registerAccount();
  await postJson('/demo/reset', {});

  const { body } = await json('/demo/devices');
  assert.deepEqual(body.devices, []);
});

test('GET /demo/devices never includes a token, password hash, or password salt', async () => {
  await registerAccount();
  const res = await fetch(`${baseUrl}/demo/devices`);
  const raw = await res.text();

  assert.equal(raw.includes('token'), false);
  assert.equal(raw.includes('password'), false);

  const body = JSON.parse(raw);
  assert.deepEqual(
    Object.keys(body.devices[0]).sort(),
    [
      'address',
      'allergies',
      'batteryPercent',
      'batteryUpdatedAt',
      'bloodType',
      'chronicConditions',
      'dateOfBirth',
      'emergencyContact',
      'gender',
      'id',
      'latitude',
      'locationUpdatedAt',
      'longitude',
      'maskedNationalId',
      'medicalNotes',
      'name',
      'personalPhone',
      'status',
      'updatedAt',
    ].sort()
  );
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
