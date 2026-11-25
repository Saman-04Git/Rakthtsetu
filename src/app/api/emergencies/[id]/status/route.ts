import { NextRequest, NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth/withAuth';
import { advanceResponseWorkflow } from '@/lib/services/response.service';
import { RequestStatus } from '@/lib/engine/compatibility';

export const PATCH = withAuth(async (req, context) => {
  try {
    const id = Array.isArray(context.params.id) ? context.params.id[0] : context.params.id;
    const { status } = await req.json();
    if (!status) return NextResponse.json({ success: false, message: 'status is required' }, { status: 400 });
    if (status === 'FULFILLED') {
      return NextResponse.json(
        { success: false, message: 'Confirm blood receipt from the Supply Tracker.' },
        { status: 409 }
      );
    }
    const data = await advanceResponseWorkflow(
      id,
      status as RequestStatus,
      context.user.userId,
      context.user.role === 'ADMIN'
    );
    return NextResponse.json({ success: true, data });
  } catch (error: any) {
    const status = error.name === 'AuthorizationError' ? 403 : 400;
    return NextResponse.json({ success: false, message: error.message }, { status });
  }
}, { roles: ['HOSPITAL', 'ADMIN'] });
