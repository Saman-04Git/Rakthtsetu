import { NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth/withAuth';
import { listResolvedEmergencyAlerts } from '@/lib/services/emergency-alert.service';

export const GET = withAuth(async (_req, context) => {
  const data = await listResolvedEmergencyAlerts(context.user.userId);
  return NextResponse.json({ success: true, data });
}, { roles: ['ADMIN', 'DONOR', 'HOSPITAL', 'BLOOD_BANK'] });
