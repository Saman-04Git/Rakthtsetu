import { SignJWT, jwtVerify, JWTPayload } from 'jose';
import { env } from '@/lib/config/env';

const JWT_ACCESS_SECRET = new TextEncoder().encode(env.JWT_ACCESS_SECRET);
const JWT_REFRESH_SECRET = new TextEncoder().encode(env.JWT_REFRESH_SECRET);

export type UserRole = 'HOSPITAL' | 'BLOOD_BANK' | 'DONOR' | 'ADMIN';

export interface UserTokenPayload extends JWTPayload {
  userId: string;
  sessionId: string;
  email: string;
  role: UserRole;
  name: string;
  verificationStatus: 'PENDING' | 'VERIFIED' | 'REJECTED' | 'SUSPENDED';
}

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

function isUserRole(value: unknown): value is UserRole {
  return value === 'HOSPITAL' || value === 'BLOOD_BANK' || value === 'DONOR' || value === 'ADMIN';
}

function isVerificationStatus(
  value: unknown
): value is UserTokenPayload['verificationStatus'] {
  return value === 'PENDING' || value === 'VERIFIED' || value === 'REJECTED' || value === 'SUSPENDED';
}

export async function verifyAccessToken(
  token: string
): Promise<UserTokenPayload | null> {
  try {
    const { payload } = await jwtVerify(token, JWT_ACCESS_SECRET);
    if (
      typeof payload.userId !== 'string' ||
      typeof payload.sessionId !== 'string' ||
      typeof payload.email !== 'string' ||
      typeof payload.name !== 'string' ||
      !isUserRole(payload.role) ||
      !isVerificationStatus(payload.verificationStatus)
    ) {
      return null;
    }
    return payload as UserTokenPayload;
  } catch {
    return null;
  }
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
