import { NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth/withAuth';
import {
  listActiveEmergencyAlerts,
  processEmergencyAlertOutboxBatch,
} from '@/lib/services/emergency-alert.service';

export const GET = withAuth(async (_req, context) => {
  if (context.user.role === 'DONOR') {
    await processEmergencyAlertOutboxBatch(100, undefined, context.user.userId);
  }
  const data = await listActiveEmergencyAlerts(context.user.userId);
  return NextResponse.json({ success: true, data });
}, { roles: ['ADMIN', 'DONOR', 'HOSPITAL', 'BLOOD_BANK'] });
