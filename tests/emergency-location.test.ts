import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hospitalProfileSchema } from '../src/lib/validations/auth.schema.ts';
import {
  formatDistanceKm,
  getValidGeoLocation,
  isValidGeoCoordinates,
  requireGeoLocation,
} from '../src/lib/utils/location.ts';
import { getCityCoordinates } from '../src/lib/utils/geocode.ts';

const hospitalProfile = {
  name: 'Apollo Hospital',
  registrationNumber: 'HOSP-2026-001',
  type: 'PRIVATE' as const,
  address: '123 Main Street',
  city: 'Mumbai',
  state: 'Maharashtra',
  pincode: '400001',
  location: { type: 'Point' as const, coordinates: [72.8777, 19.076] },
  contactPerson: 'Dr. Smith',
  contactPhone: '9876543210',
  contactEmail: 'contact@example.invalid',
};

test('accepts valid GeoJSON longitude and latitude coordinates', () => {
  assert.equal(isValidGeoCoordinates([72.8777, 19.076]), true);
  assert.deepEqual(getValidGeoLocation({ type: 'Point', coordinates: [72.8777, 19.076] }), {
    type: 'Point',
    coordinates: [72.8777, 19.076],
  });
});

test('rejects missing, malformed, non-finite, and out-of-range coordinates', () => {
  for (const coordinates of [
    undefined,
    null,
    [],
    [72.8777],
    [181, 19],
    [72, 91],
    [Number.NaN, 0],
    [0, Number.POSITIVE_INFINITY],
    ['72.8777', 19],
  ]) {
    assert.equal(isValidGeoCoordinates(coordinates), false);
  }
});

test('rejects missing or non-Point GeoJSON locations', () => {
  assert.equal(getValidGeoLocation(undefined), null);
  assert.equal(getValidGeoLocation({ type: 'LineString', coordinates: [72, 19] }), null);
  assert.equal(getValidGeoLocation({ type: 'Point', coordinates: [181, 19] }), null);
  assert.throws(() => requireGeoLocation({ type: 'Point', coordinates: [72] }), {
    name: 'InvalidGeoLocationError',
  });
});

test('hospital registration rejects missing or invalid coordinates', () => {
  assert.equal(hospitalProfileSchema.safeParse(hospitalProfile).success, true);
  assert.equal(
    hospitalProfileSchema.safeParse({
      ...hospitalProfile,
      location: { type: 'Point', coordinates: [] },
    }).success,
    false
  );
  assert.equal(
    hospitalProfileSchema.safeParse({
      ...hospitalProfile,
      location: { type: 'Point', coordinates: [72.8777, 91] },
    }).success,
    false
  );
});

test('unknown city and state do not receive invented fallback coordinates', () => {
  assert.equal(getCityCoordinates('Unknown Place', 'Unknown Region'), null);
  assert.equal(getCityCoordinates('', ''), null);
  assert.deepEqual(getCityCoordinates('Unknown City', 'Maharashtra'), { lat: 19.7515, lng: 75.7139 });
});

test('distance formatting handles missing and invalid values', () => {
  assert.equal(formatDistanceKm(undefined), 'Distance unavailable');
  assert.equal(formatDistanceKm(Number.POSITIVE_INFINITY), 'Distance unavailable');
  assert.equal(formatDistanceKm(-1), 'Distance unavailable');
  assert.equal(formatDistanceKm(12.34), '12.3 km');
});
