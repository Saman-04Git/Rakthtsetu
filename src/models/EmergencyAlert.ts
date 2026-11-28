import mongoose, { Document, Model, Schema } from 'mongoose';
import { EMERGENCY_ALERT_EVENT_TYPES } from '@/lib/alerts/event-types';

const RECIPIENT_ROLES = ['DONOR', 'HOSPITAL', 'BLOOD_BANK', 'ADMIN'] as const;
const ALERT_STATUSES = ['ACTIVE', 'ACKNOWLEDGED', 'RESOLVED'] as const;
const RESOLUTION_REASONS = ['CANCELLED', 'FULFILLED', 'EXPIRED'] as const;
const REQUEST_STATUSES = [
  'DRAFT',
  'CREATED',
  'MATCHING',
  'RESOURCES_NOTIFIED',
  'RESPONSES_RECEIVED',
  'RESOURCE_SELECTED',
  'RESERVED',
  'PROCESSING',
  'IN_TRANSIT',
  'FULFILLED',
  'CANCELLED',
  'EXPIRED',
  'ESCALATED',
] as const;
const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'] as const;

export interface IEmergencyAlert extends Document {
  idempotencyKey: string;
  eventId: string;
  emergencyId: mongoose.Types.ObjectId;
  eventType: (typeof EMERGENCY_ALERT_EVENT_TYPES)[number];
  revision: number;
  recipientUserId: mongoose.Types.ObjectId;
  recipientRole: (typeof RECIPIENT_ROLES)[number];
  severity: 'CRITICAL';
  priority: number;
  status: (typeof ALERT_STATUSES)[number];
  createdAt: Date;
  acknowledgedAt?: Date;
  resolvedAt?: Date;
  resolutionReason?: (typeof RESOLUTION_REASONS)[number];
  emergency: {
    requestDisplayId: string;
    bloodGroup: (typeof BLOOD_GROUPS)[number];
    requiredUnits: number;
    hospitalName: string;
    city: string;
    status: (typeof REQUEST_STATUSES)[number];
  };
}

const EmergencyAlertSchema = new Schema<IEmergencyAlert>(
  {
    idempotencyKey: { type: String, required: true, unique: true },
    eventId: { type: String, required: true },
    emergencyId: {
      type: Schema.Types.ObjectId,
      ref: 'EmergencyRequest',
      required: true,
    },
    eventType: { type: String, enum: EMERGENCY_ALERT_EVENT_TYPES, required: true },
    revision: { type: Number, required: true, min: 0 },
    recipientUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    recipientRole: { type: String, enum: RECIPIENT_ROLES, required: true },
    severity: { type: String, enum: ['CRITICAL'], required: true },
    priority: { type: Number, required: true, min: 0, max: 100 },
    status: { type: String, enum: ALERT_STATUSES, default: 'ACTIVE', required: true },
    acknowledgedAt: { type: Date },
    resolvedAt: { type: Date },
    resolutionReason: { type: String, enum: RESOLUTION_REASONS },
    emergency: {
      _id: false,
      requestDisplayId: { type: String, required: true },
      bloodGroup: { type: String, enum: BLOOD_GROUPS, required: true },
      requiredUnits: { type: Number, required: true, min: 1 },
      hospitalName: { type: String, required: true },
      city: { type: String, required: true },
      status: { type: String, enum: REQUEST_STATUSES, required: true },
    },
  },
  { timestamps: true }
);

EmergencyAlertSchema.index({ recipientUserId: 1, status: 1, priority: -1, createdAt: -1 });
EmergencyAlertSchema.index({ emergencyId: 1, status: 1 });

export const EmergencyAlert: Model<IEmergencyAlert> =
  mongoose.models.EmergencyAlert ||
  mongoose.model<IEmergencyAlert>('EmergencyAlert', EmergencyAlertSchema);
