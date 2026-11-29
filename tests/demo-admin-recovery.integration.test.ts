import assert from 'node:assert/strict';
import { after, afterEach, test } from 'node:test';
import mongoose from 'mongoose';
import {
  assertMongoTestConfiguration,
  assertTestDatabaseIdentity,
} from './helpers/mongodb-test-setup.ts';
import { DEMO_ADMIN_EMAIL } from '../src/lib/config/demo-admin-recovery.ts';
import { comparePasswords, hashPassword } from '../src/lib/auth/password.ts';
import { createRefreshFamily, isRefreshFamilyActive } from '../src/lib/auth/refresh-family.ts';
import { RefreshFamily } from '../src/models/RefreshFamily.ts';
import { User } from '../src/models/User.ts';

let connectToDatabase: typeof import('../src/lib/db/mongodb.ts').connectToDatabase;
let inspectDemoAdminRecoveryPlan: typeof import('../src/lib/services/demo-admin-recovery.service.ts').inspectDemoAdminRecoveryPlan;
let recoverDemoAdminAccount: typeof import('../src/lib/services/demo-admin-recovery.service.ts').recoverDemoAdminAccount;
let serviceLoaded = false;
const fixtureUserIds: mongoose.Types.ObjectId[] = [];
const prefix = `admin-recovery-test-${Date.now()}`;

async function loadService(): Promise<void> {
  if (serviceLoaded) return;
  ({ connectToDatabase } = await import('../src/lib/db/mongodb.ts'));
  ({ inspectDemoAdminRecoveryPlan, recoverDemoAdminAccount } =
    await import('../src/lib/services/demo-admin-recovery.service.ts'));
  serviceLoaded = true;
}

async function requireTestDatabase(): Promise<void> {
  assertMongoTestConfiguration();
  await loadService();
  await connectToDatabase();
  await assertTestDatabaseIdentity();
}

async function createUser(input: {
  email: string;
  role: 'ADMIN' | 'DONOR' | 'HOSPITAL' | 'BLOOD_BANK';
  verificationStatus?: 'PENDING' | 'VERIFIED' | 'REJECTED' | 'SUSPENDED';
  isActive?: boolean;
  password?: string;
}) {
  const user = await User.create({
    email: input.email,
    password: await hashPassword(input.password || 'synthetic-fixture-password'),
    name: `${prefix} Fixture`,
    phone: '0000000000',
    role: input.role,
    verificationStatus: input.verificationStatus || 'VERIFIED',
    isActive: input.isActive ?? true,
  });
  fixtureUserIds.push(user._id);
  return user;
}

async function assertNoAdminFixtures(): Promise<void> {
  assert.equal(
    await User.countDocuments({ role: 'ADMIN' }),
    0,
    'The isolated test database must not contain unrelated admin fixtures.'
  );
}

afterEach(async () => {
  if (fixtureUserIds.length === 0) return;
  if (mongoose.connection.readyState !== 1) {
    throw new Error('Cannot clean up synthetic admin-recovery fixtures without the validated test connection.');
  }
  await assertTestDatabaseIdentity();
  await RefreshFamily.deleteMany({ userId: { $in: fixtureUserIds } });
  await User.deleteMany({ _id: { $in: fixtureUserIds } });
  fixtureUserIds.length = 0;
});

after(async () => {
  if (fixtureUserIds.length > 0) {
    throw new Error('Admin-recovery synthetic fixtures were not cleaned up.');
  }
  if (mongoose.connection.readyState !== 0) {
    await assertTestDatabaseIdentity();
    await mongoose.disconnect();
  }
});

test('creates one hashed admin only when no admin exists and preserves other roles', async () => {
  await requireTestDatabase();
  await assertNoAdminFixtures();
  const preservedUsers = await Promise.all([
    createUser({ email: `${prefix}-donor@example.invalid`, role: 'DONOR', verificationStatus: 'PENDING' }),
    createUser({ email: `${prefix}-hospital@example.invalid`, role: 'HOSPITAL' }),
    createUser({ email: `${prefix}-bank@example.invalid`, role: 'BLOOD_BANK' }),
  ]);
  const before = preservedUsers.map((user) => ({
    id: user._id.toString(),
    role: user.role,
    verificationStatus: user.verificationStatus,
    passwordIsUnchanged: true,
    version: user.__v,
  })).sort((left, right) => left.id.localeCompare(right.id));

  assert.deepEqual(await inspectDemoAdminRecoveryPlan(), { action: 'CREATE' });
  const result = await recoverDemoAdminAccount('CREATE', 'synthetic-new-admin-password');
  fixtureUserIds.push(new mongoose.Types.ObjectId(result.userId));

  assert.equal(result.email, DEMO_ADMIN_EMAIL);
  const createdAdmin = await User.findById(result.userId).select('+password');
  assert.ok(createdAdmin);
  assert.equal(createdAdmin.role, 'ADMIN');
  assert.equal(createdAdmin.verificationStatus, 'VERIFIED');
  assert.equal(createdAdmin.isActive, true);
  assert.equal(await comparePasswords('synthetic-new-admin-password', createdAdmin.password), true);

  const preservedAfter = await User.find({ _id: { $in: preservedUsers.map((user) => user._id) } })
    .select('+password')
    .sort({ _id: 1 })
    .lean();
  const preservedSnapshot = await Promise.all(
    preservedAfter.map(async (user) => ({
      id: user._id.toString(),
      role: user.role,
      verificationStatus: user.verificationStatus,
      passwordIsUnchanged: await comparePasswords('synthetic-fixture-password', user.password),
      version: user.__v,
    }))
  );
  assert.deepEqual(preservedSnapshot, before);
});

test('resets only the single active verified canonical admin and revokes its sessions', async () => {
  await requireTestDatabase();
  await assertNoAdminFixtures();
  const admin = await createUser({
    email: DEMO_ADMIN_EMAIL,
    role: 'ADMIN',
    password: 'synthetic-old-admin-password',
  });
  const sessionOne = await createRefreshFamily(admin._id, admin.__v);
  const sessionTwo = await createRefreshFamily(admin._id, admin.__v);

  assert.equal(await isRefreshFamilyActive(sessionOne.sessionId, admin._id.toString(), admin.__v), true);
  assert.equal(await isRefreshFamilyActive(sessionTwo.sessionId, admin._id.toString(), admin.__v), true);
  assert.deepEqual(await inspectDemoAdminRecoveryPlan(), { action: 'RESET' });

  const result = await recoverDemoAdminAccount('RESET', 'synthetic-reset-admin-password');
  const resetAdmin = await User.findById(admin._id).select('+password');
  assert.equal(result.action, 'RESET');
  assert.ok(resetAdmin);
  assert.equal(resetAdmin.role, 'ADMIN');
  assert.equal(resetAdmin.verificationStatus, 'VERIFIED');
  assert.equal(resetAdmin.isActive, true);
  assert.equal(resetAdmin.__v, admin.__v + 1);
  assert.equal(await comparePasswords('synthetic-reset-admin-password', resetAdmin.password), true);
  assert.equal(await comparePasswords('synthetic-old-admin-password', resetAdmin.password), false);
  assert.equal(await isRefreshFamilyActive(sessionOne.sessionId, admin._id.toString(), admin.__v), false);
  assert.equal(await isRefreshFamilyActive(sessionTwo.sessionId, admin._id.toString(), admin.__v), false);

  const revokedFamilies = await RefreshFamily.find({
    familyId: { $in: [sessionOne.sessionId, sessionTwo.sessionId] },
  }).lean();
  assert.equal(revokedFamilies.length, 2);
  assert.ok(revokedFamilies.every((family) => family.revokedAt !== null));
});

test('refuses to create a second admin when a different admin already exists', async () => {
  await requireTestDatabase();
  await assertNoAdminFixtures();
  const existingAdmin = await createUser({
    email: `${prefix}-other-admin@example.invalid`,
    role: 'ADMIN',
  });
  const originalVersion = existingAdmin.__v;

  await assert.rejects(inspectDemoAdminRecoveryPlan(), /manual review/);
  await assert.rejects(
    recoverDemoAdminAccount('CREATE', 'synthetic-new-admin-password'),
    /manual review/
  );

  const unchanged = await User.findById(existingAdmin._id).select('+password');
  assert.ok(unchanged);
  assert.equal(await comparePasswords('synthetic-fixture-password', unchanged.password), true);
  assert.equal(unchanged.__v, originalVersion);
  assert.equal(await User.countDocuments({ role: 'ADMIN' }), 1);
});

test('refuses a conflicting non-admin account at the canonical email without promoting it', async () => {
  await requireTestDatabase();
  await assertNoAdminFixtures();
  const donor = await createUser({
    email: DEMO_ADMIN_EMAIL,
    role: 'DONOR',
    verificationStatus: 'PENDING',
  });
  const originalVersion = donor.__v;

  await assert.rejects(inspectDemoAdminRecoveryPlan(), /non-admin account/);
  await assert.rejects(
    recoverDemoAdminAccount('CREATE', 'synthetic-new-admin-password'),
    /non-admin account/
  );

  const unchanged = await User.findById(donor._id).select('+password');
  assert.ok(unchanged);
  assert.equal(unchanged.role, 'DONOR');
  assert.equal(unchanged.verificationStatus, 'PENDING');
  assert.equal(await comparePasswords('synthetic-fixture-password', unchanged.password), true);
  assert.equal(unchanged.__v, originalVersion);
});

test('refuses unverified canonical admin accounts', async () => {
  await requireTestDatabase();
  await assertNoAdminFixtures();
  const admin = await createUser({
    email: DEMO_ADMIN_EMAIL,
    role: 'ADMIN',
    verificationStatus: 'PENDING',
  });
  const originalVersion = admin.__v;

  await assert.rejects(inspectDemoAdminRecoveryPlan(), /not active and verified/);
  await assert.rejects(
    recoverDemoAdminAccount('RESET', 'synthetic-reset-admin-password'),
    /not active and verified/
  );

  const unchanged = await User.findById(admin._id).select('+password');
  assert.ok(unchanged);
  assert.equal(await comparePasswords('synthetic-fixture-password', unchanged.password), true);
  assert.equal(unchanged.__v, originalVersion);
});

test('refuses inactive canonical admin accounts', async () => {
  await requireTestDatabase();
  await assertNoAdminFixtures();
  const admin = await createUser({
    email: DEMO_ADMIN_EMAIL,
    role: 'ADMIN',
    isActive: false,
  });
  const originalVersion = admin.__v;

  await assert.rejects(inspectDemoAdminRecoveryPlan(), /not active and verified/);
  await assert.rejects(
    recoverDemoAdminAccount('RESET', 'synthetic-reset-admin-password'),
    /not active and verified/
  );

  const unchanged = await User.findById(admin._id).select('+password');
  assert.ok(unchanged);
  assert.equal(unchanged.isActive, false);
  assert.equal(await comparePasswords('synthetic-fixture-password', unchanged.password), true);
  assert.equal(unchanged.__v, originalVersion);
});

test('aborts if the account state changes after the operator confirms the inspected plan', async () => {
  await requireTestDatabase();
  await assertNoAdminFixtures();
  const admin = await createUser({
    email: DEMO_ADMIN_EMAIL,
    role: 'ADMIN',
    password: 'synthetic-old-admin-password',
  });
  const originalVersion = admin.__v;

  await assert.rejects(
    recoverDemoAdminAccount('CREATE', 'synthetic-reset-admin-password'),
    /state changed after confirmation/
  );

  const unchanged = await User.findById(admin._id).select('+password');
  assert.ok(unchanged);
  assert.equal(await comparePasswords('synthetic-old-admin-password', unchanged.password), true);
  assert.equal(unchanged.__v, originalVersion);
});

test('transaction rollback preserves account and sessions if session revocation fails', async () => {
  await requireTestDatabase();
  await assertNoAdminFixtures();
  const admin = await createUser({
    email: DEMO_ADMIN_EMAIL,
    role: 'ADMIN',
    password: 'synthetic-old-admin-password',
  });
  const family = await createRefreshFamily(admin._id, admin.__v);
  const originalVersion = admin.__v;
  const originalUpdateMany = RefreshFamily.updateMany;

  RefreshFamily.updateMany = (() => {
    throw new Error('synthetic session-revocation failure');
  }) as typeof RefreshFamily.updateMany;

  try {
    await assert.rejects(
      recoverDemoAdminAccount('RESET', 'synthetic-reset-admin-password'),
      /synthetic session-revocation failure/
    );
  } finally {
    RefreshFamily.updateMany = originalUpdateMany;
  }

  const unchanged = await User.findById(admin._id).select('+password');
  assert.ok(unchanged);
  assert.equal(await comparePasswords('synthetic-old-admin-password', unchanged.password), true);
  assert.equal(unchanged.__v, originalVersion);
  assert.equal(await isRefreshFamilyActive(family.sessionId, admin._id.toString(), admin.__v), true);
  const storedFamily = await RefreshFamily.findOne({ familyId: family.sessionId }).lean();
  assert.equal(storedFamily?.revokedAt, null);
});
