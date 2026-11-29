import { NextResponse } from 'next/server';
import { connectToDatabase } from '@/lib/db/mongodb';
import { COOKIE_NAMES, clearAuthCookies } from '@/lib/auth/cookies';
import { verifyAccessToken, verifyRefreshToken } from '@/lib/auth/jwt';
import { revokeRefreshFamily } from '@/lib/auth/refresh-family';
import { cookies } from 'next/headers';

export async function POST() {
  try {
    const cookieStore = await cookies();
    const accessToken = cookieStore.get(COOKIE_NAMES.ACCESS_TOKEN)?.value;
    const refreshToken = cookieStore.get(COOKIE_NAMES.REFRESH_TOKEN)?.value;
    const access = accessToken ? await verifyAccessToken(accessToken) : null;
    const refresh = refreshToken ? await verifyRefreshToken(refreshToken) : null;
    const families = new Map<string, string>();

    if (access) families.set(access.sessionId, access.userId);
    if (refresh) families.set(refresh.sessionId, refresh.userId);

    if (families.size > 0) {
      try {
        await connectToDatabase();
        await Promise.all(
          Array.from(families, ([sessionId, userId]) =>
            revokeRefreshFamily(sessionId, userId)
          )
        );
      } catch (error) {
        console.error('[Logout] Session revocation failed:', error);
        return NextResponse.json(
          {
            success: false,
            message: 'Unable to securely sign out right now. Please retry.',
          },
          { status: 503 }
        );
      }
    }

    await clearAuthCookies();
    return NextResponse.json({ success: true, message: 'Logged out successfully' });
  } catch (error) {
    console.error('[Logout] Error:', error);
    return NextResponse.json(
      { success: false, message: 'Unable to complete logout. Please retry.' },
      { status: 500 }
    );
  }
}
