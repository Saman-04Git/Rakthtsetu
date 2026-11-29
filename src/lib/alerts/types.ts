import type { RequestStatus, BloodGroup, ComponentType } from '@/lib/engine/compatibility';
import type {
  EmergencyAlertEventType,
  EmergencyAlertRecipientRole,
  EmergencyAlertResolutionReason,
  EmergencyAlertStatus,
} from '@/lib/engine/emergency-alert-policy';

export interface EmergencyAlertItem {
  id: string;
  eventId: string;
  emergencyId: string;
  eventType: EmergencyAlertEventType;
  recipientUserId: string;
  recipientRole: EmergencyAlertRecipientRole;
  severity: 'CRITICAL';
  priority: number;
  status: EmergencyAlertStatus;
  createdAt: string;
  acknowledgedAt?: string;
  resolvedAt?: string;
  resolutionReason?: EmergencyAlertResolutionReason;
  emergency: {
    requestDisplayId: string;
    bloodGroup: BloodGroup;
    component: ComponentType;
    requiredUnits: number;
    hospitalName: string;
    city: string;
    status: RequestStatus;
  };
}
