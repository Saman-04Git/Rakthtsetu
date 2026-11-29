import {
  SEVERITY_LEVELS,
  TERMINAL_STATUSES,
  type RequestStatus,
  type SeverityLevel,
} from '@/lib/engine/compatibility';
import type { EmergencyAlertEventType } from '@/lib/alerts/event-types';
import { buildEmergencyAlertIdempotencyKey } from '@/lib/utils/emergency-alert-idempotency';

export { EMERGENCY_ALERT_EVENT_TYPES } from '@/lib/alerts/event-types';
export type { EmergencyAlertEventType } from '@/lib/alerts/event-types';
export type EmergencyAlertStatus = 'ACTIVE' | 'ACKNOWLEDGED' | 'RESOLVED';
export type EmergencyAlertResolutionReason = 'CANCELLED' | 'FULFILLED' | 'EXPIRED';
export type EmergencyAlertRecipientRole = 'DONOR' | 'HOSPITAL' | 'BLOOD_BANK' | 'ADMIN';

export type EmergencyAlertTrigger =
  | 'EMERGENCY_CREATED'
  | 'EMERGENCY_ESCALATED'
  | 'NO_SUITABLE_RESOURCES'
  | 'STATUS_UPDATED';

export interface EmergencyAlertPolicyInput {
  trigger: EmergencyAlertTrigger;
  severity: SeverityLevel;
  emergencyStatus: RequestStatus;
}

export interface EmergencyAlertEventIdentity {
  emergencyId: string;
  eventType: EmergencyAlertEventType;
  revision: number;
}

export interface EmergencyAlertRecipient {
  userId: string;
  role: EmergencyAlertRecipientRole;
}

interface RecipientCandidateBase {
  userId: string;
  isActive: boolean;
}

export type EmergencyAlertRecipientCandidate =
  | (RecipientCandidateBase & {
      role: 'DONOR';
      isVerified: boolean;
      isAvailable: boolean;
      emergencyNotificationsEnabled: boolean;
      eligibleByExistingMatchingRules: boolean;
    })
  | (RecipientCandidateBase & {
      role: 'BLOOD_BANK';
      isVerified: boolean;
      hasRequiredAvailableInventory: boolean;
      eligibleByExistingMatchingRules: boolean;
    })
  | (RecipientCandidateBase & {
      role: 'HOSPITAL';
      isAuthorized: boolean;
      ownsEmergency: boolean;
    })
  | (RecipientCandidateBase & {
      role: 'ADMIN';
      isAuthorized: boolean;
    });

const TERMINAL_RESOLUTION_REASONS: Partial<
  Record<RequestStatus, EmergencyAlertResolutionReason>
> = {
  CANCELLED: 'CANCELLED',
  FULFILLED: 'FULFILLED',
  EXPIRED: 'EXPIRED',
};

export function classifyEmergencyAlertEvent(
  input: EmergencyAlertPolicyInput
): EmergencyAlertEventType | null {
  if (
    !SEVERITY_LEVELS.includes(input.severity) ||
    TERMINAL_STATUSES.includes(input.emergencyStatus)
  ) {
    return null;
  }

  if (input.severity !== 'CRITICAL') return null;

  switch (input.trigger) {
    case 'EMERGENCY_CREATED':
      return 'CRITICAL_CREATED';
    case 'EMERGENCY_ESCALATED':
      return 'ESCALATED';
    case 'NO_SUITABLE_RESOURCES':
      return 'NO_RESOURCES';
    case 'STATUS_UPDATED':
      return null;
  }
}

export function selectEmergencyAlertRecipients(
  candidates: EmergencyAlertRecipientCandidate[]
): EmergencyAlertRecipient[] {
  const seenUserIds = new Set<string>();
  const recipients: EmergencyAlertRecipient[] = [];

  for (const candidate of candidates) {
    if (!candidate.isActive || seenUserIds.has(candidate.userId)) continue;

    let eligible = false;
    switch (candidate.role) {
      case 'DONOR':
        eligible =
          candidate.isVerified &&
          candidate.isAvailable &&
          candidate.emergencyNotificationsEnabled &&
          candidate.eligibleByExistingMatchingRules;
        break;
      case 'BLOOD_BANK':
        eligible =
          candidate.isVerified &&
          candidate.hasRequiredAvailableInventory &&
          candidate.eligibleByExistingMatchingRules;
        break;
      case 'HOSPITAL':
        eligible = candidate.isAuthorized && candidate.ownsEmergency;
        break;
      case 'ADMIN':
        eligible = candidate.isAuthorized;
        break;
    }

    if (!eligible) continue;

    seenUserIds.add(candidate.userId);
    recipients.push({ userId: candidate.userId, role: candidate.role });
  }

  return recipients;
}

export function filterPreviouslyQueuedRecipients(
  event: EmergencyAlertEventIdentity,
  recipients: EmergencyAlertRecipient[],
  existingIdempotencyKeys: Iterable<string>
): EmergencyAlertRecipient[] {
  const seenKeys = new Set(existingIdempotencyKeys);
  const freshRecipients: EmergencyAlertRecipient[] = [];

  for (const recipient of recipients) {
    const key = buildEmergencyAlertIdempotencyKey({
      emergencyId: event.emergencyId,
      eventType: event.eventType,
      revision: event.revision,
      recipientUserId: recipient.userId,
    });

    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    freshRecipients.push(recipient);
  }

  return freshRecipients;
}

const ALERT_TRANSITIONS: Record<EmergencyAlertStatus, EmergencyAlertStatus[]> = {
  ACTIVE: ['ACKNOWLEDGED', 'RESOLVED'],
  ACKNOWLEDGED: ['RESOLVED'],
  RESOLVED: [],
};

export function canTransitionEmergencyAlert(
  current: EmergencyAlertStatus,
  next: EmergencyAlertStatus
): boolean {
  return ALERT_TRANSITIONS[current].includes(next);
}

export function mergeEmergencyAlertStatus(
  current: EmergencyAlertStatus,
  incoming: EmergencyAlertStatus
): EmergencyAlertStatus {
  if (current === 'RESOLVED' || incoming === 'RESOLVED') return 'RESOLVED';
  if (current === 'ACKNOWLEDGED' || incoming === 'ACKNOWLEDGED') return 'ACKNOWLEDGED';
  return 'ACTIVE';
}

export function getEmergencyAlertResolutionReason(
  status: RequestStatus
): EmergencyAlertResolutionReason | undefined {
  return TERMINAL_RESOLUTION_REASONS[status];
}

export function isTerminalEmergencyStatus(status: RequestStatus): boolean {
  return TERMINAL_STATUSES.includes(status);
}
