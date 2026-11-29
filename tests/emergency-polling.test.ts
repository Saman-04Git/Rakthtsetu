import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  EMERGENCY_POLL_INTERVAL_MS,
  EmergencyPollingGuard,
  isAbortError,
} from '../src/lib/utils/emergency-polling.ts';

test('polling interval remains five seconds', () => {
  assert.equal(EMERGENCY_POLL_INTERVAL_MS, 5000);
});

test('a response from emergency A cannot satisfy emergency B', () => {
  const guard = new EmergencyPollingGuard('emergency-A');
  guard.setActiveEmergencyId('emergency-B');

  assert.equal(guard.isResponseCurrent('emergency-A'), false);
  assert.equal(guard.isResponseCurrent('emergency-B'), true);
});

test('navigation aborts an in-flight request', () => {
  const guard = new EmergencyPollingGuard('emergency-A');
  const controller = guard.beginPoll('emergency-A');
  assert.ok(controller);

  guard.setActiveEmergencyId('emergency-B');

  assert.equal(controller.signal.aborted, true);
  assert.equal(guard.beginPoll('emergency-B') !== null, true);
});

test('overlapping polling batches are prevented', () => {
  const guard = new EmergencyPollingGuard('emergency-A');
  const controller = guard.beginPoll('emergency-A');
  assert.ok(controller);
  assert.equal(guard.beginPoll('emergency-A'), null);

  guard.finishPoll(controller);
  assert.ok(guard.beginPoll('emergency-A'));
});

test('unmount aborts an active request', () => {
  const guard = new EmergencyPollingGuard('emergency-A');
  const controller = guard.beginPoll('emergency-A');
  assert.ok(controller);

  guard.setActiveEmergencyId(null);

  assert.equal(controller.signal.aborted, true);
  assert.equal(guard.isResponseCurrent('emergency-A'), false);
});

test('AbortError is recognized without treating it as a network failure', () => {
  assert.equal(isAbortError(new DOMException('Aborted', 'AbortError')), true);
  assert.equal(isAbortError(new Error('Network failure')), false);
});
