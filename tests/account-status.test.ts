import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canMaintainSession } from '../src/lib/auth/account-status.ts';

test('pending and verified accounts can maintain sessions', () => {
  assert.equal(canMaintainSession(true, 'PENDING'), true);
  assert.equal(canMaintainSession(true, 'VERIFIED'), true);
});

test('inactive, suspended, and rejected accounts cannot maintain sessions', () => {
  assert.equal(canMaintainSession(false, 'VERIFIED'), false);
  assert.equal(canMaintainSession(true, 'SUSPENDED'), false);
  assert.equal(canMaintainSession(true, 'REJECTED'), false);
});
