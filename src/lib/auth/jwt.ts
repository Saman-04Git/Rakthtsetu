import { SignJWT, jwtVerify } from 'jose';
import { env } from '@/lib/config/env';
import type { UserTokenPayload } from './access-token-verification';

const JWT_ACCESS_SECRET = new TextEncoder().encode(env.JWT_ACCESS_SECRET);
const JWT_REFRESH_SECRET = new TextEncoder().encode(env.JWT_REFRESH_SECRET);

export { verifyAccessToken } from './access-token-verification';
export type { UserRole, UserTokenPayload } from './access-token-verification';

export async function signAccessToken(
  payload: Pick<
    UserTokenPayload,
    'userId' | 'sessionId' | 'email' | 'role' | 'name' | 'verificationStatus'
  >
): Promise<string> {
  return new SignJWT({ ...payload })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('15m')
    .sign(JWT_ACCESS_SECRET);
}

export async function signRefreshToken(payload: {
  userId: string;
  sessionId: string;
  jti: string;
  expiresAt: Date;
}): Promise<string> {
  return new SignJWT({
    userId: payload.userId,
    sessionId: payload.sessionId,
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setJti(payload.jti)
    .setExpirationTime(Math.floor(payload.expiresAt.getTime() / 1000))
    .sign(JWT_REFRESH_SECRET);
}

export async function verifyRefreshToken(
  token: string
): Promise<{ userId: string; sessionId: string; jti: string; expiresAt: Date } | null> {
  try {
    const { payload } = await jwtVerify(token, JWT_REFRESH_SECRET);
    if (
      typeof payload.userId !== 'string' ||
      typeof payload.sessionId !== 'string' ||
      typeof payload.jti !== 'string' ||
      typeof payload.exp !== 'number'
    ) {
      return null;
    }
    return {
      userId: payload.userId,
      sessionId: payload.sessionId,
      jti: payload.jti,
      expiresAt: new Date(payload.exp * 1000),
    };
  } catch {
    return null;
  }
}
