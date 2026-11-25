import { NextResponse } from 'next/server';
import { connectToDatabase } from '@/lib/db/mongodb';
import { User } from '@/models/User';
import { signAccessToken, signRefreshToken, verifyRefreshToken } from '@/lib/auth/jwt';
import { COOKIE_NAMES, clearAuthCookies, setAuthCookies } from '@/lib/auth/cookies';
import { cookies } from 'next/headers';
import { canMaintainSession } from '@/lib/auth/account-status';
import {
  createRefreshTokenIdentity,
  revokeUserRefreshFamilies,
  rotateRefreshFamily,
} from '@/lib/auth/refresh-family';

export async function POST() {
  try {
    const cookieStore = await cookies();
    const refreshToken = cookieStore.get(COOKIE_NAMES.REFRESH_TOKEN)?.value;
    if (!refreshToken) {
      await clearAuthCookies();
      return NextResponse.json({ success: false, message: 'Refresh token required.' }, { status: 401 });
    }

    const decoded = await verifyRefreshToken(refreshToken);
    if (!decoded) {
      await clearAuthCookies();
      return NextResponse.json({ success: false, message: 'Invalid or expired refresh token.' }, { status: 401 });
    }

    await connectToDatabase();
    const user = await User.findById(decoded.userId);
    if (!user || !canMaintainSession(user.isActive, user.verificationStatus)) {
      await revokeUserRefreshFamilies(decoded.userId);
      await clearAuthCookies();
      return NextResponse.json({ success: false, message: 'This account is not authorized for operational access.' }, { status: 403 });
    }

    const nextIdentity = createRefreshTokenIdentity();
    const rotation = await rotateRefreshFamily({
      sessionId: decoded.sessionId,
      userId: user._id.toString(),
      currentJti: decoded.jti,
      accountVersion: user.__v,
      nextJti: nextIdentity.jti,
    });
    if (rotation.status !== 'rotated') {
      await clearAuthCookies();
      return NextResponse.json(
        { success: false, message: 'Refresh session is invalid or has already been used.' },
        { status: 401 }
      );
    }

    const accessToken = await signAccessToken({
      userId: user._id.toString(),
      sessionId: decoded.sessionId,
      email: user.email,
      role: user.role,
      name: user.name,
      verificationStatus: user.verificationStatus,
    });
    const rotatedRefreshToken = await signRefreshToken({
      userId: user._id.toString(),
      sessionId: decoded.sessionId,
      jti: nextIdentity.jti,
      expiresAt: rotation.expiresAt,
    });

    await setAuthCookies(accessToken, rotatedRefreshToken, rotation.expiresAt);

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('[Auth/Refresh] Error:', error);
    return NextResponse.json({ success: false, message: 'Unable to refresh session.' }, { status: 500 });
  }
}
