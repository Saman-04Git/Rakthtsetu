export const EMERGENCY_ALERT_EVENT_TYPES = [
  'CRITICAL_CREATED',
  'ESCALATED',
  'NO_RESOURCES',
] as const;

export type EmergencyAlertEventType = (typeof EMERGENCY_ALERT_EVENT_TYPES)[number];
