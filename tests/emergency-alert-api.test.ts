import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createEmergencyAlertApi,
  getEmergencyAlertSessionKey,
} from '../src/lib/alerts/api.ts';
import type { EmergencyAlertItem } from '../src/lib/alerts/types.ts';
import type { UserRole } from '../src/types/index.ts';

const roles: UserRole[] = ['DONOR', 'HOSPITAL', 'BLOOD_BANK', 'ADMIN'];

function alert(
  userId: string,
  role: UserRole,
  id: string,
  status: EmergencyAlertItem['status'] = 'ACTIVE'
): EmergencyAlertItem {
  return {
    id,
    eventId: `event-${id}`,
    emergencyId: `emergency-${id}`,
    eventType: 'CRITICAL_CREATED',
    recipientUserId: userId,
    recipientRole: role,
    severity: 'CRITICAL',
    priority: 100,
    status,
    createdAt: '2026-11-27T00:00:00.000Z',
    emergency: {
      requestDisplayId: `RS-${id}`,
      bloodGroup: 'A+',
      component: 'PRBC',
      requiredUnits: 2,
      hospitalName: 'Synthetic Hospital',
      city: 'Test City',
      status: 'RESOURCES_NOTIFIED',
    },
  };
}

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

test('session scope changes on logout identity and role changes', () => {
  const keys = new Set(roles.map((role) => getEmergencyAlertSessionKey('user-1', role)));
  assert.equal(keys.size, roles.length);
  assert.notEqual(
    getEmergencyAlertSessionKey('user-1', 'DONOR'),
    getEmergencyAlertSessionKey('user-2', 'DONOR')
  );
});

test('same-origin API listing and acknowledgment are scoped for all four roles', async () => {
  for (const role of roles) {
    const userId = `user-${role.toLowerCase()}`;
    const calls: Array<{ input: RequestInfo | URL; init?: RequestInit }> = [];
    const fetcher: typeof fetch = async (input, init) => {
      calls.push({ input, init });
      if (String(input) === '/api/emergency-alerts/history') {
        return jsonResponse({
          success: true,
          data: [
            alert(userId, role, `resolved-${role}`, 'RESOLVED'),
            alert(userId, role === 'DONOR' ? 'HOSPITAL' : 'DONOR', 'other-role', 'RESOLVED'),
          ],
        });
      }
      if (init?.method === 'POST') {
        return jsonResponse({
          success: true,
          data: alert(userId, role, `for-${role}`, 'ACKNOWLEDGED'),
        });
      }
      return jsonResponse({
        success: true,
        data: [
          alert(userId, role, `for-${role}`),
          alert(userId, role === 'DONOR' ? 'HOSPITAL' : 'DONOR', 'other-role'),
        ],
      });
    };
    const api = createEmergencyAlertApi(userId, role, fetcher);

    const listedAlerts = await api.list();
    assert.deepEqual(listedAlerts.map((entry) => entry.id), [`for-${role}`]);
    assert.equal(listedAlerts[0].emergency.component, 'PRBC');
    assert.deepEqual(calls[0], {
      input: '/api/emergency-alerts',
      init: {
        method: 'GET',
        credentials: 'same-origin',
        cache: 'no-store',
      },
    });

    assert.deepEqual(
      (await api.listHistory()).map((entry) => entry.id),
      [`resolved-${role}`]
    );
    assert.equal(calls[1].input, '/api/emergency-alerts/history');
    assert.equal(calls[1].init?.credentials, 'same-origin');
    assert.equal(calls[1].init?.cache, 'no-store');

    const acknowledged = await api.acknowledge(`for-${role}`);
    assert.equal(acknowledged.status, 'ACKNOWLEDGED');
    assert.equal(acknowledged.emergency.component, 'PRBC');
    assert.equal(acknowledged.emergency.status, 'RESOURCES_NOTIFIED');
    assert.equal(calls[2].input, `/api/emergency-alerts/for-${role}/acknowledge`);
    assert.equal(calls[2].init?.method, 'POST');
    assert.equal(calls[2].init?.credentials, 'same-origin');
  }
});

test('acknowledgment rejects a response from another user or role', async () => {
  const api = createEmergencyAlertApi(
    'user-1',
    'HOSPITAL',
    async () => jsonResponse({ success: true, data: alert('user-2', 'HOSPITAL', 'alert-1') })
  );

  await assert.rejects(
    api.acknowledge('alert-1'),
    /invalid or out-of-scope alert/
  );
});

test('listing rejects an alert returned for a different user', async () => {
  const api = createEmergencyAlertApi(
    'user-1',
    'HOSPITAL',
    async () => jsonResponse({ success: true, data: [alert('user-2', 'HOSPITAL', 'alert-1')] })
  );

  await assert.rejects(api.list(), /out-of-scope alert/);
});

test('history rejects unresolved or foreign-recipient alert records', async () => {
  const api = createEmergencyAlertApi(
    'user-1',
    'HOSPITAL',
    async () =>
      jsonResponse({
        success: true,
        data: [alert('user-1', 'HOSPITAL', 'not-resolved', 'ACTIVE')],
      })
  );

  await assert.rejects(api.listHistory(), /invalid or out-of-scope alert/);
});

test('API error responses are surfaced to the caller', async () => {
  const api = createEmergencyAlertApi(
    'user-1',
    'HOSPITAL',
    async () => jsonResponse({ success: false, message: 'Session expired.' }, 401)
  );

  await assert.rejects(api.list(), /Session expired/);
});
