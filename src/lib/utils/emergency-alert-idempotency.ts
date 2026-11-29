import {
  EMERGENCY_ALERT_EVENT_TYPES,
  type EmergencyAlertEventType,
} from '@/lib/alerts/event-types';

export interface EmergencyAlertIdempotencyInput {
  emergencyId: string;
  eventType: EmergencyAlertEventType;
  revision: number;
  recipientUserId: string;
}

function assertIdentifier(name: string, value: string): void {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.trim() !== value ||
    value.includes(':')
  ) {
    throw new TypeError(`${name} must be a non-empty identifier without ':'`);
  }
}

export function buildEmergencyAlertIdempotencyKey(
  input: EmergencyAlertIdempotencyInput
): string {
  assertIdentifier('emergencyId', input.emergencyId);
  assertIdentifier('recipientUserId', input.recipientUserId);

  if (!EMERGENCY_ALERT_EVENT_TYPES.includes(input.eventType)) {
    throw new TypeError('eventType is not a supported emergency alert event');
  }
  if (!Number.isSafeInteger(input.revision) || input.revision < 0) {
    throw new TypeError('revision must be a non-negative safe integer');
  }
  if (input.eventType === 'CRITICAL_CREATED' && input.revision !== 0) {
    throw new TypeError('CRITICAL_CREATED must use revision 0');
  }

  return `${input.emergencyId}:${input.eventType}:${input.revision}:${input.recipientUserId}:IN_APP`;
}
