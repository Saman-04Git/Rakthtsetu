import assert from 'node:assert/strict';
import { test } from 'node:test';
import { requestLogout } from '../src/lib/auth/logout-client.ts';

test('logout revocation failure is reported and is not treated as success', async () => {
  const result = await requestLogout(async () =>
    new Response(
      JSON.stringify({
        success: false,
        message: 'Unable to securely sign out right now. Please retry.',
      }),
      { status: 503 }
    )
  );

  assert.deepEqual(result, {
    success: false,
    message: 'Unable to securely sign out right now. Please retry.',
  });
});

test('logout success is reported only after the server confirms it', async () => {
  const result = await requestLogout(async () =>
    new Response(JSON.stringify({ success: true }), { status: 200 })
  );

  assert.deepEqual(result, { success: true });
});
