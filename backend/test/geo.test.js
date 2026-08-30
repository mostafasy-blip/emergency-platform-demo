'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { haversineDistanceKm, isWithinRadius, isValidRegion } = require('../src/geo');

test('haversineDistanceKm returns ~0 for the same point', () => {
  const d = haversineDistanceKm(33.5138, 36.2765, 33.5138, 36.2765);
  assert.ok(d < 0.001, `expected ~0, got ${d}`);
});

test('haversineDistanceKm returns a sane distance between two known cities', () => {
  // Damascus -> Aleppo is roughly 300-320 km as the crow flies.
  const d = haversineDistanceKm(33.5138, 36.2765, 36.2021, 37.1343);
  assert.ok(d > 290 && d < 320, `expected ~300km, got ${d}`);
});

test('isWithinRadius is true for a point inside the circle', () => {
  const center = { latitude: 33.5138, longitude: 36.2765 };
  const nearby = { latitude: 33.52, longitude: 36.28 }; // ~1km away
  assert.equal(isWithinRadius(center, nearby, 5), true);
});

test('isWithinRadius is false for a point outside the circle', () => {
  const center = { latitude: 33.5138, longitude: 36.2765 };
  const farAway = { latitude: 36.2021, longitude: 37.1343 }; // Aleppo, ~300km
  assert.equal(isWithinRadius(center, farAway, 5), false);
});

test('isWithinRadius fails safe (false) on missing/malformed input rather than throwing', () => {
  assert.equal(isWithinRadius(null, { latitude: 1, longitude: 1 }, 5), false);
  assert.equal(isWithinRadius({ latitude: 1, longitude: 1 }, null, 5), false);
  assert.equal(isWithinRadius({ latitude: 1, longitude: 1 }, { latitude: 1, longitude: 1 }, -5), false);
  assert.equal(isWithinRadius({ latitude: 1, longitude: 1 }, { latitude: 1, longitude: 1 }, NaN), false);
});

test('isValidRegion accepts a well-formed region', () => {
  assert.equal(isValidRegion({ latitude: 33.5, longitude: 36.3, radiusKm: 25 }), true);
});

test('isValidRegion rejects out-of-range latitude/longitude and a non-positive radius', () => {
  assert.equal(isValidRegion({ latitude: 95, longitude: 36.3, radiusKm: 25 }), false);
  assert.equal(isValidRegion({ latitude: 33.5, longitude: 200, radiusKm: 25 }), false);
  assert.equal(isValidRegion({ latitude: 33.5, longitude: 36.3, radiusKm: 0 }), false);
  assert.equal(isValidRegion({ latitude: 33.5, longitude: 36.3, radiusKm: -5 }), false);
  assert.equal(isValidRegion(null), false);
  assert.equal(isValidRegion({ latitude: 33.5, longitude: 36.3 }), false);
});
