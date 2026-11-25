import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import fs from 'node:fs';
import mongoose from 'mongoose';

for (const line of fs.readFileSync('.env.local', 'utf8').split(/\r?\n/)) {
  const separator = line.indexOf('=');
  if (separator > 0 && !line.startsWith('#')) {
    const key = line.slice(0, separator);
    if (!process.env[key]) process.env[key] = line.slice(separator + 1);
  }
}

let connectToDatabase: typeof import('../src/lib/db/mongodb.ts').connectToDatabase;
let createRefreshFamily: typeof import('../src/lib/auth/refresh-family.ts').createRefreshFamily;
let createRefreshTokenIdentity: typeof import('../src/lib/auth/refresh-family.ts').createRefreshTokenIdentity;
let isRefreshFamilyActive: typeof import('../src/lib/auth/refresh-family.ts').isRefreshFamilyActive;
let revokeRefreshFamily: typeof import('../src/lib/auth/refresh-family.ts').revokeRefreshFamily;
let rotateRefreshFamily: typeof import('../src/lib/auth/refresh-family.ts').rotateRefreshFamily;
let refreshFamiliesLoaded = false;
const familyIds: string[] = [];

async function loadRefreshFamilies() {
  if (refreshFamiliesLoaded) return;
  ({ connectToDatabase } = await import('../src/lib/db/mongodb.ts'));
  ({
    createRefreshFamily,
    createRefreshTokenIdentity,
    isRefreshFamilyActive,
    revokeRefreshFamily,
    rotateRefreshFamily,
  } = await import('../src/lib/auth/refresh-family.ts'));
  refreshFamiliesLoaded = true;
}

async function requireDatabase(t: { skip: (reason?: string) => void }) {
  try {
    await loadRefreshFamilies();
    await connectToDatabase();
  } catch (error) {
    const message = error instanceof Error ? `${error.name}: ${error.message}` : 'Unknown MongoDB connection error';
    t.skip(`MongoDB integration unavailable: ${message}`);
    return false;
  }
  return true;
}

after(async () => {
  if (mongoose.connection.readyState === 1 && familyIds.length > 0) {
    const { RefreshFamily } = await import('../src/models/RefreshFamily.ts');
    await RefreshFamily.deleteMany({ familyId: { $in: familyIds } });
  }
});

test('refresh reuse revokes only the affected family', async (t) => {
  if (!(await requireDatabase(t))) return;
  const userId = new mongoose.Types.ObjectId().toString();
  const family = await createRefreshFamily(userId);
  const otherFamily = await createRefreshFamily(userId);
  familyIds.push(family.sessionId, otherFamily.sessionId);

  const successor = createRefreshTokenIdentity();
  assert.equal(
    (await rotateRefreshFamily({
      sessionId: family.sessionId,
      userId,
      currentJti: family.jti,
      accountVersion: 0,
      nextJti: successor.jti,
    })).status,
    'rotated'
  );

  const replaySuccessor = createRefreshTokenIdentity();
  assert.equal(
    (await rotateRefreshFamily({
      sessionId: family.sessionId,
      userId,
      currentJti: family.jti,
      accountVersion: 0,
      nextJti: replaySuccessor.jti,
    })).status,
    'reused'
  );
  assert.equal(await isRefreshFamilyActive(family.sessionId, userId, 0), false);
  assert.equal(await isRefreshFamilyActive(otherFamily.sessionId, userId, 0), true);
});

test('concurrent rotations cannot both keep the same family active', async (t) => {
  if (!(await requireDatabase(t))) return;
  const userId = new mongoose.Types.ObjectId().toString();
  const family = await createRefreshFamily(userId);
  familyIds.push(family.sessionId);
  const nextTokens = [createRefreshTokenIdentity(), createRefreshTokenIdentity()];

  const results = await Promise.all(
    nextTokens.map((next) =>
      rotateRefreshFamily({
        sessionId: family.sessionId,
        userId,
        currentJti: family.jti,
        accountVersion: 0,
        nextJti: next.jti,
      })
    )
  );

  assert.deepEqual(
    results.map((result) => result.status).sort(),
    ['reused', 'rotated']
  );
  assert.equal(await isRefreshFamilyActive(family.sessionId, userId, 0), false);
});

test('logout revokes a single session family', async (t) => {
  if (!(await requireDatabase(t))) return;
  const userId = new mongoose.Types.ObjectId().toString();
  const family = await createRefreshFamily(userId);
  const otherFamily = await createRefreshFamily(userId);
  familyIds.push(family.sessionId, otherFamily.sessionId);

  await revokeRefreshFamily(family.sessionId, userId);

  assert.equal(await isRefreshFamilyActive(family.sessionId, userId, 0), false);
  assert.equal(await isRefreshFamilyActive(otherFamily.sessionId, userId, 0), true);
});

test('a family from an older account-status version cannot refresh or authorize', async (t) => {
  if (!(await requireDatabase(t))) return;
  const userId = new mongoose.Types.ObjectId().toString();
  const family = await createRefreshFamily(userId, 4);
  familyIds.push(family.sessionId);
  const successor = createRefreshTokenIdentity();

  assert.equal(
    (await rotateRefreshFamily({
      sessionId: family.sessionId,
      userId,
      currentJti: family.jti,
      accountVersion: 5,
      nextJti: successor.jti,
    })).status,
    'invalid'
  );
  assert.equal(await isRefreshFamilyActive(family.sessionId, userId, 4), false);
  assert.equal(await isRefreshFamilyActive(family.sessionId, userId, 5), false);
});
