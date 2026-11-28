import { jwtVerify, type JWTPayload } from 'jose';

const accessSecret = process.env.JWT_ACCESS_SECRET;
if (!accessSecret || accessSecret.length < 32) {
  throw new Error('JWT_ACCESS_SECRET must be at least 32 characters.');
}
const JWT_ACCESS_SECRET = new TextEncoder().encode(accessSecret);

export type UserRole = 'HOSPITAL' | 'BLOOD_BANK' | 'DONOR' | 'ADMIN';

export interface UserTokenPayload extends JWTPayload {
  userId: string;
  sessionId: string;
  email: string;
  role: UserRole;
  name: string;
  verificationStatus: 'PENDING' | 'VERIFIED' | 'REJECTED' | 'SUSPENDED';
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
