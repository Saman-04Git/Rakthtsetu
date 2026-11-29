import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createEmergencyAlertClientStore,
  getEmergencyAlertDestination,
  getActionableDonorCriticalAlerts,
  getEmergencyAlertCenterPresentation,
  groupEmergencyAlerts,
  reconcileEmergencyAlerts,
  type EmergencyAlertApi,
  type EmergencyAlertClientState,
} from '../src/lib/alerts/client-state.ts';
import type { EmergencyAlertItem } from '../src/lib/alerts/types.ts';

function alert(
  id: string,
  status: EmergencyAlertItem['status'] = 'ACTIVE',
  emergencyStatus: EmergencyAlertItem['emergency']['status'] = 'RESOURCES_NOTIFIED'
): EmergencyAlertItem {
  return {
    id,
    eventId: `event-${id}`,
    emergencyId: `emergency-${id}`,
    eventType: 'CRITICAL_CREATED',
    recipientUserId: 'user-1',
    recipientRole: 'HOSPITAL',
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
      status: emergencyStatus,
    },
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

test('client store receives and displays multiple server alerts', async () => {
  const serverAlerts = [alert('1'), alert('2')];
  const api: EmergencyAlertApi = {
    list: async () => serverAlerts,
    listHistory: async () => [],
    acknowledge: async (id) => ({ ...alert(id, 'ACKNOWLEDGED'), acknowledgedAt: '2026-11-27T00:01:00.000Z' }),
  };
  const store = createEmergencyAlertClientStore(api);

  assert.equal(getEmergencyAlertCenterPresentation(store.getSnapshot()), 'loading');
  await store.load();

  assert.equal(store.getSnapshot().alerts.length, 2);
  assert.equal(getEmergencyAlertCenterPresentation(store.getSnapshot()), 'content');
  assert.equal(groupEmergencyAlerts(store.getSnapshot().alerts).active.length, 2);
});

test('dashboard alert refresh does not request emergency history', async () => {
  let historyRequests = 0;
  const api: EmergencyAlertApi = {
    list: async () => [alert('active')],
    listHistory: async () => {
      historyRequests += 1;
      return [alert('resolved', 'RESOLVED')];
    },
    acknowledge: async (id) => alert(id, 'ACKNOWLEDGED'),
  };
  const store = createEmergencyAlertClientStore(api);

  await store.loadAlerts();

  assert.equal(historyRequests, 0);
  assert.deepEqual(store.getSnapshot().alerts.map((entry) => entry.id), ['active']);
});

test('donor popup candidates are actionable, terminal-aware, dismissed and deduplicated', () => {
  const actionable = { ...alert('actionable'), recipientRole: 'DONOR' as const };
  const duplicate = { ...actionable };
  const noLongerActionable = {
    ...alert('reserved'),
    recipientRole: 'DONOR' as const,
  };
  const cancelled = {
    ...alert('cancelled', 'ACTIVE', 'CANCELLED'),
    recipientRole: 'DONOR' as const,
  };
  const expired = {
    ...alert('expired', 'ACTIVE', 'EXPIRED'),
    recipientRole: 'DONOR' as const,
  };
  const fulfilled = {
    ...alert('fulfilled', 'ACTIVE', 'FULFILLED'),
    recipientRole: 'DONOR' as const,
  };

  const candidates = getActionableDonorCriticalAlerts(
    [actionable, duplicate, noLongerActionable, cancelled, expired, fulfilled],
    [
      'emergency-actionable',
      'emergency-cancelled',
      'emergency-expired',
      'emergency-fulfilled',
    ]
  );

  assert.deepEqual(candidates.map((entry) => entry.id), ['actionable']);
  assert.deepEqual(
    getActionableDonorCriticalAlerts(
      [actionable],
      ['emergency-actionable'],
      ['actionable']
    ),
    []
  );
});

test('refresh adds newly delivered alerts without discarding existing alerts', async () => {
  let serverAlerts = [alert('1')];
  const api: EmergencyAlertApi = {
    list: async () => serverAlerts,
    listHistory: async () => [],
    acknowledge: async (id) => alert(id, 'ACKNOWLEDGED'),
  };
  const store = createEmergencyAlertClientStore(api);
  await store.load();

  serverAlerts = [alert('1'), alert('2')];
  await store.load();

  assert.deepEqual(
    store.getSnapshot().alerts.map((entry) => entry.id).sort(),
    ['1', '2']
  );
});

test('resolved history loads separately and stays out of active alert groups', async () => {
  const api: EmergencyAlertApi = {
    list: async () => [alert('active')],
    listHistory: async () => [alert('resolved', 'RESOLVED')],
    acknowledge: async (id) => alert(id, 'ACKNOWLEDGED'),
  };
  const store = createEmergencyAlertClientStore(api);
  await store.load();

  const state = store.getSnapshot();
  const groups = groupEmergencyAlerts([...state.alerts, ...state.historyAlerts]);
  assert.equal(state.historyLoadStatus, 'ready');
  assert.deepEqual(state.alerts.map((entry) => entry.id), ['active']);
  assert.deepEqual(state.historyAlerts.map((entry) => entry.id), ['resolved']);
  assert.deepEqual(groups.active.map((entry) => entry.id), ['active']);
  assert.deepEqual(groups.resolved.map((entry) => entry.id), ['resolved']);
});

test('a late response cannot restore alerts removed by a newer refresh', async () => {
  const staleResponse = deferred<EmergencyAlertItem[]>();
  let calls = 0;
  const api: EmergencyAlertApi = {
    list: () => {
      calls += 1;
      return calls === 1 ? staleResponse.promise : Promise.resolve([]);
    },
    listHistory: async () => [],
    acknowledge: async (id) => alert(id, 'ACKNOWLEDGED'),
  };
  const store = createEmergencyAlertClientStore(api);

  const staleLoad = store.load();
  await store.load();
  staleResponse.resolve([alert('stale')]);
  await staleLoad;

  assert.deepEqual(store.getSnapshot().alerts, []);
  assert.equal(store.getSnapshot().loadStatus, 'ready');
});

test('a late history response cannot restore resolved alerts removed by a newer refresh', async () => {
  const staleResponse = deferred<EmergencyAlertItem[]>();
  let calls = 0;
  const api: EmergencyAlertApi = {
    list: async () => [],
    listHistory: () => {
      calls += 1;
      return calls === 1 ? staleResponse.promise : Promise.resolve([]);
    },
    acknowledge: async (id) => alert(id, 'ACKNOWLEDGED'),
  };
  const store = createEmergencyAlertClientStore(api);

  const staleLoad = store.load();
  await store.load();
  staleResponse.resolve([alert('stale-resolved', 'RESOLVED')]);
  await staleLoad;

  assert.deepEqual(store.getSnapshot().historyAlerts, []);
  assert.equal(store.getSnapshot().historyLoadStatus, 'ready');
});

test('acknowledgment is pending until the server confirms it', async () => {
  const response = deferred<EmergencyAlertItem>();
  const api: EmergencyAlertApi = {
    list: async () => [alert('1'), alert('2')],
    listHistory: async () => [],
    acknowledge: async () => response.promise,
  };
  const store = createEmergencyAlertClientStore(api);
  await store.load();

  const pending = store.acknowledge('1');
  assert.equal(store.getSnapshot().alerts[0].status, 'ACTIVE');
  assert.deepEqual(store.getSnapshot().pendingAcknowledgementIds, ['1']);

  response.resolve({
    ...alert('1', 'ACKNOWLEDGED'),
    acknowledgedAt: '2026-11-27T00:01:00.000Z',
  });
  await pending;

  assert.equal(store.getSnapshot().alerts[0].status, 'ACKNOWLEDGED');
  assert.equal(store.getSnapshot().alerts[0].emergency.status, 'RESOURCES_NOTIFIED');
  assert.equal(store.getSnapshot().alerts.length, 2);
  assert.equal(store.getSnapshot().alerts.find((entry) => entry.id === '2')?.status, 'ACTIVE');
  assert.deepEqual(store.getSnapshot().pendingAcknowledgementIds, []);
});

test('failed acknowledgment remains active and can be retried', async () => {
  let attempts = 0;
  const api: EmergencyAlertApi = {
    list: async () => [alert('1')],
    listHistory: async () => [],
    acknowledge: async (id) => {
      attempts += 1;
      if (attempts === 1) throw new Error('Synthetic network failure');
      return { ...alert(id, 'ACKNOWLEDGED'), acknowledgedAt: '2026-11-27T00:01:00.000Z' };
    },
  };
  const store = createEmergencyAlertClientStore(api);
  await store.load();

  await store.acknowledge('1');
  assert.equal(store.getSnapshot().alerts[0].status, 'ACTIVE');
  assert.equal(store.getSnapshot().acknowledgementErrors['1'], 'Synthetic network failure');

  await store.retryAcknowledgement('1');
  assert.equal(store.getSnapshot().alerts[0].status, 'ACKNOWLEDGED');
  assert.equal(store.getSnapshot().acknowledgementErrors['1'], undefined);
});

test('concurrent acknowledgment failures survive another alert succeeding', async () => {
  const first = deferred<EmergencyAlertItem>();
  const second = deferred<EmergencyAlertItem>();
  const api: EmergencyAlertApi = {
    list: async () => [alert('1'), alert('2')],
    listHistory: async () => [],
    acknowledge: (id) => (id === '1' ? first.promise : second.promise),
  };
  const store = createEmergencyAlertClientStore(api);
  await store.load();

  const firstAcknowledgment = store.acknowledge('1');
  const secondAcknowledgment = store.acknowledge('2');
  second.reject(new Error('Second acknowledgment failed'));
  await secondAcknowledgment;
  first.resolve({ ...alert('1', 'ACKNOWLEDGED'), acknowledgedAt: '2026-11-27T00:01:00.000Z' });
  await firstAcknowledgment;

  assert.equal(store.getSnapshot().alerts.find((entry) => entry.id === '1')?.status, 'ACKNOWLEDGED');
  assert.equal(
    store.getSnapshot().acknowledgementErrors['2'],
    'Second acknowledgment failed'
  );
});

test('server reconciliation resolves terminal emergencies and never reactivates resolved alerts', async () => {
  const api: EmergencyAlertApi = {
    list: async () => [alert('1', 'ACTIVE', 'FULFILLED')],
    listHistory: async () => [],
    acknowledge: async (id) => alert(id, 'ACTIVE'),
  };
  const store = createEmergencyAlertClientStore(api);
  await store.load();
  assert.equal(store.getSnapshot().alerts[0].status, 'RESOLVED');
  assert.deepEqual(groupEmergencyAlerts(store.getSnapshot().alerts).active, []);
  assert.equal(groupEmergencyAlerts(store.getSnapshot().alerts).resolved.length, 1);

  const serverSaysActive = alert('1', 'ACTIVE');
  const reconciled = reconcileEmergencyAlerts(
    store.getSnapshot().alerts,
    [serverSaysActive]
  );
  assert.equal(reconciled[0].status, 'RESOLVED');
});

test('offline state retains received alerts and exposes a retryable error', async () => {
  const api: EmergencyAlertApi = {
    list: async () => [alert('cached')],
    listHistory: async () => [],
    acknowledge: async (id) => alert(id, 'ACKNOWLEDGED'),
  };
  const store = createEmergencyAlertClientStore(api);
  await store.load();

  store.setOffline();

  assert.equal(store.getSnapshot().loadStatus, 'error');
  assert.match(store.getSnapshot().loadError || '', /offline/i);
  assert.equal(store.getSnapshot().historyLoadStatus, 'error');
  assert.match(store.getSnapshot().historyLoadError || '', /offline/i);
  assert.deepEqual(store.getSnapshot().alerts.map((entry) => entry.id), ['cached']);
  assert.equal(getEmergencyAlertCenterPresentation(store.getSnapshot()), 'content');
});

test('load failures expose an error presentation and remain retryable', async () => {
  let attempts = 0;
  const api: EmergencyAlertApi = {
    list: async () => {
      attempts += 1;
      if (attempts === 1) throw new Error('Synthetic unavailable response');
      return [];
    },
    listHistory: async () => [],
    acknowledge: async (id) => alert(id, 'ACKNOWLEDGED'),
  };
  const store = createEmergencyAlertClientStore(api);

  await store.load();
  assert.equal(getEmergencyAlertCenterPresentation(store.getSnapshot()), 'error');
  assert.equal(store.getSnapshot().loadError, 'Synthetic unavailable response');

  await store.load();
  assert.equal(getEmergencyAlertCenterPresentation(store.getSnapshot()), 'empty');
  assert.equal(store.getSnapshot().loadError, null);
});

test('status groups retain acknowledged and resolved history separately', () => {
  const groups = groupEmergencyAlerts([
    alert('active'),
    alert('acknowledged', 'ACKNOWLEDGED'),
    alert('resolved', 'RESOLVED'),
  ]);

  assert.equal(groups.active.length, 1);
  assert.equal(groups.acknowledged.length, 1);
  assert.equal(groups.resolved.length, 1);
  assert.equal(groups.history.length, 3);
});

test('presentation selector handles empty and stale-error states', () => {
  const emptyState: EmergencyAlertClientState = {
    loadStatus: 'ready',
    alerts: [],
    historyLoadStatus: 'ready',
    historyAlerts: [],
    pendingAcknowledgementIds: [],
    acknowledgementErrors: {},
    loadError: null,
    historyLoadError: null,
  };
  assert.equal(getEmergencyAlertCenterPresentation(emptyState), 'empty');

  assert.equal(
    getEmergencyAlertCenterPresentation({
      ...emptyState,
      loadStatus: 'error',
      alerts: [alert('cached')],
      loadError: 'Synthetic network failure',
    }),
    'content'
  );
});

test('donors navigate to their dashboard while other roles use authorized emergency details', () => {
  const donorAlert = { ...alert('donor'), recipientRole: 'DONOR' as const };
  assert.equal(getEmergencyAlertDestination(donorAlert), '/donor');

  for (const role of ['HOSPITAL', 'BLOOD_BANK', 'ADMIN'] as const) {
    const roleAlert = { ...alert(role), recipientRole: role };
    assert.equal(
      getEmergencyAlertDestination(roleAlert),
      `/emergencies/${encodeURIComponent(roleAlert.emergencyId)}`
    );
  }
});
