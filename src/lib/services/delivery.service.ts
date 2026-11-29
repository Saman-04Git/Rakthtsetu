import mongoose from 'mongoose';
import { connectToDatabase } from '@/lib/db/mongodb';
import { BloodBank } from '@/models/BloodBank';
import { EmergencyRequest } from '@/models/EmergencyRequest';
import { Hospital } from '@/models/Hospital';
import { Match } from '@/models/Match';
import { Donor } from '@/models/Donor';
import { Reservation } from '@/models/Reservation';
import { createNotification } from '@/lib/services/notification.service';
import { fulfillRequestReservations } from '@/lib/services/reservation.service';
import { resolveEmergencyAlerts } from '@/lib/services/emergency-alert.service';

export class DeliveryWorkflowError extends Error {
  constructor(message: string, readonly status: 403 | 404 | 409) {
    super(message);
    this.name = 'DeliveryWorkflowError';
  }
}

export async function confirmBloodReceipt(requestId: string, hospitalUserId: string) {
  await connectToDatabase();
  const session = await mongoose.startSession();
  let result: {
    requestId: string;
    status: 'FULFILLED';
    fulfilledAt: Date;
    alreadyReceived: boolean;
  } | undefined;

  try {
    await session.withTransaction(async () => {
      const hospital = await Hospital.findOne({ userId: hospitalUserId }).select('_id name').session(session);
      if (!hospital) throw new DeliveryWorkflowError('Hospital profile not found.', 404);

      const requestQuery = mongoose.Types.ObjectId.isValid(requestId)
        ? { _id: requestId }
        : { requestId };
      const request = await EmergencyRequest.findOne(requestQuery).session(session);
      if (!request) throw new DeliveryWorkflowError('Emergency request not found.', 404);
      if (request.hospitalId.toString() !== hospital._id.toString()) {
        throw new DeliveryWorkflowError('You do not have access to this request.', 403);
      }

      if (!request.selectedMatchId) {
        throw new DeliveryWorkflowError('Select a reserved resource before confirming receipt.', 409);
      }
      const selectedMatch = await Match.findOne({
        _id: request.selectedMatchId,
        emergencyRequestId: request._id,
        status: { $in: ['RESERVED', 'FULFILLED'] },
      }).session(session);
      if (!selectedMatch) {
        throw new DeliveryWorkflowError('The selected resource is not an accepted reservation.', 409);
      }

      if (request.status === 'FULFILLED') {
        if (selectedMatch.status !== 'FULFILLED' || !request.fulfilledAt) {
          throw new DeliveryWorkflowError('The request has an inconsistent fulfillment status.', 409);
        }
        result = {
          requestId: request.requestId,
          status: 'FULFILLED',
          fulfilledAt: request.fulfilledAt,
          alreadyReceived: true,
        };
        return;
      }

      const eligibleStatuses = ['RESERVED', 'PROCESSING', 'IN_TRANSIT'];
      if (!eligibleStatuses.includes(request.status)) {
        throw new DeliveryWorkflowError(`A ${request.status.toLowerCase()} request cannot be marked as received.`, 409);
      }

      if (selectedMatch.resourceType === 'BLOOD_BANK') {
        const bloodBank = await BloodBank.findOne({
          _id: selectedMatch.resourceId,
          userId: selectedMatch.resourceUserId,
        }).select('_id').session(session);
        if (!bloodBank) {
          throw new DeliveryWorkflowError('The matched blood bank could not be found.', 409);
        }
      } else {
        const donor = await Donor.findOne({
          _id: selectedMatch.resourceId,
          userId: selectedMatch.resourceUserId,
        }).select('_id').session(session);
        if (!donor) {
          throw new DeliveryWorkflowError('The matched donor could not be found.', 409);
        }
      }

      const activeReservation = await Reservation.findOne({
        emergencyRequestId: request._id,
        matchId: selectedMatch._id,
        resourceUserId: selectedMatch.resourceUserId,
        ...(selectedMatch.resourceType === 'BLOOD_BANK'
          ? { bloodBankId: selectedMatch.resourceId }
          : { donorId: selectedMatch.resourceId }),
        status: 'ACTIVE',
      }).session(session);
      if (!activeReservation) {
        throw new DeliveryWorkflowError('The selected resource reservation is no longer active.', 409);
      }

      const fulfilledAt = new Date();
      const updatedRequest = await EmergencyRequest.findOneAndUpdate(
        { _id: request._id, hospitalId: hospital._id, status: request.status },
        { $set: { status: 'FULFILLED', fulfilledAt, quantityFulfilled: request.quantity } },
        { new: true, session }
      );
      if (!updatedRequest) {
        throw new DeliveryWorkflowError('The request status changed; refresh and try again.', 409);
      }
      await resolveEmergencyAlerts(request._id.toString(), 'FULFILLED', session);

      await fulfillRequestReservations(
        request._id.toString(),
        { userId: hospitalUserId, userName: hospital.name },
        session
      );

      await createNotification({
        userId: selectedMatch.resourceUserId.toString(),
        type: 'FULFILLMENT_UPDATE',
        title: selectedMatch.resourceType === 'BLOOD_BANK' ? 'Blood delivery received' : 'Blood donation received',
        message: `${hospital.name} confirmed receipt of ${request.quantity} units of ${request.bloodGroup} ${request.component} for request ${request.requestId}.`,
        severity: request.severity,
        referenceType: 'EMERGENCY_RECEIPT',
        referenceId: request._id.toString(),
      }, session);

      result = {
        requestId: request.requestId,
        status: 'FULFILLED',
        fulfilledAt,
        alreadyReceived: false,
      };
    });
  } finally {
    await session.endSession();
  }

  if (!result) throw new Error('Receipt confirmation transaction completed without a result.');
  return result;
}