import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import { RefreshFamily } from '@/models/RefreshFamily';

export const REFRESH_IDLE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const REFRESH_ABSOLUTE_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export interface RefreshTokenIdentity {
  jti: string;
  expiresAt: Date;
}

export function createRefreshTokenIdentity(now = new Date()): RefreshTokenIdentity {
  return {
    jti: randomUUID(),
    expiresAt: new Date(now.getTime() + REFRESH_IDLE_TTL_MS),
  };
}

export function computeRefreshFamilyExpiry(
  now: Date,
  createdAt: Date
): Date | null {
  const absoluteExpiry = createdAt.getTime() + REFRESH_ABSOLUTE_TTL_MS;
  if (absoluteExpiry - now.getTime() <= 1000) return null;

  return new Date(
    Math.min(now.getTime() + REFRESH_IDLE_TTL_MS, absoluteExpiry)
  );
}

export async function createRefreshFamily(
  userId: string | mongoose.Types.ObjectId,
  accountVersion = 0
) {
  const createdAt = new Date();
  const identity = createRefreshTokenIdentity(createdAt);
  const sessionId = randomUUID();

  await RefreshFamily.create({
    familyId: sessionId,
    userId,
    accountVersion,
    currentJti: identity.jti,
    expiresAt: identity.expiresAt,
    createdAt,
  });

  return { sessionId, accountVersion, ...identity };
}

export type RefreshFamilyRotation =
  | { status: 'rotated'; expiresAt: Date }
  | { status: 'reused' | 'invalid' };

export async function rotateRefreshFamily(input: {
  sessionId: string;
  userId: string;
  currentJti: string;
  accountVersion: number;
  nextJti: string;
  now?: Date;
}): Promise<RefreshFamilyRotation> {
  const now = input.now || new Date();
  const existing = await RefreshFamily.findOne({
    familyId: input.sessionId,
    userId: input.userId,
    revokedAt: null,
    expiresAt: { $gt: now },
  })
    .select('accountVersion currentJti createdAt')
    .lean();

  if (!existing) return { status: 'invalid' };

  if (existing.accountVersion !== input.accountVersion) {
    await revokeRefreshFamily(input.sessionId, input.userId);
    return { status: 'invalid' };
  }

  if (existing.currentJti !== input.currentJti) {
    await revokeRefreshFamily(input.sessionId, input.userId);
    return { status: 'reused' };
  }

  const expiresAt = computeRefreshFamilyExpiry(now, existing.createdAt);
  if (!expiresAt) {
    await revokeRefreshFamily(input.sessionId, input.userId);
    return { status: 'invalid' };
  }

  const family = await RefreshFamily.findOneAndUpdate(
    {
      _id: existing._id,
      familyId: input.sessionId,
      userId: input.userId,
      accountVersion: input.accountVersion,
      currentJti: input.currentJti,
      revokedAt: null,
      expiresAt: { $gt: now },
    },
    {
      $set: {
        currentJti: input.nextJti,
        expiresAt,
      },
    },
    { new: true }
  ).select('_id');

  if (family) return { status: 'rotated', expiresAt };

  const current = await RefreshFamily.findOne({
    familyId: input.sessionId,
    userId: input.userId,
  })
    .select('accountVersion currentJti revokedAt expiresAt')
    .lean();

  if (current && !current.revokedAt && current.expiresAt > now) {
    if (current.accountVersion !== input.accountVersion) {
      await revokeRefreshFamily(input.sessionId, input.userId);
      return { status: 'invalid' };
    }

    if (current.currentJti !== input.currentJti) {
      await revokeRefreshFamily(input.sessionId, input.userId);
      return { status: 'reused' };
    }
  }

  return { status: 'invalid' };
}

export async function isRefreshFamilyActive(
  sessionId: string,
  userId: string,
  accountVersion: number,
  now = new Date()
): Promise<boolean> {
  const family = await RefreshFamily.exists({
    familyId: sessionId,
    userId,
    accountVersion,
    revokedAt: null,
    expiresAt: { $gt: now },
  });
  return family !== null;
}

export async function revokeRefreshFamily(sessionId: string, userId: string) {
  await RefreshFamily.updateOne(
    { familyId: sessionId, userId, revokedAt: null },
    { $set: { revokedAt: new Date() } }
  );
}

export async function revokeUserRefreshFamilies(userId: string | mongoose.Types.ObjectId) {
  await RefreshFamily.updateMany(
    { userId, revokedAt: null },
    { $set: { revokedAt: new Date() } }
  );
}
