import mongoose, { Document, Model, Schema } from 'mongoose';
import { EMERGENCY_ALERT_EVENT_TYPES } from '@/lib/alerts/event-types';

const RECIPIENT_ROLES = ['DONOR', 'HOSPITAL', 'BLOOD_BANK', 'ADMIN'] as const;
const OUTBOX_STATUSES = [
  'PENDING',
  'PROCESSING',
  'RETRY',
  'DELIVERED',
  'SUPPRESSED',
  'DEAD',
] as const;
const FAILURE_CODES = [
  'DELIVERY_ERROR',
  'RETRY_LIMIT',
  'EMERGENCY_MISSING',
  'EMERGENCY_TERMINAL',
  'EMERGENCY_EXPIRED',
  'NO_OUTSTANDING_UNITS',
  'RECIPIENT_INELIGIBLE',
  'ALERT_RESOLVED',
] as const;

export interface IEmergencyAlertOutbox extends Document {
  idempotencyKey: string;
  eventId: string;
  emergencyId: mongoose.Types.ObjectId;
  eventType: (typeof EMERGENCY_ALERT_EVENT_TYPES)[number];
  revision: number;
  recipientUserId: mongoose.Types.ObjectId;
  recipientRole: (typeof RECIPIENT_ROLES)[number];
  status: (typeof OUTBOX_STATUSES)[number];
  attempts: number;
  availableAt: Date;
  leaseToken?: string;
  leaseUntil?: Date;
  lastFailureCode?: (typeof FAILURE_CODES)[number];
  deliveredAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const EmergencyAlertOutboxSchema = new Schema<IEmergencyAlertOutbox>(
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
    status: { type: String, enum: OUTBOX_STATUSES, default: 'PENDING', required: true },
    attempts: { type: Number, min: 0, default: 0, required: true },
    availableAt: { type: Date, default: Date.now, required: true },
    leaseToken: { type: String },
    leaseUntil: { type: Date },
    lastFailureCode: { type: String, enum: FAILURE_CODES },
    deliveredAt: { type: Date },
  },
  { timestamps: true }
);

EmergencyAlertOutboxSchema.index({ status: 1, availableAt: 1, createdAt: 1 });
EmergencyAlertOutboxSchema.index({ status: 1, leaseUntil: 1, createdAt: 1 });
EmergencyAlertOutboxSchema.index({ emergencyId: 1, status: 1 });

export const EmergencyAlertOutbox: Model<IEmergencyAlertOutbox> =
  mongoose.models.EmergencyAlertOutbox ||
  mongoose.model<IEmergencyAlertOutbox>('EmergencyAlertOutbox', EmergencyAlertOutboxSchema);
