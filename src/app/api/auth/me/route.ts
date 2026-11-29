import { NextResponse } from 'next/server';
import { connectToDatabase } from '@/lib/db/mongodb';
import { User } from '@/models/User';
import { verifyAccessToken } from '@/lib/auth/jwt';
import { COOKIE_NAMES } from '@/lib/auth/cookies';
import { cookies } from 'next/headers';
import { canMaintainSession } from '@/lib/auth/account-status';
import {
  isRefreshFamilyActive,
  revokeRefreshFamily,
  revokeUserRefreshFamilies,
} from '@/lib/auth/refresh-family';

export async function GET() {
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get(COOKIE_NAMES.ACCESS_TOKEN)?.value;

    if (!token) {
      return NextResponse.json(
        { success: false, message: 'Not authenticated' },
        { status: 401 }
      );
    }

    const decoded = await verifyAccessToken(token);
    if (!decoded) {
      return NextResponse.json(
        { success: false, message: 'Invalid or expired token' },
        { status: 401 }
      );
    }

    await connectToDatabase();

    const user = await User.findById(decoded.userId);
    if (!user) {
      return NextResponse.json(
        { success: false, message: 'Account not found or has been deactivated, suspended, or rejected.' },
        { status: 404 }
      );
    }

    if (!canMaintainSession(user.isActive, user.verificationStatus)) {
      await revokeUserRefreshFamilies(user._id);
      return NextResponse.json(
        { success: false, message: 'Account not found or has been deactivated, suspended, or rejected.' },
        { status: 403 }
      );
    }

    if (!await isRefreshFamilyActive(
      decoded.sessionId,
      user._id.toString(),
      user.__v
    )) {
      await revokeRefreshFamily(decoded.sessionId, user._id.toString());
      return NextResponse.json(
        { success: false, message: 'Session is invalid or has been revoked.' },
        { status: 401 }
      );
    }

    return NextResponse.json({
      success: true,
      data: {
        user: {
          id: user._id,
          email: user.email,
          name: user.name,
          role: user.role,
          phone: user.phone,
          verificationStatus: user.verificationStatus,
          profileId: user.profileId,
          avatar: user.avatar,
          createdAt: user.createdAt,
        },
      },
    });
  } catch (error) {
    console.error('[Auth/Me] Error:', error);
    return NextResponse.json(
      { success: false, message: 'Internal server error' },
      { status: 500 }
    );
  }
}
