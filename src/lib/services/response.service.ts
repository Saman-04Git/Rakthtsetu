import mongoose from 'mongoose';
import { connectToDatabase } from '@/lib/db/mongodb';
import { EmergencyRequest } from '@/models/EmergencyRequest';
import { Match } from '@/models/Match';
import { Reservation } from '@/models/Reservation';
import { Escalation } from '@/models/Escalation';
import { User } from '@/models/User';
import { createNotification } from './notification.service';
import { createAuditLog } from './audit.service';
import { runMatchingEngine } from './matching.service';
import { updateEmergencyStatus } from './emergency.service';
import {
  calculateResponseDeadline,
  isValidTransition,
  RequestStatus,
} from '@/lib/engine/compatibility';
import { releaseUnselectedReservations } from './reservation.service';
import { enqueueEmergencyAlertEvent } from './emergency-alert.service';

async function getRequest(id: string) {
  const query = mongoose.Types.ObjectId.isValid(id) ? { _id: id } : { requestId: id };
  const request = await EmergencyRequest.findOne(query);
  if (!request) throw new Error('Emergency request not found');
  return request;
}

export async function selectAcceptedMatch(requestId: string, matchId: string, userId: string, isAdmin = false) {
  await connectToDatabase();
  const session = await mongoose.startSession();
  let result: {
    request: InstanceType<typeof EmergencyRequest>;
    match: InstanceType<typeof Match>;
    alreadySelected: boolean;
  } | undefined;
  try {
    await session.withTransaction(async () => {
      const requestQuery = mongoose.Types.ObjectId.isValid(requestId)
        ? { _id: requestId }
        : { requestId };
      const request = await EmergencyRequest.findOne(requestQuery).session(session);
      if (!request) throw new ResourceSelectionError('Emergency request not found', 404);
      if (!isAdmin && request.createdBy.toString() !== userId) {
        throw new ResourceSelectionError('You do not have access to this request', 403);
      }

      const match = await Match.findOne({
        _id: matchId,
        emergencyRequestId: request._id,
      }).session(session);
      if (!match) throw new ResourceSelectionError('Match not found for this emergency request', 404);

      if (request.selectedMatchId) {
        if (
          request.selectedMatchId.toString() === match._id.toString() &&
          ['RESERVED', 'PROCESSING', 'IN_TRANSIT', 'FULFILLED'].includes(request.status) &&
          ['RESERVED', 'FULFILLED'].includes(match.status)
        ) {
          result = { request, match, alreadySelected: true };
          return;
        }
        throw new ResourceSelectionError('Another resource has already been selected for this request', 409);
      }

      if (!['RESPONSES_RECEIVED', 'RESOURCE_SELECTED', 'ESCALATED'].includes(request.status)) {
        throw new ResourceSelectionError(`Cannot select a resource while request is ${request.status}`, 409);
      }
      if (!['ACCEPTED', 'RESERVED'].includes(match.status)) {
        throw new ResourceSelectionError('Only an accepted and reserved match for this request can be selected', 409);
      }
      const activeReservation = await Reservation.findOne({
        emergencyRequestId: request._id,
        matchId: match._id,
        status: 'ACTIVE',
      }).session(session);
      if (!activeReservation) {
        throw new ResourceSelectionError('The accepted match no longer has an active reservation', 409);
      }
      const reservationMatchesResource = activeReservation.resourceUserId.toString() === match.resourceUserId.toString() &&
        (match.resourceType === 'BLOOD_BANK'
          ? activeReservation.bloodBankId?.toString() === match.resourceId.toString()
          : activeReservation.donorId?.toString() === match.resourceId.toString());
      if (!reservationMatchesResource) {
        throw new ResourceSelectionError('The reservation does not belong to the matched resource', 409);
      }
      const outstandingUnits = request.quantity - request.quantityFulfilled;
      if (activeReservation.units !== outstandingUnits) {
        throw new ResourceSelectionError('The selected reservation does not cover the remaining requested quantity', 409);
      }

      const currentStatus = request.status as RequestStatus;
      if (
        currentStatus !== 'RESOURCE_SELECTED' &&
        !isValidTransition(currentStatus, 'RESOURCE_SELECTED')
      ) {
        throw new ResourceSelectionError(`Cannot select a resource while request is ${request.status}`, 409);
      }
      const claimedRequest = await EmergencyRequest.findOneAndUpdate(
        {
          _id: request._id,
          status: { $in: ['RESPONSES_RECEIVED', 'RESOURCE_SELECTED', 'ESCALATED'] },
          $or: [{ selectedMatchId: { $exists: false } }, { selectedMatchId: null }],
        },
        { $set: { selectedMatchId: match._id, status: 'RESOURCE_SELECTED' } },
        { returnDocument: 'after', session }
      );
      if (!claimedRequest) {
        throw new ResourceSelectionError('Another resource has already been selected for this request', 409);
      }

      await releaseUnselectedReservations(
        request._id.toString(),
        match._id.toString(),
        'RESOURCE_NOT_SELECTED',
        { userId, userName: userId },
        session
      );
      await Match.updateMany(
        {
          emergencyRequestId: request._id,
          _id: { $ne: match._id },
          status: { $in: ['PENDING', 'NOTIFIED', 'ACCEPTED', 'RESERVED'] },
        },
        { $set: { status: 'CANCELLED' } },
        { session }
      );

      match.status = 'RESERVED';
      await match.save({ session });
      claimedRequest.status = 'RESERVED';
      await claimedRequest.save({ session });
      await createAuditLog({
        userId,
        userRole: isAdmin ? 'ADMIN' : 'HOSPITAL',
        userName: userId,
        action: 'SELECT_RESOURCE',
        entityType: 'EmergencyRequest',
        entityId: request._id.toString(),
        description: `Selected accepted match ${match._id.toString()} and reserved the resource.`,
        newState: { selectedMatchId: match._id.toString(), status: 'RESERVED' },
      }, session);
      result = { request: claimedRequest, match, alreadySelected: false };
    });
  } finally {
    await session.endSession();
  }
  if (!result) throw new Error('Resource selection transaction did not complete');
  return result;
}

export class ResourceSelectionError extends Error {
  constructor(message: string, readonly status: 403 | 404 | 409) {
    super(message);
    this.name = 'ResourceSelectionError';
  }
}

export async function advanceResponseWorkflow(
  requestId: string,
  status: RequestStatus,
  userId: string,
  isAdmin = false
) {
  await connectToDatabase();
  const request = await getRequest(requestId);
  if (!isAdmin && request.createdBy.toString() !== userId) {
    const error = new Error('You do not have access to this request');
    error.name = 'AuthorizationError';
    throw error;
  }

  const result = await updateEmergencyStatus(request._id.toString(), status, userId);
  if (status === 'PROCESSING' || status === 'FULFILLED') {
    const match = request.selectedMatchId ? await Match.findById(request.selectedMatchId) : null;
    if (match) {
      match.status = status === 'FULFILLED' ? 'FULFILLED' : 'RESERVED';
      await match.save();
      await createNotification({
        userId: match.resourceUserId.toString(),
        type: 'FULFILLMENT_UPDATE',
        title: `Request ${status.toLowerCase()}`,
        message: `The hospital has moved request ${request.requestId} to ${status}.`,
        severity: request.severity,
        referenceType: 'EMERGENCY_REQUEST',
        referenceId: request._id.toString(),
      });
    }
  }
  return result;
}

export async function escalateTimedOutRequest(requestId: string, userId: string, force = false, isAdmin = false) {
  await connectToDatabase();
  let request = await getRequest(requestId);
  if (!isAdmin && request.createdBy.toString() !== userId) {
    throw new Error('You do not have access to this request');
  }
  if (await Reservation.exists({ emergencyRequestId: request._id, status: 'ACTIVE' })) {
    throw new Error('Cannot escalate while a resource has an active reservation');
  }
  if (!force && (!request.responseDeadline || request.responseDeadline > new Date())) {
    throw new Error('Response timeout has not elapsed');
  }
  if (!['RESOURCES_NOTIFIED', 'RESPONSES_RECEIVED', 'ESCALATED'].includes(request.status)) {
    throw new Error(`Cannot escalate a request in ${request.status}`);
  }
  const previousRadius = request.searchRadiusKm;
  const maxRadius = request.severity === 'CRITICAL' ? 100 : request.severity === 'HIGH' ? 75 : 50;
  const newRadius = Math.min(Math.max(previousRadius * 2, previousRadius + 5), maxRadius);
  const level = request.escalationLevel + 1;
  const type = newRadius > previousRadius ? 'RADIUS_EXPANSION' : 'COORDINATOR_ALERT';
  let escalation: InstanceType<typeof Escalation> | undefined;
  if (request.severity === 'CRITICAL') {
    const session = await mongoose.startSession();
    try {
      await session.withTransaction(async () => {
        await Escalation.updateMany(
          { emergencyRequestId: request._id, status: 'ACTIVE' },
          { $set: { status: 'SUPERSEDED' } },
          { session }
        );
        [escalation] = await Escalation.create(
          [{
            emergencyRequestId: request._id, level, type,
            trigger: 'AUTO_TIMEOUT',
            triggerDetails: `No response before ${request.responseDeadline?.toISOString() || 'configured deadline'}.`,
            previousRadiusKm: previousRadius, newRadiusKm: newRadius, status: 'ACTIVE',
          }],
          { session }
        );
        const current = await EmergencyRequest.findById(request._id).session(session);
        if (!current) throw new Error('Emergency request not found');
        current.searchRadiusKm = newRadius;
        current.escalationLevel = level;
        current.status = 'ESCALATED';
        current.responseDeadline = calculateResponseDeadline(
          new Date(),
          current.responseTimeoutMinutes * Math.pow(2, level),
          current.requiredBy
        );
        await current.save({ session });
        request = current;
        await enqueueEmergencyAlertEvent(
          request._id.toString(),
          'EMERGENCY_ESCALATED',
          level,
          session
        );
      });
    } finally {
      await session.endSession();
    }
  } else {
    await Escalation.updateMany(
      { emergencyRequestId: request._id, status: 'ACTIVE' },
      { $set: { status: 'SUPERSEDED' } }
    );
    escalation = await Escalation.create({
      emergencyRequestId: request._id, level, type,
      trigger: 'AUTO_TIMEOUT',
      triggerDetails: `No response before ${request.responseDeadline?.toISOString() || 'configured deadline'}.`,
      previousRadiusKm: previousRadius, newRadiusKm: newRadius, status: 'ACTIVE',
    });
    request.searchRadiusKm = newRadius;
    request.escalationLevel = level;
    request.status = 'ESCALATED';
    request.responseDeadline = calculateResponseDeadline(
      new Date(),
      request.responseTimeoutMinutes * Math.pow(2, level),
      request.requiredBy
    );
    await request.save();
  }
  const escalationRecord = escalation;
  if (!escalationRecord) throw new Error('Escalation transaction completed without a result.');
  const admins = await User.find({ role: 'ADMIN', isActive: true }).select('_id');
  await Promise.all(admins.map((admin) => createNotification({
    userId: admin._id.toString(), type: 'ESCALATION',
    title: 'Emergency request escalated',
    message: `${request.requestId} timed out; radius expanded to ${newRadius} km.`,
    severity: 'CRITICAL',     referenceType: 'ESCALATION', referenceId: escalationRecord._id.toString(),
  })));
  await createAuditLog({
    userId, userRole: 'SYSTEM', userName: 'Escalation Engine', action: 'ESCALATE_REQUEST',
    entityType: 'EmergencyRequest', entityId: request._id.toString(),
    description: `Escalated request to level ${level}; radius ${previousRadius} -> ${newRadius} km.`,
    newState: { status: request.status, escalationLevel: level, searchRadiusKm: newRadius },
  });
  const matches = newRadius > previousRadius
    ? await runMatchingEngine(request._id.toString(), userId, isAdmin)
    : [];
  if (newRadius > previousRadius) {
    await enqueueEmergencyAlertEvent(
      request._id.toString(),
      'EMERGENCY_ESCALATED',
      level
    );
  }
  return { escalation: escalationRecord, request: await EmergencyRequest.findById(request._id), matches };
}
