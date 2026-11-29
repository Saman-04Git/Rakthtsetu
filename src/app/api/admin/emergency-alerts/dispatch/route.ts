import { NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth/withAuth';
import { processEmergencyAlertOutboxBatch } from '@/lib/services/emergency-alert.service';

export const POST = withAuth(async () => {
  const data = await processEmergencyAlertOutboxBatch();
  return NextResponse.json({ success: true, data });
}, { roles: ['ADMIN'], requireVerified: true });
