import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  AUTH_CHANNEL_NAME,
  subscribeToLogoutAcrossTabs,
} from '../src/lib/auth/auth-tab-sync.ts';

test('logout events are delivered to other tab listeners', async (t) => {
  if (typeof BroadcastChannel === 'undefined') {
    t.skip('BroadcastChannel is unavailable in this runtime');
    return;
  }

  let notifications = 0;
  let unsubscribe = () => {};
  const sender = new BroadcastChannel(AUTH_CHANNEL_NAME);

  try {
    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(
        () => reject(new Error('Timed out waiting for cross-tab logout')),
        2000
      );
      unsubscribe = subscribeToLogoutAcrossTabs(() => {
        notifications += 1;
        clearTimeout(timeout);
        resolve();
      });
      sender.postMessage({ type: 'logout' });
    });

    assert.equal(notifications, 1);
  } finally {
    unsubscribe();
    sender.close();
  }
});
