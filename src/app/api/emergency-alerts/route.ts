import { NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth/withAuth';
import { listActiveEmergencyAlerts } from '@/lib/services/emergency-alert.service';

export const GET = withAuth(async (_req, context) => {
  const data = await listActiveEmergencyAlerts(context.user.userId);
  return NextResponse.json({ success: true, data });
}, { roles: ['ADMIN', 'DONOR', 'HOSPITAL', 'BLOOD_BANK'] });
