import {
  getEmergencyAlertResolutionReason,
  isTerminalEmergencyStatus,
  mergeEmergencyAlertStatus,
} from '@/lib/engine/emergency-alert-policy';
import type { EmergencyAlertItem } from '@/lib/alerts/types';

export type EmergencyAlertLoadStatus = 'loading' | 'ready' | 'error';

export interface EmergencyAlertClientState {
  loadStatus: EmergencyAlertLoadStatus;
  alerts: EmergencyAlertItem[];
  historyLoadStatus: EmergencyAlertLoadStatus;
  historyAlerts: EmergencyAlertItem[];
  pendingAcknowledgementIds: string[];
  acknowledgementErrors: Record<string, string>;
  loadError: string | null;
  historyLoadError: string | null;
}

export interface EmergencyAlertApi {
  list(): Promise<EmergencyAlertItem[]>;
  listHistory(): Promise<EmergencyAlertItem[]>;
  acknowledge(alertId: string): Promise<EmergencyAlertItem>;
}

export type EmergencyAlertCenterPresentation = 'loading' | 'error' | 'empty' | 'content';

const INITIAL_STATE: EmergencyAlertClientState = {
  loadStatus: 'loading',
  alerts: [],
  historyLoadStatus: 'loading',
  historyAlerts: [],
  pendingAcknowledgementIds: [],
  acknowledgementErrors: {},
  loadError: null,
  historyLoadError: null,
};

export function getEmergencyAlertCenterPresentation(
  state: EmergencyAlertClientState
): EmergencyAlertCenterPresentation {
  const hasAlerts = state.alerts.length > 0 || state.historyAlerts.length > 0;
  if (
    !hasAlerts &&
    state.loadStatus === 'loading' &&
    state.historyLoadStatus === 'loading'
  ) return 'loading';
  if (
    !hasAlerts &&
    state.loadStatus === 'error' &&
    state.historyLoadStatus !== 'loading'
  ) return 'error';
  if (!hasAlerts) return 'empty';
  return 'content';
}

export function normalizeEmergencyAlert(alert: EmergencyAlertItem): EmergencyAlertItem {
  const resolutionReason = getEmergencyAlertResolutionReason(alert.emergency.status);
  if (!resolutionReason) return alert;

  return {
    ...alert,
    status: 'RESOLVED',
    resolutionReason: alert.resolutionReason || resolutionReason,
  };
}

export function reconcileEmergencyAlerts(
  currentAlerts: EmergencyAlertItem[],
  serverAlerts: EmergencyAlertItem[],
  pendingAcknowledgementIds: string[] = []
): EmergencyAlertItem[] {
  const currentById = new Map(currentAlerts.map((alert) => [alert.id, alert]));
  const pendingIds = new Set(pendingAcknowledgementIds);
  const reconciled = new Map<string, EmergencyAlertItem>();

  for (const rawServerAlert of serverAlerts) {
    const serverAlert = normalizeEmergencyAlert(rawServerAlert);
    const current = currentById.get(serverAlert.id);
    if (!current) {
      reconciled.set(serverAlert.id, serverAlert);
      continue;
    }

    const status = mergeEmergencyAlertStatus(current.status, serverAlert.status);
    reconciled.set(serverAlert.id, {
      ...current,
      ...serverAlert,
      status,
      acknowledgedAt: serverAlert.acknowledgedAt || current.acknowledgedAt,
      resolvedAt: serverAlert.resolvedAt || current.resolvedAt,
      resolutionReason: serverAlert.resolutionReason || current.resolutionReason,
    });
  }

  for (const current of currentAlerts) {
    if (pendingIds.has(current.id) && !reconciled.has(current.id)) {
      reconciled.set(current.id, current);
    }
  }

  return [...reconciled.values()].sort(
    (a, b) => b.priority - a.priority || b.createdAt.localeCompare(a.createdAt)
  );
}

export function groupEmergencyAlerts(alerts: EmergencyAlertItem[]) {
  const active: EmergencyAlertItem[] = [];
  const acknowledged: EmergencyAlertItem[] = [];
  const resolved: EmergencyAlertItem[] = [];

  for (const rawAlert of alerts) {
    const alert = normalizeEmergencyAlert(rawAlert);
    if (alert.status === 'RESOLVED') {
      resolved.push(alert);
    } else if (alert.status === 'ACKNOWLEDGED') {
      acknowledged.push(alert);
    } else if (!isTerminalEmergencyStatus(alert.emergency.status)) {
      active.push(alert);
    }
  }

  const history = [...resolved, ...acknowledged, ...active].sort(
    (a, b) => b.createdAt.localeCompare(a.createdAt)
  );
  return { active, acknowledged, resolved, history };
}

export function getActionableDonorCriticalAlerts(
  alerts: EmergencyAlertItem[],
  actionableEmergencyIds: Iterable<string>,
  dismissedAlertIds: Iterable<string> = []
): EmergencyAlertItem[] {
  const actionableIds = new Set(actionableEmergencyIds);
  const dismissedIds = new Set(dismissedAlertIds);
  const seenAlertIds = new Set<string>();

  return groupEmergencyAlerts(alerts).active.filter((alert) => {
    if (
      alert.recipientRole !== 'DONOR' ||
      !actionableIds.has(alert.emergencyId) ||
      dismissedIds.has(alert.id) ||
      seenAlertIds.has(alert.id)
    ) {
      return false;
    }

    seenAlertIds.add(alert.id);
    return true;
  });
}

export function getEmergencyAlertDestination(alert: EmergencyAlertItem): string {
  if (alert.recipientRole === 'DONOR') return '/donor';
  return `/emergencies/${encodeURIComponent(alert.emergencyId)}`;
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

export function createEmergencyAlertClientStore(api: EmergencyAlertApi) {
  let state = INITIAL_STATE;
  let loadRevision = 0;
  let historyRevision = 0;
  const listeners = new Set<() => void>();

  const publish = (next: EmergencyAlertClientState) => {
    state = next;
    listeners.forEach((listener) => listener());
  };

  const removePendingAcknowledgement = (ids: string[], alertId: string) =>
    ids.filter((id) => id !== alertId);

  const loadAlerts = async (): Promise<void> => {
    const revision = ++loadRevision;
    publish({ ...state, loadStatus: 'loading', loadError: null });
    try {
      const serverAlerts = await api.list();
      if (revision !== loadRevision) return;
      publish({
        ...state,
        loadStatus: 'ready',
        alerts: reconcileEmergencyAlerts(
          state.alerts,
          serverAlerts,
          state.pendingAcknowledgementIds
        ),
        loadError: null,
      });
    } catch (error) {
      if (revision !== loadRevision) return;
      publish({
        ...state,
        loadStatus: 'error',
        loadError: errorMessage(error, 'Unable to load emergency alerts.'),
      });
    }
  };

  const loadHistory = async (): Promise<void> => {
    const revision = ++historyRevision;
    publish({
      ...state,
      historyLoadStatus: 'loading',
      historyLoadError: null,
    });
    try {
      const historyAlerts = await api.listHistory();
      if (revision !== historyRevision) return;
      const normalizedAlerts = historyAlerts.map(normalizeEmergencyAlert);
      if (normalizedAlerts.some((alert) => alert.status !== 'RESOLVED')) {
        throw new Error('The server returned a non-resolved alert in history.');
      }
      publish({
        ...state,
        historyLoadStatus: 'ready',
        historyAlerts: normalizedAlerts,
        historyLoadError: null,
      });
    } catch (error) {
      if (revision !== historyRevision) return;
      publish({
        ...state,
        historyLoadStatus: 'error',
        historyLoadError: errorMessage(error, 'Unable to load resolved emergency alerts.'),
      });
    }
  };

  const load = async (): Promise<void> => {
    await Promise.all([loadAlerts(), loadHistory()]);
  };

  const setOffline = (): void => {
    loadRevision += 1;
    historyRevision += 1;
    publish({
      ...state,
      loadStatus: 'error',
      loadError: 'You are offline. Showing the last received emergency alerts.',
      historyLoadStatus: 'error',
      historyLoadError: 'You are offline. Showing the last received emergency history.',
    });
  };

  const acknowledge = async (alertId: string): Promise<void> => {
    const alert = state.alerts.find((entry) => entry.id === alertId);
    if (
      !alert ||
      alert.status !== 'ACTIVE' ||
      isTerminalEmergencyStatus(alert.emergency.status) ||
      state.pendingAcknowledgementIds.includes(alertId)
    ) {
      return;
    }

    const acknowledgementErrors = { ...state.acknowledgementErrors };
    delete acknowledgementErrors[alertId];
    publish({
      ...state,
      acknowledgementErrors,
      pendingAcknowledgementIds: [...state.pendingAcknowledgementIds, alertId],
    });

    try {
      const savedAlert = normalizeEmergencyAlert(await api.acknowledge(alertId));
      if (savedAlert.id !== alertId) {
        throw new Error('The server returned a different alert.');
      }
      if (savedAlert.status !== 'ACKNOWLEDGED' && savedAlert.status !== 'RESOLVED') {
        throw new Error('The server did not confirm the acknowledgment.');
      }

      publish({
        ...state,
        alerts: reconcileEmergencyAlerts(state.alerts, [...state.alerts, savedAlert]),
        pendingAcknowledgementIds: removePendingAcknowledgement(
          state.pendingAcknowledgementIds,
          alertId
        ),
        acknowledgementErrors: { ...state.acknowledgementErrors },
      });
    } catch (error) {
      publish({
        ...state,
        pendingAcknowledgementIds: removePendingAcknowledgement(
          state.pendingAcknowledgementIds,
          alertId
        ),
        acknowledgementErrors: {
          ...state.acknowledgementErrors,
          [alertId]: errorMessage(error, 'Acknowledgment was not saved.'),
        },
      });
    }
  };

  return {
    getSnapshot: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    loadAlerts,
    load,
    loadHistory,
    setOffline,
    acknowledge,
    retryAcknowledgement: acknowledge,
  };
}
