import assert from 'node:assert/strict';
import { test } from 'node:test';
import { requestSessionRefresh } from '../src/lib/auth/refresh-client.ts';
import { computeRefreshFamilyExpiry } from '../src/lib/auth/refresh-family.ts';
import {
  RefreshLockStore,
  withIndexedDbRefreshLock,
} from '../src/lib/auth/refresh-lock.ts';
import { RefreshLockManager } from '../src/lib/auth/refresh-client.ts';

const DAY_MS = 24 * 60 * 60 * 1000;
const testLockManager: RefreshLockManager = {
  request: async (_name, callback) => callback(),
};

test('refresh-family expiry slides by seven days while below the absolute limit', () => {
  const createdAt = new Date('2026-01-01T00:00:00.000Z');
  const now = new Date(createdAt.getTime() + 10 * DAY_MS);

  assert.equal(
    computeRefreshFamilyExpiry(now, createdAt)?.getTime(),
    now.getTime() + 7 * DAY_MS
  );
});

test('refresh-family expiry is capped at thirty days from creation', () => {
  const createdAt = new Date('2026-01-01T00:00:00.000Z');
  const now = new Date(createdAt.getTime() + 27 * DAY_MS);

  assert.equal(
    computeRefreshFamilyExpiry(now, createdAt)?.getTime(),
    createdAt.getTime() + 30 * DAY_MS
  );
});

test('an absolute-expired refresh family cannot receive another expiry', () => {
  const createdAt = new Date('2026-01-01T00:00:00.000Z');
  const now = new Date(createdAt.getTime() + 30 * DAY_MS);

  assert.equal(computeRefreshFamilyExpiry(now, createdAt), null);
  assert.equal(
    computeRefreshFamilyExpiry(new Date(now.getTime() - 500), createdAt),
    null
  );
});

test('concurrent client refresh calls share one request', async () => {
  let requestCount = 0;
  const fetcher: typeof fetch = async () => {
    requestCount += 1;
    await new Promise((resolve) => setTimeout(resolve, 10));
    return new Response(JSON.stringify({ success: true }), { status: 200 });
  };

  const first = requestSessionRefresh(fetcher, testLockManager);
  const second = requestSessionRefresh(fetcher, testLockManager);

  assert.strictEqual(first, second);
  assert.deepEqual(await Promise.all([first, second]), ['refreshed', 'refreshed']);
  assert.equal(requestCount, 1);
});

test('IndexedDB fallback serializes refresh work across tab coordinators', async () => {
  let ownerId: string | null = null;
  let expiresAt = 0;
  const store: RefreshLockStore = {
    async tryAcquire(owner, expiry) {
      if (ownerId && expiresAt > Date.now() && ownerId !== owner) return false;
      ownerId = owner;
      expiresAt = expiry;
      return true;
    },
    async renew(owner, expiry) {
      if (ownerId !== owner) return false;
      expiresAt = expiry;
      return true;
    },
    async release(owner) {
      if (ownerId === owner) ownerId = null;
    },
    close() {},
  };
  let activeOperations = 0;
  let maximumActiveOperations = 0;

  const operation = async () => {
    activeOperations += 1;
    maximumActiveOperations = Math.max(
      maximumActiveOperations,
      activeOperations
    );
    await new Promise((resolve) => setTimeout(resolve, 10));
    activeOperations -= 1;
    return 'done';
  };
  const storeFactory = async () => store;

  assert.deepEqual(
    await Promise.all([
      withIndexedDbRefreshLock(operation, storeFactory),
      withIndexedDbRefreshLock(operation, storeFactory),
    ]),
    ['done', 'done']
  );
  assert.equal(maximumActiveOperations, 1);
});

test('IndexedDB fallback fails closed when cross-tab storage is unavailable', async () => {
  let operationCalled = false;

  await assert.rejects(
    withIndexedDbRefreshLock(
      async () => {
        operationCalled = true;
      },
      async () => {
        throw new Error('IndexedDB unavailable');
      }
    ),
    /IndexedDB unavailable/
  );
  assert.equal(operationCalled, false);
});

test('unauthorized refresh is terminal and does not retry', async () => {
  let requestCount = 0;
  const outcome = await requestSessionRefresh(
    async () => {
      requestCount += 1;
      return new Response(null, { status: 401 });
    },
    testLockManager
  );

  assert.equal(outcome, 'unauthorized');
  assert.equal(requestCount, 1);
});

test('temporary refresh failures are reported without an immediate retry loop', async () => {
  let requestCount = 0;
  const outcome = await requestSessionRefresh(
    async () => {
      requestCount += 1;
      return new Response(null, { status: 503 });
    },
    testLockManager
  );

  assert.equal(outcome, 'unavailable');
  assert.equal(requestCount, 1);
});
