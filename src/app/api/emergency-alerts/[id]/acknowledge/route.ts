import { NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth/withAuth';
import { acknowledgeEmergencyAlert } from '@/lib/services/emergency-alert.service';

export const POST = withAuth(async (_req, context) => {
  const id = Array.isArray(context.params.id) ? context.params.id[0] : context.params.id;
  const data = await acknowledgeEmergencyAlert(id, context.user.userId);
  if (!data) {
    return NextResponse.json(
      { success: false, message: 'Emergency alert not found or does not belong to this user.' },
      { status: 404 }
    );
  }
  return NextResponse.json({ success: true, data });
}, { roles: ['ADMIN', 'DONOR', 'HOSPITAL', 'BLOOD_BANK'] });
