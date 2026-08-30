'use strict';

/**
 * Pure geo math for region-targeted alerts - no framework/DB dependency, so
 * it is directly unit-testable on its own (see test/geo.test.js). Kept
 * deliberately simple (a flat haversine distance, no map projection library)
 * since a demo only needs "is this device roughly within N km of a point",
 * not survey-grade accuracy.
 */

const EARTH_RADIUS_KM = 6371;

function toRadians(degrees) {
  return (degrees * Math.PI) / 180;
}

/** Great-circle distance between two lat/lon points, in kilometers. */
function haversineDistanceKm(lat1, lon1, lat2, lon2) {
  const dLat = toRadians(lat2 - lat1);
  const dLon = toRadians(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRadians(lat1)) * Math.cos(toRadians(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_KM * c;
}

/**
 * True if `point` {latitude, longitude} lies within `radiusKm` of `center`
 * {latitude, longitude}. Returns false (never throws) if either point is
 * missing/malformed - callers treat "unknown location" as "not in range",
 * matching the explicit decision that a device with no known location never
 * receives a region-targeted alert.
 */
function isWithinRadius(center, point, radiusKm) {
  if (
    !center ||
    !point ||
    typeof center.latitude !== 'number' ||
    typeof center.longitude !== 'number' ||
    typeof point.latitude !== 'number' ||
    typeof point.longitude !== 'number' ||
    typeof radiusKm !== 'number' ||
    !Number.isFinite(radiusKm) ||
    radiusKm < 0
  ) {
    return false;
  }
  return haversineDistanceKm(center.latitude, center.longitude, point.latitude, point.longitude) <= radiusKm;
}

/** Validates a {latitude, longitude, radiusKm} target region object. */
function isValidRegion(region) {
  return (
    !!region &&
    typeof region.latitude === 'number' &&
    region.latitude >= -90 &&
    region.latitude <= 90 &&
    typeof region.longitude === 'number' &&
    region.longitude >= -180 &&
    region.longitude <= 180 &&
    typeof region.radiusKm === 'number' &&
    Number.isFinite(region.radiusKm) &&
    region.radiusKm > 0
  );
}

module.exports = { haversineDistanceKm, isWithinRadius, isValidRegion };
