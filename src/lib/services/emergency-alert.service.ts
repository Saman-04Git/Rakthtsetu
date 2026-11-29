import { randomUUID } from 'node:crypto';
import mongoose, { ClientSession, Types } from 'mongoose';
import {
  classifyEmergencyAlertEvent,
  filterPreviouslyQueuedRecipients,
  getEmergencyAlertResolutionReason,
  isTerminalEmergencyStatus,
  selectEmergencyAlertRecipients,
  type EmergencyAlertRecipientCandidate,
  type EmergencyAlertTrigger,
} from '@/lib/engine/emergency-alert-policy';
import { buildEmergencyAlertIdempotencyKey } from '@/lib/utils/emergency-alert-idempotency';
import { getCompatibleDonorGroups, type RequestStatus } from '@/lib/engine/compatibility';
import { getCompatibleAvailableUnits } from '@/lib/engine/inventory-policy';
import { connectToDatabase } from '@/lib/db/mongodb';
import { BloodBank } from '@/models/BloodBank';
import { Donor } from '@/models/Donor';
import { EmergencyAlert } from '@/models/EmergencyAlert';
import { EmergencyAlertOutbox } from '@/models/EmergencyAlertOutbox';
import { EmergencyRequest } from '@/models/EmergencyRequest';
import { Hospital } from '@/models/Hospital';
import { Inventory } from '@/models/Inventory';
import { Match } from '@/models/Match';
import { Notification } from '@/models/Notification';
import { Reservation } from '@/models/Reservation';
import { User } from '@/models/User';
import type { EmergencyAlertItem } from '@/lib/alerts/types';

const LEASE_MS = 30_000;
const MAX_ATTEMPTS = 5;
const MAX_BACKOFF_MS = 60 * 60 * 1000;

function attachSession<T extends mongoose.Query<unknown, unknown>>(
  query: T,
  session?: ClientSession
): T {
  if (session) query.session(session);
  return query;
}

async function findEligibleCandidates(
  emergency: InstanceType<typeof EmergencyRequest>,
  session?: ClientSession
): Promise<EmergencyAlertRecipientCandidate[]> {
  const candidates: EmergencyAlertRecipientCandidate[] = [];
  const requestId = emergency._id;
  const hospitalQuery = Hospital.findOne({
    _id: emergency.hospitalId,
    userId: emergency.createdBy,
  });
  const hospital = await attachSession(hospitalQuery, session).lean();

  if (hospital) {
    const user = await attachSession(
      User.findOne({ _id: hospital.userId, role: 'HOSPITAL' }).select(
        '_id isActive verificationStatus'
      ),
      session
    ).lean();
    if (user) {
      candidates.push({
        userId: user._id.toString(),
        role: 'HOSPITAL',
        isActive: user.isActive,
        isAuthorized: user.isActive && user.verificationStatus === 'VERIFIED',
        ownsEmergency: true,
      });
    }
  }

  const adminQuery = User.find({ role: 'ADMIN' }).select(
    '_id isActive verificationStatus'
  );
  const admins = await attachSession(adminQuery, session).lean();
  candidates.push(
    ...admins.map((admin) => ({
      userId: admin._id.toString(),
      role: 'ADMIN' as const,
      isActive: admin.isActive,
      isAuthorized: admin.isActive && admin.verificationStatus === 'VERIFIED',
    }))
  );

  const matchQuery = Match.find({
    emergencyRequestId: requestId,
    status: { $in: ['PENDING', 'NOTIFIED', 'ACCEPTED', 'RESERVED'] },
  });
  const matches = await attachSession(matchQuery, session).lean();
  const compatibleGroups = getCompatibleDonorGroups(
    emergency.bloodGroup,
    emergency.component
  );
  const outstandingUnits = Math.max(0, emergency.quantity - emergency.quantityFulfilled);

  for (const match of matches) {
    const user = await attachSession(
      User.findOne({ _id: match.resourceUserId, role: match.resourceType === 'DONOR' ? 'DONOR' : 'BLOOD_BANK' })
        .select('_id isActive verificationStatus'),
      session
    ).lean();
    if (!user) continue;

    if (match.resourceType === 'DONOR') {
      const donor = await attachSession(
        Donor.findOne({
          _id: match.resourceId,
          userId: match.resourceUserId,
          bloodGroup: { $in: compatibleGroups },
        }).select('availabilityStatus isAvailable availabilityRadius emergencyNotificationsEnabled'),
        session
      ).lean();
      const activeReservationQuery = Reservation.exists({
        donorId: match.resourceId,
        status: 'ACTIVE',
      });
      const activeReservation = await attachSession(activeReservationQuery, session);
      candidates.push({
        userId: user._id.toString(),
        role: 'DONOR',
        isActive: user.isActive,
        isVerified: user.verificationStatus === 'VERIFIED',
        isAvailable: Boolean(
          donor &&
          donor.availabilityStatus === 'AVAILABLE' &&
          donor.isAvailable &&
          match.distanceKm <= emergency.searchRadiusKm &&
          match.distanceKm <= donor.availabilityRadius &&
          !activeReservation
        ),
        emergencyNotificationsEnabled: donor?.emergencyNotificationsEnabled === true,
        eligibleByExistingMatchingRules: Boolean(donor && match.distanceKm <= emergency.searchRadiusKm),
      });
      continue;
    }

    const bloodBank = await attachSession(
      BloodBank.findOne({ _id: match.resourceId, userId: match.resourceUserId }).select(
        'isOpen operationalStatus componentCapabilities'
      ),
      session
    ).lean();
    const stockQuery = Inventory.find({
      bloodBankId: match.resourceId,
      bloodGroup: { $in: compatibleGroups },
      component: emergency.component,
      availableUnits: { $gt: 0 },
      operationallyUnavailable: { $ne: true },
      status: { $in: ['AVAILABLE', 'RESERVED'] },
    });
    const stock = await attachSession(stockQuery, session).lean();
    const hasRequiredAvailableInventory =
      outstandingUnits > 0 &&
      getCompatibleAvailableUnits(stock, compatibleGroups, emergency.component) >= outstandingUnits;
    candidates.push({
      userId: user._id.toString(),
      role: 'BLOOD_BANK',
      isActive: user.isActive,
      isVerified: user.verificationStatus === 'VERIFIED',
      hasRequiredAvailableInventory,
      eligibleByExistingMatchingRules: Boolean(
        bloodBank &&
        bloodBank.isOpen &&
        ['OPEN', 'LIMITED'].includes(bloodBank.operationalStatus) &&
        bloodBank.componentCapabilities.includes(emergency.component) &&
        match.distanceKm <= emergency.searchRadiusKm
      ),
    });
  }

  return candidates;
}

async function enqueueEmergencyAlertEventInSession(
  emergencyId: string,
  trigger: EmergencyAlertTrigger,
  revision: number | undefined,
  session: ClientSession
): Promise<number> {
  const emergency = await EmergencyRequest.findById(emergencyId).session(session);
  if (!emergency) throw new Error('Emergency request not found for alert event');

  const eventType = classifyEmergencyAlertEvent({
    trigger,
    severity: emergency.severity,
    emergencyStatus: emergency.status,
  });
  if (!eventType) return 0;
  if (emergency.quantity - emergency.quantityFulfilled <= 0) return 0;

  const eventRevision =
    eventType === 'CRITICAL_CREATED'
      ? 0
      : Math.max(0, revision ?? emergency.escalationLevel);
  const event = {
    emergencyId: emergency._id.toString(),
    eventType,
    revision: eventRevision,
  };
  const candidates = await findEligibleCandidates(emergency, session);
  const recipients = selectEmergencyAlertRecipients(candidates);
  if (recipients.length === 0) return 0;

  const idempotencyKeys = recipients.map((recipient) =>
    buildEmergencyAlertIdempotencyKey({
      emergencyId: event.emergencyId,
      eventType,
      revision: eventRevision,
      recipientUserId: recipient.userId,
    })
  );
  const existing = await EmergencyAlertOutbox.find({
    idempotencyKey: { $in: idempotencyKeys },
  })
    .select('idempotencyKey')
    .session(session)
    .lean();
  const freshRecipients = filterPreviouslyQueuedRecipients(
    event,
    recipients,
    existing.map((entry) => entry.idempotencyKey)
  );
  if (freshRecipients.length === 0) return 0;

  await EmergencyAlertOutbox.insertMany(
    freshRecipients.map((recipient) => ({
      idempotencyKey: buildEmergencyAlertIdempotencyKey({
        emergencyId: event.emergencyId,
        eventType,
        revision: eventRevision,
        recipientUserId: recipient.userId,
      }),
      eventId: `${event.emergencyId}:${event.eventType}:${event.revision}`,
      emergencyId: emergency._id,
      eventType,
      revision: eventRevision,
      recipientUserId: new Types.ObjectId(recipient.userId),
      recipientRole: recipient.role,
      status: 'PENDING',
      attempts: 0,
      availableAt: new Date(),
    })),
    { session }
  );
  return freshRecipients.length;
}

export async function enqueueEmergencyAlertEvent(
  emergencyId: string,
  trigger: EmergencyAlertTrigger,
  revision?: number,
  session?: ClientSession
): Promise<number> {
  await connectToDatabase();
  if (session) {
    return enqueueEmergencyAlertEventInSession(emergencyId, trigger, revision, session);
  }

  const enqueueInOwnTransaction = async () => {
    const ownSession = await mongoose.startSession();
    try {
      let queued = 0;
      await ownSession.withTransaction(async () => {
        queued = await enqueueEmergencyAlertEventInSession(
          emergencyId,
          trigger,
          revision,
          ownSession
        );
      });
      return queued;
    } finally {
      await ownSession.endSession();
    }
  };

  try {
    return await enqueueInOwnTransaction();
  } catch (error) {
    if (!(error instanceof mongoose.mongo.MongoServerError) || error.code !== 11000) {
      throw error;
    }
    return enqueueInOwnTransaction();
  }
}

export async function resolveEmergencyAlerts(
  emergencyId: string,
  terminalStatus: RequestStatus,
  session?: ClientSession
): Promise<void> {
  const resolutionReason = getEmergencyAlertResolutionReason(terminalStatus);
  if (!resolutionReason) return;
  const now = new Date();
  const outboxFailureCode =
    terminalStatus === 'EXPIRED' ? 'EMERGENCY_EXPIRED' : 'EMERGENCY_TERMINAL';
  const alertUpdate = EmergencyAlert.updateMany(
    { emergencyId, status: { $in: ['ACTIVE', 'ACKNOWLEDGED'] } },
    {
      $set: {
        status: 'RESOLVED',
        resolvedAt: now,
        resolutionReason,
      },
    }
  );
  const outboxUpdate = EmergencyAlertOutbox.updateMany(
    { emergencyId, status: { $in: ['PENDING', 'RETRY', 'PROCESSING'] } },
    {
      $set: { status: 'SUPPRESSED', lastFailureCode: outboxFailureCode },
      $unset: { leaseToken: 1, leaseUntil: 1 },
    }
  );
  if (session) {
    await alertUpdate.session(session);
    await outboxUpdate.session(session);
  } else {
    await Promise.all([alertUpdate, outboxUpdate]);
  }
}

async function resolveExpiredEmergencyAlerts(emergencyId?: string): Promise<void> {
  const activeEmergencyIds = await EmergencyAlert.distinct('emergencyId', {
    ...(emergencyId ? { emergencyId } : {}),
    status: { $in: ['ACTIVE', 'ACKNOWLEDGED'] },
  });
  if (activeEmergencyIds.length === 0) return;

  const expiredEmergencies = await EmergencyRequest.find({
    _id: { $in: activeEmergencyIds },
    requiredBy: { $lte: new Date() },
    status: { $nin: ['CANCELLED', 'EXPIRED', 'FULFILLED'] },
  })
    .select('_id')
    .lean();

  await Promise.all(
    expiredEmergencies.map((emergency) =>
      resolveEmergencyAlerts(emergency._id.toString(), 'EXPIRED')
    )
  );
}

function serializeEmergencyAlert(
  alert: InstanceType<typeof EmergencyAlert>,
  component: EmergencyAlertItem['emergency']['component']
): EmergencyAlertItem {
  return {
    id: alert._id.toString(),
    eventId: alert.eventId,
    emergencyId: alert.emergencyId.toString(),
    eventType: alert.eventType,
    recipientUserId: alert.recipientUserId.toString(),
    recipientRole: alert.recipientRole,
    severity: 'CRITICAL',
    priority: alert.priority,
    status: alert.status,
    createdAt: alert.createdAt.toISOString(),
    ...(alert.acknowledgedAt ? { acknowledgedAt: alert.acknowledgedAt.toISOString() } : {}),
    ...(alert.resolvedAt ? { resolvedAt: alert.resolvedAt.toISOString() } : {}),
    ...(alert.resolutionReason ? { resolutionReason: alert.resolutionReason } : {}),
    emergency: {
      requestDisplayId: alert.emergency.requestDisplayId,
      bloodGroup: alert.emergency.bloodGroup,
      component,
      requiredUnits: alert.emergency.requiredUnits,
      hospitalName: alert.emergency.hospitalName,
      city: alert.emergency.city,
      status: alert.emergency.status,
    },
  };
}

async function serializeEmergencyAlerts(
  alerts: InstanceType<typeof EmergencyAlert>[]
): Promise<EmergencyAlertItem[]> {
  if (alerts.length === 0) return [];

  const emergencies = await EmergencyRequest.find({
    _id: { $in: alerts.map((alert) => alert.emergencyId) },
  })
    .select('_id component')
    .lean();
  const componentsByEmergencyId = new Map(
    emergencies.map((emergency) => [emergency._id.toString(), emergency.component])
  );

  return alerts.map((alert) => {
    const component = componentsByEmergencyId.get(alert.emergencyId.toString());
    if (!component) throw new Error('Emergency component is unavailable for an alert.');
    return serializeEmergencyAlert(alert, component);
  });
}

export async function listActiveEmergencyAlerts(userId: string): Promise<EmergencyAlertItem[]> {
  await connectToDatabase();
  await resolveExpiredEmergencyAlerts();
  const alerts = await EmergencyAlert.find({
    recipientUserId: userId,
    status: { $in: ['ACTIVE', 'ACKNOWLEDGED'] },
  })
    .sort({ priority: -1, createdAt: -1 })
    .limit(100);
  return serializeEmergencyAlerts(alerts);
}

export async function listResolvedEmergencyAlerts(userId: string): Promise<EmergencyAlertItem[]> {
  await connectToDatabase();
  const alerts = await EmergencyAlert.find({
    recipientUserId: userId,
    status: 'RESOLVED',
  })
    .sort({ resolvedAt: -1, createdAt: -1 })
    .limit(100);
  return serializeEmergencyAlerts(alerts);
}

export async function acknowledgeEmergencyAlert(
  alertId: string,
  userId: string
): Promise<EmergencyAlertItem | null> {
  await connectToDatabase();
  if (!Types.ObjectId.isValid(alertId)) return null;
  const alert = await EmergencyAlert.findOneAndUpdate(
    { _id: alertId, recipientUserId: userId, status: 'ACTIVE' },
    { $set: { status: 'ACKNOWLEDGED', acknowledgedAt: new Date() } },
    { returnDocument: 'after' }
  );
  if (alert) return (await serializeEmergencyAlerts([alert]))[0] ?? null;

  const existing = await EmergencyAlert.findOne({
    _id: alertId,
    recipientUserId: userId,
    status: 'ACKNOWLEDGED',
  });
  return existing ? (await serializeEmergencyAlerts([existing]))[0] ?? null : null;
}

async function isRecipientEligible(
  emergency: InstanceType<typeof EmergencyRequest>,
  recipientUserId: Types.ObjectId,
  recipientRole: string,
  session: ClientSession
): Promise<boolean> {
  const candidates = await findEligibleCandidates(emergency, session);
  return selectEmergencyAlertRecipients(candidates).some(
    (recipient) =>
      recipient.userId === recipientUserId.toString() &&
      recipient.role === recipientRole
  );
}

async function deliverClaimedOutbox(
  outboxId: Types.ObjectId,
  leaseToken: string
): Promise<'DELIVERED' | 'SUPPRESSED'> {
  const session = await mongoose.startSession();
  try {
    let result: 'DELIVERED' | 'SUPPRESSED' = 'SUPPRESSED';
    await session.withTransaction(async () => {
      const outbox = await EmergencyAlertOutbox.findOne({
        _id: outboxId,
        status: 'PROCESSING',
        leaseToken,
      }).session(session);
      if (!outbox) return;

      const emergency = await EmergencyRequest.findById(outbox.emergencyId).session(session);
      if (!emergency) {
        await EmergencyAlertOutbox.updateOne(
          { _id: outbox._id, leaseToken },
          {
            $set: { status: 'SUPPRESSED', lastFailureCode: 'EMERGENCY_MISSING' },
            $unset: { leaseToken: 1, leaseUntil: 1 },
          },
          { session }
        );
        return;
      }

      if (isTerminalEmergencyStatus(emergency.status)) {
        await resolveEmergencyAlerts(emergency._id.toString(), emergency.status, session);
        await EmergencyAlertOutbox.updateOne(
          { _id: outbox._id, leaseToken },
          {
            $set: { status: 'SUPPRESSED', lastFailureCode: 'EMERGENCY_TERMINAL' },
            $unset: { leaseToken: 1, leaseUntil: 1 },
          },
          { session }
        );
        return;
      }

      if (emergency.requiredBy <= new Date()) {
        await resolveEmergencyAlerts(emergency._id.toString(), 'EXPIRED', session);
        return;
      }
      if (emergency.quantity - emergency.quantityFulfilled <= 0) {
        await EmergencyAlertOutbox.updateOne(
          { _id: outbox._id, leaseToken },
          {
            $set: { status: 'SUPPRESSED', lastFailureCode: 'NO_OUTSTANDING_UNITS' },
            $unset: { leaseToken: 1, leaseUntil: 1 },
          },
          { session }
        );
        return;
      }

      const eligible = await isRecipientEligible(
        emergency,
        outbox.recipientUserId,
        outbox.recipientRole,
        session
      );
      if (!eligible) {
        await EmergencyAlertOutbox.updateOne(
          { _id: outbox._id, leaseToken },
          {
            $set: { status: 'SUPPRESSED', lastFailureCode: 'RECIPIENT_INELIGIBLE' },
            $unset: { leaseToken: 1, leaseUntil: 1 },
          },
          { session }
        );
        return;
      }

      const alert = await EmergencyAlert.findOne({
        idempotencyKey: outbox.idempotencyKey,
      }).session(session);
      if (alert?.status === 'RESOLVED') {
        await EmergencyAlertOutbox.updateOne(
          { _id: outbox._id, leaseToken },
          {
            $set: { status: 'SUPPRESSED', lastFailureCode: 'ALERT_RESOLVED' },
            $unset: { leaseToken: 1, leaseUntil: 1 },
          },
          { session }
        );
        return;
      }

      const alertDocument =
        alert ||
        (await EmergencyAlert.create(
          [
            {
              idempotencyKey: outbox.idempotencyKey,
              eventId: outbox.eventId,
              emergencyId: emergency._id,
              eventType: outbox.eventType,
              revision: outbox.revision,
              recipientUserId: outbox.recipientUserId,
              recipientRole: outbox.recipientRole,
              severity: 'CRITICAL',
              priority: 100,
              status: 'ACTIVE',
              emergency: {
                requestDisplayId: emergency.requestId,
                bloodGroup: emergency.bloodGroup,
                requiredUnits: Math.max(0, emergency.quantity - emergency.quantityFulfilled),
                hospitalName: (
                  await Hospital.findById(emergency.hospitalId).session(session)
                )?.name ?? 'Hospital',
                city: emergency.city,
                status: emergency.status,
              },
            },
          ],
          { session }
        ))[0];

      const notificationMessage =
        `Critical emergency ${emergency.requestId}: ${emergency.bloodGroup}, ` +
        `${Math.max(0, emergency.quantity - emergency.quantityFulfilled)} units needed at ` +
        `${alertDocument.emergency.hospitalName}, ${emergency.city}.`;
      await Notification.findOneAndUpdate(
        {
          userId: outbox.recipientUserId,
          referenceType: 'EMERGENCY_ALERT',
          referenceId: alertDocument._id,
        },
        {
          $setOnInsert: {
            userId: outbox.recipientUserId,
            type: 'EMERGENCY_REQUEST',
            title: 'Critical Emergency Alert',
            message: notificationMessage,
            severity: 'CRITICAL',
            priority: 100,
            referenceType: 'EMERGENCY_ALERT',
            referenceId: alertDocument._id,
            channel: 'IN_APP',
            deliveryStatus: 'DELIVERED',
            deliveryNote: 'Delivered to the internal notification inbox',
            isRead: false,
          },
        },
        { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true, session }
      );

      const finalized = await EmergencyAlertOutbox.updateOne(
        { _id: outbox._id, status: 'PROCESSING', leaseToken },
        {
          $set: { status: 'DELIVERED', deliveredAt: new Date() },
          $unset: { leaseToken: 1, leaseUntil: 1, lastFailureCode: 1 },
        },
        { session }
      );
      if (finalized.modifiedCount === 1) result = 'DELIVERED';
    });
    return result;
  } finally {
    await session.endSession();
  }
}

export async function processEmergencyAlertOutboxBatch(
  batchSize = 25,
  emergencyId?: string,
  recipientUserId?: string
): Promise<{ claimed: number; delivered: number; retried: number; suppressed: number }> {
  await connectToDatabase();
  await resolveExpiredEmergencyAlerts(emergencyId);
  const counters = { claimed: 0, delivered: 0, retried: 0, suppressed: 0 };
  const limit = Math.max(1, Math.min(100, Math.trunc(batchSize)));

  for (let index = 0; index < limit; index += 1) {
    const now = new Date();
    const leaseToken = randomUUID();
    const claimed = await EmergencyAlertOutbox.findOneAndUpdate(
      {
        ...(emergencyId ? { emergencyId } : {}),
        ...(recipientUserId ? { recipientUserId } : {}),
        $or: [
          { status: { $in: ['PENDING', 'RETRY'] }, availableAt: { $lte: now } },
          { status: 'PROCESSING', leaseUntil: { $lte: now } },
        ],
      },
      {
        $set: {
          status: 'PROCESSING',
          leaseToken,
          leaseUntil: new Date(now.getTime() + LEASE_MS),
        },
        $inc: { attempts: 1 },
      },
      { sort: { createdAt: 1, _id: 1 }, returnDocument: 'after' }
    );
    if (!claimed) break;
    counters.claimed += 1;

    try {
      const result = await deliverClaimedOutbox(claimed._id, leaseToken);
      if (result === 'DELIVERED') counters.delivered += 1;
      else counters.suppressed += 1;
    } catch {
      const exhausted = claimed.attempts >= MAX_ATTEMPTS;
      const backoffMs = Math.min(
        1000 * 2 ** Math.max(0, claimed.attempts - 1),
        MAX_BACKOFF_MS
      );
      const failed = await EmergencyAlertOutbox.updateOne(
        { _id: claimed._id, status: 'PROCESSING', leaseToken },
        {
          $set: {
            status: exhausted ? 'DEAD' : 'RETRY',
            availableAt: new Date(Date.now() + backoffMs),
            lastFailureCode: exhausted ? 'RETRY_LIMIT' : 'DELIVERY_ERROR',
          },
          $unset: { leaseToken: 1, leaseUntil: 1 },
        }
      );
      if (failed.modifiedCount !== 1) {
        throw new Error('Failed to persist emergency alert outbox retry state');
      }
      counters.retried += 1;
    }
  }
  return counters;
}
