import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildEmergencyAlertIdempotencyKey } from '../src/lib/utils/emergency-alert-idempotency.ts';

const baseInput = {
  emergencyId: 'emergency-1',
  eventType: 'ESCALATED' as const,
  revision: 2,
  recipientUserId: 'user-1',
};

test('builds the approved deterministic in-app event key', () => {
  const expected = 'emergency-1:ESCALATED:2:user-1:IN_APP';
  assert.equal(buildEmergencyAlertIdempotencyKey(baseInput), expected);
  assert.equal(buildEmergencyAlertIdempotencyKey(baseInput), expected);
});

test('separates recipients and event revisions', () => {
  assert.notEqual(
    buildEmergencyAlertIdempotencyKey(baseInput),
    buildEmergencyAlertIdempotencyKey({ ...baseInput, recipientUserId: 'user-2' })
  );
  assert.notEqual(
    buildEmergencyAlertIdempotencyKey(baseInput),
    buildEmergencyAlertIdempotencyKey({ ...baseInput, revision: 3 })
  );
});

test('rejects invalid identifiers, event types, and revisions', () => {
  assert.throws(
    () => buildEmergencyAlertIdempotencyKey({ ...baseInput, emergencyId: '' }),
    TypeError
  );
  assert.throws(
    () => buildEmergencyAlertIdempotencyKey({ ...baseInput, recipientUserId: 'user:1' }),
    TypeError
  );
  assert.throws(
    () => buildEmergencyAlertIdempotencyKey({ ...baseInput, eventType: 'UNKNOWN' as never }),
    TypeError
  );
  assert.throws(
    () => buildEmergencyAlertIdempotencyKey({ ...baseInput, revision: -1 }),
    TypeError
  );
  assert.throws(
    () => buildEmergencyAlertIdempotencyKey({ ...baseInput, revision: 1.5 }),
    TypeError
  );
  assert.throws(
    () =>
      buildEmergencyAlertIdempotencyKey({
        ...baseInput,
        eventType: 'CRITICAL_CREATED',
        revision: 1,
      }),
    TypeError
  );
});
