import { NextResponse } from 'next/server';
import { z } from 'zod';
import { withAuth } from '@/lib/auth/withAuth';
import { BloodBank } from '@/models/BloodBank';
import { Reservation } from '@/models/Reservation';
import { releaseRequestReservations } from '@/lib/services/reservation.service';

const schema = z.object({ reservationId: z.string().optional(), emergencyRequestId: z.string().optional(), reason: z.string().trim().min(3).max(200) }).refine((value) => value.reservationId || value.emergencyRequestId, { message: 'reservationId or emergencyRequestId is required' });

export const POST = withAuth(async (req, context) => {
  try {
    const parsed = schema.safeParse(await req.json());
    if (!parsed.success) return NextResponse.json({ success: false, message: 'emergencyRequestId and reason are required' }, { status: 400 });

    const isBloodBank = context.user.role === 'BLOOD_BANK';
    const bloodBank = isBloodBank
      ? await BloodBank.findOne({ userId: context.user.userId }).select('_id')
      : null;
    if (isBloodBank && !bloodBank) {
      return NextResponse.json({ success: false, message: 'Blood bank profile not found' }, { status: 404 });
    }

    const reservationFilter = parsed.data.reservationId
      ? { _id: parsed.data.reservationId }
      : { emergencyRequestId: parsed.data.emergencyRequestId };
    const reservations = await Reservation.find({
      ...reservationFilter,
      status: 'ACTIVE',
      ...(bloodBank ? { bloodBankId: bloodBank._id } : {}),
    });
    if (reservations.length === 0) {
      if (bloodBank) {
        const otherBankReservation = await Reservation.exists({
          ...reservationFilter,
          status: 'ACTIVE',
          bloodBankId: { $exists: true, $ne: bloodBank._id },
        });
        if (otherBankReservation) {
          return NextResponse.json({ success: false, message: 'Forbidden' }, { status: 403 });
        }
      }
      return NextResponse.json({ success: false, message: 'No active reservation found' }, { status: 404 });
    }

    const reservation = reservations[0];
    const released = await releaseRequestReservations(reservation.emergencyRequestId.toString(), parsed.data.reason, {
      userId: context.user.userId,
      userName: context.user.name,
    }, bloodBank
      ? {
          bloodBankId: bloodBank._id.toString(),
          reservationIds: reservations.map((activeReservation) => activeReservation._id.toString()),
        }
      : undefined);
    return NextResponse.json({ success: true, data: released });
  } catch (error: any) {
    return NextResponse.json({ success: false, message: error.message }, { status: 409 });
  }
}, { roles: ['BLOOD_BANK', 'ADMIN'] });