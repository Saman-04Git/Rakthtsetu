import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  calculateResponseDeadline,
  getCompatibilityLevel,
  SEVERITY_CONFIG,
} from '../src/lib/engine/compatibility.ts';
import { rankResources } from '../src/lib/engine/matching-policy.ts';

test('uses the configured component compatibility matrix', () => {
  assert.equal(getCompatibilityLevel('A+', 'A+', 'PRBC'), 'EXACT');
  assert.equal(getCompatibilityLevel('A+', 'O-', 'PRBC'), 'EMERGENCY_UNIVERSAL');
  assert.equal(getCompatibilityLevel('A+', 'B+', 'PRBC'), null);
  assert.equal(getCompatibilityLevel('O+', 'AB+', 'FFP'), 'EMERGENCY_UNIVERSAL');
});

test('uses a 15-minute critical response window without changing other severity windows', () => {
  assert.equal(SEVERITY_CONFIG.CRITICAL.maxResponseTimeMinutes, 15);
  assert.equal(SEVERITY_CONFIG.HIGH.maxResponseTimeMinutes, 15);
  assert.equal(SEVERITY_CONFIG.NORMAL.maxResponseTimeMinutes, 60);
});

test('caps initial and escalated response deadlines at required-by', () => {
  const startedAt = new Date('2026-11-29T10:00:00.000Z');
  const normalRequiredBy = new Date('2026-11-29T11:00:00.000Z');
  const nearRequiredBy = new Date('2026-11-29T10:05:00.000Z');

  assert.equal(
    calculateResponseDeadline(startedAt, SEVERITY_CONFIG.CRITICAL.maxResponseTimeMinutes, normalRequiredBy).toISOString(),
    '2026-11-29T10:15:00.000Z'
  );
  assert.equal(
    calculateResponseDeadline(startedAt, SEVERITY_CONFIG.CRITICAL.maxResponseTimeMinutes, nearRequiredBy).toISOString(),
    nearRequiredBy.toISOString()
  );
  assert.equal(
    calculateResponseDeadline(startedAt, SEVERITY_CONFIG.CRITICAL.maxResponseTimeMinutes * 2, nearRequiredBy).toISOString(),
    nearRequiredBy.toISOString()
  );
});

test('ranks operational matches deterministically', () => {
  const ranked = rankResources([
    { score: 80, factors: { compatibilityScore: 75 }, distanceKm: 4, resourceType: 'DONOR', resourceId: { toString: () => 'b' } },
    { score: 80, factors: { compatibilityScore: 100 }, distanceKm: 9, resourceType: 'BLOOD_BANK', resourceId: { toString: () => 'c' } },
    { score: 80, factors: { compatibilityScore: 100 }, distanceKm: 2, resourceType: 'BLOOD_BANK', resourceId: { toString: () => 'a' } },
  ]);
  assert.deepEqual(ranked.map((resource) => resource.resourceId.toString()), ['a', 'c', 'b']);
});
