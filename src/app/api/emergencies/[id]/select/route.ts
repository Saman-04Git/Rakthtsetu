import { NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth/withAuth';
import { ResourceSelectionError, selectAcceptedMatch } from '@/lib/services/response.service';

export const POST = withAuth(async (req, context) => {
  try {
    const id = Array.isArray(context.params.id) ? context.params.id[0] : context.params.id;
    const { matchId } = await req.json();
    if (!matchId) return NextResponse.json({ success: false, message: 'matchId is required' }, { status: 400 });
    return NextResponse.json({
      success: true,
      data: await selectAcceptedMatch(id, matchId, context.user.userId, context.user.role === 'ADMIN'),
    });
  } catch (error) {
    if (error instanceof ResourceSelectionError) {
      return NextResponse.json({ success: false, message: error.message }, { status: error.status });
    }
    console.error('[Emergency select] Failed to select resource:', error);
    return NextResponse.json({ success: false, message: 'Unable to select this resource.' }, { status: 500 });
  }
}, { roles: ['HOSPITAL', 'ADMIN'] });
