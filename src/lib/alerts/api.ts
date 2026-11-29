import type { UserRole } from '@/types';
import type { EmergencyAlertApi } from '@/lib/alerts/client-state';
import type { EmergencyAlertItem } from '@/lib/alerts/types';
import { BLOOD_GROUPS, COMPONENT_TYPES, REQUEST_STATUSES } from '@/lib/engine/compatibility';
import { EMERGENCY_ALERT_EVENT_TYPES } from '@/lib/alerts/event-types';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isOptionalString(value: unknown): boolean {
  return value === undefined || typeof value === 'string';
}

function isEmergencyAlertItem(value: unknown): value is EmergencyAlertItem {
  if (!isRecord(value) || !isRecord(value.emergency)) return false;
  const emergency = value.emergency;
  const validRole =
    value.recipientRole === 'DONOR' ||
    value.recipientRole === 'HOSPITAL' ||
    value.recipientRole === 'BLOOD_BANK' ||
    value.recipientRole === 'ADMIN';
  const validEventType =
    typeof value.eventType === 'string' &&
    (EMERGENCY_ALERT_EVENT_TYPES as readonly string[]).includes(value.eventType);
  const validStatus =
    value.status === 'ACTIVE' ||
    value.status === 'ACKNOWLEDGED' ||
    value.status === 'RESOLVED';
  const validResolutionReason =
    value.resolutionReason === undefined ||
    value.resolutionReason === 'CANCELLED' ||
    value.resolutionReason === 'FULFILLED' ||
    value.resolutionReason === 'EXPIRED';
  const validEmergencyStatus =
    typeof emergency.status === 'string' &&
    (REQUEST_STATUSES as readonly string[]).includes(emergency.status);
  const validBloodGroup =
    typeof emergency.bloodGroup === 'string' &&
    (BLOOD_GROUPS as readonly string[]).includes(emergency.bloodGroup);
  const validComponent =
    typeof emergency.component === 'string' &&
    (COMPONENT_TYPES as readonly string[]).includes(emergency.component);

  return (
    typeof value.id === 'string' &&
    typeof value.eventId === 'string' &&
    typeof value.emergencyId === 'string' &&
    validEventType &&
    typeof value.recipientUserId === 'string' &&
    validRole &&
    value.severity === 'CRITICAL' &&
    typeof value.priority === 'number' &&
    Number.isFinite(value.priority) &&
    validStatus &&
    typeof value.createdAt === 'string' &&
    isOptionalString(value.acknowledgedAt) &&
    isOptionalString(value.resolvedAt) &&
    validResolutionReason &&
    typeof emergency.requestDisplayId === 'string' &&
    validBloodGroup &&
    validComponent &&
    typeof emergency.requiredUnits === 'number' &&
    Number.isFinite(emergency.requiredUnits) &&
    typeof emergency.hospitalName === 'string' &&
    typeof emergency.city === 'string' &&
    validEmergencyStatus
  );
}

async function readResponse(response: Response): Promise<Record<string, unknown>> {
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new Error(`Emergency alerts API returned invalid JSON (${response.status}).`);
  }

  if (!isRecord(payload)) {
    throw new Error(`Emergency alerts API returned an invalid response (${response.status}).`);
  }
  if (!response.ok || payload.success !== true) {
    const message = typeof payload.message === 'string' ? payload.message : null;
    throw new Error(message || `Emergency alerts request failed (${response.status}).`);
  }
  return payload;
}

export function getEmergencyAlertSessionKey(userId: string, role: UserRole): string {
  return `${encodeURIComponent(userId)}:${role}`;
}

export function createEmergencyAlertApi(
  userId: string,
  role: UserRole,
  fetcher: typeof fetch = fetch
): EmergencyAlertApi {
  return {
    async list() {
      const response = await fetcher('/api/emergency-alerts', {
        method: 'GET',
        credentials: 'same-origin',
        cache: 'no-store',
      });
      const payload = await readResponse(response);
      if (!Array.isArray(payload.data)) {
        throw new Error('Emergency alerts API returned an invalid alert list.');
      }
      const alerts: EmergencyAlertItem[] = [];
      for (const alert of payload.data) {
        if (!isEmergencyAlertItem(alert) || alert.recipientUserId !== userId) {
          throw new Error('Emergency alerts API returned an invalid or out-of-scope alert.');
        }
        if (alert.recipientRole === role) {
          alerts.push(alert);
        }
      }
      return alerts;
    },
    async listHistory() {
      const response = await fetcher('/api/emergency-alerts/history', {
        method: 'GET',
        credentials: 'same-origin',
        cache: 'no-store',
      });
      const payload = await readResponse(response);
      if (!Array.isArray(payload.data)) {
        throw new Error('Emergency alert history API returned an invalid alert list.');
      }
      const alerts: EmergencyAlertItem[] = [];
      for (const alert of payload.data) {
        if (
          !isEmergencyAlertItem(alert) ||
          alert.recipientUserId !== userId ||
          alert.status !== 'RESOLVED'
        ) {
          throw new Error('Emergency alert history API returned an invalid or out-of-scope alert.');
        }
        if (alert.recipientRole === role) {
          alerts.push(alert);
        }
      }
      return alerts;
    },
    async acknowledge(alertId) {
      const response = await fetcher(
        `/api/emergency-alerts/${encodeURIComponent(alertId)}/acknowledge`,
        {
          method: 'POST',
          credentials: 'same-origin',
          cache: 'no-store',
        }
      );
      const payload = await readResponse(response);
      if (
        !isEmergencyAlertItem(payload.data) ||
        payload.data.recipientUserId !== userId ||
        payload.data.recipientRole !== role
      ) {
        throw new Error('The server returned an invalid or out-of-scope alert.');
      }
      return payload.data;
    },
  };
}
