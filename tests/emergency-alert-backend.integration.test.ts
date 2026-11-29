import assert from 'node:assert/strict';
import { after, afterEach, test } from 'node:test';
import mongoose from 'mongoose';
import {
  assertMongoTestConfiguration,
  assertTestDatabaseIdentity,
} from './helpers/mongodb-test-setup.ts';
import { AuditLog } from '../src/models/AuditLog.ts';
import { BloodBank } from '../src/models/BloodBank.ts';
import { Donor } from '../src/models/Donor.ts';
import { EmergencyAlert } from '../src/models/EmergencyAlert.ts';
import { EmergencyAlertOutbox } from '../src/models/EmergencyAlertOutbox.ts';
import { Escalation } from '../src/models/Escalation.ts';
import { EmergencyRequest } from '../src/models/EmergencyRequest.ts';
import { Hospital } from '../src/models/Hospital.ts';
import { Inventory } from '../src/models/Inventory.ts';
import { Match } from '../src/models/Match.ts';
import { Notification } from '../src/models/Notification.ts';
import { RefreshFamily } from '../src/models/RefreshFamily.ts';
import { User } from '../src/models/User.ts';
import { createRefreshFamily } from '../src/lib/auth/refresh-family.ts';

let connectToDatabase: typeof import('../src/lib/db/mongodb.ts').connectToDatabase;
let createEmergencyRequest: typeof import('../src/lib/services/emergency.service.ts').createEmergencyRequest;
let updateEmergencyStatus: typeof import('../src/lib/services/emergency.service.ts').updateEmergencyStatus;
let runMatchingEngine: typeof import('../src/lib/services/matching.service.ts').runMatchingEngine;
let enqueueEmergencyAlertEvent: typeof import('../src/lib/services/emergency-alert.service.ts').enqueueEmergencyAlertEvent;
let processEmergencyAlertOutboxBatch: typeof import('../src/lib/services/emergency-alert.service.ts').processEmergencyAlertOutboxBatch;
let escalateTimedOutRequest: typeof import('../src/lib/services/response.service.ts').escalateTimedOutRequest;
let signAccessToken: typeof import('../src/lib/auth/jwt.ts').signAccessToken;
let listAlerts: typeof import('../src/app/api/emergency-alerts/route.ts').GET;
let listHistoryAlerts: typeof import('../src/app/api/emergency-alerts/history/route.ts').GET;
let acknowledgeAlert: typeof import('../src/app/api/emergency-alerts/[id]/acknowledge/route.ts').POST;
let accessCookieName: string;
let servicesLoaded = false;

const prefix = `emergency-alert-test-${Date.now()}`;
const created = {
  users: [] as mongoose.Types.ObjectId[],
  hospitals: [] as mongoose.Types.ObjectId[],
  donors: [] as mongoose.Types.ObjectId[],
  banks: [] as mongoose.Types.ObjectId[],
  inventory: [] as mongoose.Types.ObjectId[],
  requests: [] as mongoose.Types.ObjectId[],
  matches: [] as mongoose.Types.ObjectId[],
  refreshFamilies: [] as string[],
};

async function loadServices() {
  if (servicesLoaded) return;
  ({ connectToDatabase } = await import('../src/lib/db/mongodb.ts'));
  ({ createEmergencyRequest, updateEmergencyStatus } = await import('../src/lib/services/emergency.service.ts'));
  ({ runMatchingEngine } = await import('../src/lib/services/matching.service.ts'));
  ({ enqueueEmergencyAlertEvent, processEmergencyAlertOutboxBatch } = await import('../src/lib/services/emergency-alert.service.ts'));
  ({ escalateTimedOutRequest } = await import('../src/lib/services/response.service.ts'));
  ({ signAccessToken } = await import('../src/lib/auth/jwt.ts'));
  ({ GET: listAlerts } = await import('../src/app/api/emergency-alerts/route.ts'));
  ({ GET: listHistoryAlerts } = await import('../src/app/api/emergency-alerts/history/route.ts'));
  ({ POST: acknowledgeAlert } = await import('../src/app/api/emergency-alerts/[id]/acknowledge/route.ts'));
  ({ COOKIE_NAMES: { ACCESS_TOKEN: accessCookieName } } = await import('../src/lib/auth/cookies.ts'));
  servicesLoaded = true;
}

async function requireTestDatabase() {
  assertMongoTestConfiguration();
  await loadServices();
  await connectToDatabase();
  await assertTestDatabaseIdentity();
}

async function makeUser(role: 'HOSPITAL' | 'BLOOD_BANK' | 'DONOR' | 'ADMIN', suffix: string) {
  const user = await User.create({
    email: `${prefix}-${suffix}@example.invalid`,
    password: 'integration-test-password',
    name: `${prefix} ${suffix}`,
    phone: '9999999999',
    role,
    verificationStatus: 'VERIFIED',
  });
  created.users.push(user._id);
  return user;
}

async function makeHospital(userId: mongoose.Types.ObjectId, suffix: string) {
  const hospital = await Hospital.create({
    userId,
    name: `${prefix} Hospital ${suffix}`,
    registrationNumber: `${prefix}-${suffix}`,
    type: 'PRIVATE',
    address: 'Integration Test Address',
    city: 'Test City',
    state: 'Test State',
    pincode: '400001',
    location: { type: 'Point', coordinates: [72.8777, 19.076] },
    contactPerson: 'Test Contact',
    contactPhone: '9999999999',
    contactEmail: `${prefix}-${suffix}@example.invalid`,
    operatingHours: '24/7',
  });
  created.hospitals.push(hospital._id);
  return hospital;
}

async function makeCriticalRequest(
  hospitalUser: InstanceType<typeof User>,
  hospital: InstanceType<typeof Hospital>,
  suffix: string
) {
  const result = await createEmergencyRequest(
    {
      patientReference: `private-reference-${suffix}`,
      bloodGroup: 'A+',
      component: 'PRBC',
      quantity: 2,
      severity: 'CRITICAL',
      requiredBy: new Date(Date.now() + 60 * 60 * 1000),
      contactPerson: 'Private Contact',
      contactPhone: '8888888888',
      searchRadiusKm: 20,
    },
    hospital._id.toString(),
    hospitalUser._id.toString(),
    `${prefix}-${suffix}-idempotency`
  );
  if (result.created) created.requests.push(result.request._id);
  return result.request;
}

async function makeToken(user: InstanceType<typeof User>) {
  const family = await createRefreshFamily(user._id, user.__v);
  created.refreshFamilies.push(family.sessionId);
  return signAccessToken({
    userId: user._id.toString(),
    sessionId: family.sessionId,
    email: user.email,
    role: user.role,
    name: user.name,
    verificationStatus: user.verificationStatus,
  });
}

async function callApi(
  handler: (request: import('next/server').NextRequest, context: { params: Promise<Record<string, string>> }) => Promise<Response>,
  path: string,
  token?: string,
  method = 'GET',
  params: Record<string, string> = {}
) {
  const { NextRequest } = await import('next/server');
  const request = new NextRequest(`http://localhost${path}`, {
    method,
    headers: token ? { cookie: `${accessCookieName}=${token}` } : {},
  });
  return handler(request, { params: Promise.resolve(params) });
}

async function cleanup() {
  if (mongoose.connection.readyState !== 1) {
    if (created.users.length > 0) {
      throw new Error('Cannot clean up alert fixtures without the validated test database connection.');
    }
    return;
  }
  await assertTestDatabaseIdentity();
  await EmergencyAlertOutbox.deleteMany({ emergencyId: { $in: created.requests } });
  await EmergencyAlert.deleteMany({ emergencyId: { $in: created.requests } });
  await Notification.deleteMany({ userId: { $in: created.users } });
  await Match.deleteMany({ _id: { $in: created.matches } });
  await Donor.deleteMany({ _id: { $in: created.donors } });
  await Escalation.deleteMany({ emergencyRequestId: { $in: created.requests } });
  await EmergencyRequest.deleteMany({ _id: { $in: created.requests } });
  await AuditLog.deleteMany({ entityId: { $in: created.requests } });
  await Inventory.deleteMany({ _id: { $in: created.inventory } });
  await BloodBank.deleteMany({ _id: { $in: created.banks } });
  await Hospital.deleteMany({ _id: { $in: created.hospitals } });
  await RefreshFamily.deleteMany({ familyId: { $in: created.refreshFamilies } });
  await User.deleteMany({ _id: { $in: created.users } });
  created.users.length = 0;
  created.hospitals.length = 0;
  created.donors.length = 0;
  created.banks.length = 0;
  created.inventory.length = 0;
  created.requests.length = 0;
  created.matches.length = 0;
  created.refreshFamilies.length = 0;
}

afterEach(async () => {
  await cleanup();
});

after(async () => {
  await cleanup();
  if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
});

test('donor alerts API delivers only that donor\'s pending matching alert', async () => {
  await requireTestDatabase();
  const hospitalUser = await makeUser('HOSPITAL', 'pending-alert-owner');
  const hospital = await makeHospital(hospitalUser._id, 'pending-alert-owner');
  const emergency = await makeCriticalRequest(
    hospitalUser,
    hospital,
    'pending-donor-alert'
  );
  const donorUser = await makeUser('DONOR', 'pending-alert-donor');
  const donor = await Donor.create({
    userId: donorUser._id,
    bloodGroup: 'A+',
    address: 'Integration Test Address',
    city: 'Test City',
    state: 'Test State',
    pincode: '400001',
    location: { type: 'Point', coordinates: [72.8777, 19.076] },
    availabilityStatus: 'AVAILABLE',
    isAvailable: true,
    availabilityRadius: 20,
    emergencyNotificationsEnabled: true,
  });
  created.donors.push(donor._id);
  const match = await Match.create({
    emergencyRequestId: emergency._id,
    resourceType: 'DONOR',
    resourceId: donor._id,
    resourceUserId: donorUser._id,
    score: 90,
    rank: 1,
    factors: {
      compatibilityScore: 100,
      availabilityScore: 100,
      distanceScore: 90,
      verificationScore: 100,
      responseReliabilityScore: 80,
      urgencyScore: 90,
    },
    compatibilityType: 'EXACT',
    distanceKm: 1,
    availableQuantity: 1,
    isVerified: true,
    reasons: [],
    status: 'NOTIFIED',
  });
  created.matches.push(match._id);

  await enqueueEmergencyAlertEvent(emergency._id.toString(), 'EMERGENCY_CREATED', 0);
  assert.equal(
    await EmergencyAlert.countDocuments({
      emergencyId: emergency._id,
      recipientUserId: donorUser._id,
    }),
    0
  );
  assert.equal(
    await EmergencyAlertOutbox.countDocuments({
      emergencyId: emergency._id,
      recipientUserId: donorUser._id,
      status: 'PENDING',
    }),
    1
  );

  const response = await callApi(
    listAlerts,
    '/api/emergency-alerts',
    await makeToken(donorUser)
  );
  assert.equal(response.status, 200);
  const body = await response.json() as {
    data: Array<{
      emergencyId: string;
      recipientUserId: string;
      emergency: { component: string };
    }>;
  };
  assert.equal(body.data.length, 1);
  assert.equal(body.data[0].emergencyId, emergency._id.toString());
  assert.equal(body.data[0].recipientUserId, donorUser._id.toString());
  assert.equal(body.data[0].emergency.component, emergency.component);
  assert.equal(
    await EmergencyAlertOutbox.countDocuments({
      emergencyId: emergency._id,
      recipientUserId: donorUser._id,
      status: 'DELIVERED',
    }),
    1
  );
  assert.ok(
    await EmergencyAlertOutbox.exists({
      emergencyId: emergency._id,
      recipientUserId: hospitalUser._id,
      status: 'PENDING',
    })
  );
});

test('critical alert events are idempotent, delivered privately, and recipient scoped', async () => {
  await requireTestDatabase();
  const hospitalUser = await makeUser('HOSPITAL', 'owner');
  const adminUser = await makeUser('ADMIN', 'admin');
  const hospital = await makeHospital(hospitalUser._id, 'owner');
  const emergency = await makeCriticalRequest(hospitalUser, hospital, 'delivery');

  const bankUser = await makeUser('BLOOD_BANK', 'bank');
  const bank = await BloodBank.create({
    userId: bankUser._id,
    name: `${prefix} Blood Bank`,
    licenseNumber: `${prefix}-license`,
    type: 'STANDALONE',
    address: 'Integration Test Address',
    city: 'Test City',
    state: 'Test State',
    pincode: '400001',
    location: { type: 'Point', coordinates: [72.8777, 19.076] },
    contactPerson: 'Test Contact',
    contactPhone: '9999999999',
    contactEmail: `${prefix}-bank@example.invalid`,
    operatingHours: '24/7',
    operationalStatus: 'OPEN',
    componentCapabilities: ['PRBC'],
  });
  created.banks.push(bank._id);
  const inventory = await Inventory.create({
    bloodBankId: bank._id,
    bloodGroup: 'A+',
    component: 'PRBC',
    availableUnits: 4,
    reservedUnits: 0,
    totalUnits: 4,
    lastUpdated: new Date(),
  });
  created.inventory.push(inventory._id);
  const match = await Match.create({
    emergencyRequestId: emergency._id,
    resourceType: 'BLOOD_BANK',
    resourceId: bank._id,
    resourceUserId: bankUser._id,
    score: 90,
    rank: 1,
    factors: {
      compatibilityScore: 100,
      availabilityScore: 100,
      distanceScore: 90,
      verificationScore: 100,
      responseReliabilityScore: 80,
      urgencyScore: 90,
    },
    compatibilityType: 'EXACT',
    distanceKm: 1,
    availableQuantity: 4,
    isVerified: true,
    reasons: [],
    status: 'NOTIFIED',
  });
  created.matches.push(match._id);

  await enqueueEmergencyAlertEvent(emergency._id.toString(), 'EMERGENCY_CREATED', 0);
  await enqueueEmergencyAlertEvent(emergency._id.toString(), 'EMERGENCY_CREATED', 0);
  assert.equal(
    await EmergencyAlertOutbox.countDocuments({
      emergencyId: emergency._id,
      eventType: 'CRITICAL_CREATED',
    }),
    3
  );

  const [firstBatch, secondBatch] = await Promise.all([
    processEmergencyAlertOutboxBatch(10),
    processEmergencyAlertOutboxBatch(10),
  ]);
  assert.equal(firstBatch.claimed + secondBatch.claimed, 3);
  assert.equal(firstBatch.delivered + secondBatch.delivered, 3);
  assert.equal(firstBatch.retried + secondBatch.retried, 0);
  assert.equal(firstBatch.suppressed + secondBatch.suppressed, 0);
  assert.equal(await EmergencyAlert.countDocuments({ emergencyId: emergency._id }), 3);
  assert.equal(
    await Notification.countDocuments({
      userId: { $in: [hospitalUser._id, adminUser._id, bankUser._id] },
      referenceType: 'EMERGENCY_ALERT',
    }),
    3
  );
  const alertIndexes = await Notification.collection.indexes();
  assert.ok(alertIndexes.some((index) =>
    index.unique === true &&
    index.key.type === 1 &&
    index.partialFilterExpression?.referenceType === 'EMERGENCY_ALERT'
  ));

  const ownAlerts = await (await import('../src/lib/services/emergency-alert.service.ts'))
    .listActiveEmergencyAlerts(hospitalUser._id.toString());
  assert.equal(ownAlerts.length, 1);
  assert.equal(ownAlerts[0].emergency.requestDisplayId, emergency.requestId);
  assert.equal(ownAlerts[0].emergency.component, emergency.component);
  assert.equal('patientReference' in ownAlerts[0].emergency, false);
  const message = (await Notification.findOne({ userId: hospitalUser._id, referenceType: 'EMERGENCY_ALERT' }))?.message;
  assert.ok(message);
  assert.equal(message.includes('private-reference'), false);
  assert.equal(message.includes('8888888888'), false);

  const adminToken = await makeToken(adminUser);
  const unauthenticated = await callApi(listAlerts, '/api/emergency-alerts');
  assert.equal(unauthenticated.status, 401);
  const listResponse = await callApi(listAlerts, '/api/emergency-alerts', adminToken);
  assert.equal(listResponse.status, 200);
  const listBody = await listResponse.json() as {
    data: Array<{ recipientUserId: string; emergency: { component: string } }>;
  };
  assert.equal(listBody.data.length, 1);
  assert.equal(listBody.data[0].recipientUserId, adminUser._id.toString());
  assert.equal(listBody.data[0].emergency.component, emergency.component);

  const adminAlert = await EmergencyAlert.findOne({
    emergencyId: emergency._id,
    recipientUserId: adminUser._id,
  });
  const hospitalAlert = await EmergencyAlert.findOne({
    emergencyId: emergency._id,
    recipientUserId: hospitalUser._id,
  });
  assert.ok(adminAlert);
  assert.ok(hospitalAlert);
  const acknowledged = await callApi(
    acknowledgeAlert,
    `/api/emergency-alerts/${adminAlert._id}/acknowledge`,
    adminToken,
    'POST',
    { id: adminAlert._id.toString() }
  );
  assert.equal(acknowledged.status, 200);
  const ackBody = await acknowledged.json() as { data: { status: string } };
  assert.equal(ackBody.data.status, 'ACKNOWLEDGED');

  const crossRecipientAck = await callApi(
    acknowledgeAlert,
    `/api/emergency-alerts/${hospitalAlert._id}/acknowledge`,
    adminToken,
    'POST',
    { id: hospitalAlert._id.toString() }
  );
  assert.equal(crossRecipientAck.status, 404);
});

test('outbox delivery failures are retried with sanitized failure codes', async () => {
  await requireTestDatabase();
  const hospitalUser = await makeUser('HOSPITAL', 'retry-owner');
  await makeUser('ADMIN', 'retry-admin');
  const hospital = await makeHospital(hospitalUser._id, 'retry-owner');
  const emergency = await makeCriticalRequest(hospitalUser, hospital, 'retry');
  const firstOutbox = await EmergencyAlertOutbox.findOne({ emergencyId: emergency._id });
  assert.ok(firstOutbox);

  const originalDescriptor = Object.getOwnPropertyDescriptor(EmergencyAlert, 'create');
  const originalCreate = EmergencyAlert.create.bind(EmergencyAlert);
  Object.defineProperty(EmergencyAlert, 'create', {
    configurable: true,
    value: async () => {
      throw new Error('private database failure detail');
    },
  });
  try {
    const result = await processEmergencyAlertOutboxBatch(1);
    assert.equal(result.retried, 1);
  } finally {
    if (originalDescriptor) {
      Object.defineProperty(EmergencyAlert, 'create', originalDescriptor);
    } else {
      Object.defineProperty(EmergencyAlert, 'create', {
        configurable: true,
        value: originalCreate,
      });
    }
  }

  const retried = await EmergencyAlertOutbox.findById(firstOutbox._id);
  assert.equal(retried?.status, 'RETRY');
  assert.equal(retried?.attempts, 1);
  assert.equal(retried?.lastFailureCode, 'DELIVERY_ERROR');
  assert.equal(JSON.stringify(retried?.toObject()).includes('private database failure detail'), false);

  await EmergencyAlertOutbox.updateOne(
    { _id: firstOutbox._id },
    { $set: { availableAt: new Date(Date.now() - 1000) } }
  );
  const recovered = await processEmergencyAlertOutboxBatch(1);
  assert.equal(recovered.delivered, 1);
  assert.equal((await EmergencyAlertOutbox.findById(firstOutbox._id))?.status, 'DELIVERED');
  await processEmergencyAlertOutboxBatch(100);
});

test('terminal cancellation suppresses pending events and prevents delayed alert creation', async () => {
  await requireTestDatabase();
  const hospitalUser = await makeUser('HOSPITAL', 'cancel-owner');
  await makeUser('ADMIN', 'cancel-admin');
  const hospital = await makeHospital(hospitalUser._id, 'cancel-owner');
  const emergency = await makeCriticalRequest(hospitalUser, hospital, 'cancel');
  const firstDelivery = await processEmergencyAlertOutboxBatch(1);
  assert.equal(firstDelivery.delivered, 1);
  const deliveredOutbox = await EmergencyAlertOutbox.findOne({
    emergencyId: emergency._id,
    status: 'DELIVERED',
  });
  assert.ok(deliveredOutbox);
  const deliveredAlert = await EmergencyAlert.findOne({
    idempotencyKey: deliveredOutbox.idempotencyKey,
  });
  assert.ok(deliveredAlert);

  await updateEmergencyStatus(
    emergency._id.toString(),
    'CANCELLED',
    hospitalUser._id.toString(),
    'Test cancellation'
  );

  const pendingEventCount = await EmergencyAlertOutbox.countDocuments({
    emergencyId: emergency._id,
  });
  assert.ok(pendingEventCount >= 2);
  assert.equal(
    await EmergencyAlertOutbox.countDocuments({
      emergencyId: emergency._id,
      status: 'SUPPRESSED',
      lastFailureCode: 'EMERGENCY_TERMINAL',
    }),
    pendingEventCount - 1
  );
  assert.equal((await EmergencyAlert.findById(deliveredAlert._id))?.status, 'RESOLVED');

  await EmergencyAlertOutbox.updateOne(
    { _id: deliveredOutbox._id },
    { $set: { status: 'PENDING', availableAt: new Date() } }
  );
  await processEmergencyAlertOutboxBatch(10);
  assert.equal((await EmergencyAlert.findById(deliveredAlert._id))?.status, 'RESOLVED');
  assert.equal(
    await EmergencyAlertOutbox.countDocuments({
      emergencyId: emergency._id,
      status: { $ne: 'SUPPRESSED' },
    }),
    0
  );
});

test('expired emergencies resolve active and acknowledged alerts and suppress delayed outbox delivery', async () => {
  await requireTestDatabase();
  const hospitalUser = await makeUser('HOSPITAL', 'expiry-owner');
  const adminUser = await makeUser('ADMIN', 'expiry-admin');
  const hospital = await makeHospital(hospitalUser._id, 'expiry-owner');
  const emergency = await makeCriticalRequest(hospitalUser, hospital, 'expiry');
  const bankUser = await makeUser('BLOOD_BANK', 'expiry-bank');
  const bank = await BloodBank.create({
    userId: bankUser._id,
    name: `${prefix} Expiry Blood Bank`,
    licenseNumber: `${prefix}-expiry-license`,
    type: 'STANDALONE',
    address: 'Integration Test Address',
    city: 'Test City',
    state: 'Test State',
    pincode: '400001',
    location: { type: 'Point', coordinates: [72.8777, 19.076] },
    contactPerson: 'Test Contact',
    contactPhone: '9999999999',
    contactEmail: `${prefix}-expiry-bank@example.invalid`,
    operatingHours: '24/7',
    operationalStatus: 'OPEN',
    componentCapabilities: ['PRBC'],
  });
  created.banks.push(bank._id);
  const expiryRecipientIds = [hospitalUser._id, adminUser._id, bankUser._id];
  const expiryRecipientIdStrings = expiryRecipientIds.map((id) => id.toString()).sort();
  const inventory = await Inventory.create({
    bloodBankId: bank._id,
    bloodGroup: 'A+',
    component: 'PRBC',
    availableUnits: 4,
    reservedUnits: 0,
    totalUnits: 4,
    lastUpdated: new Date(),
  });
  created.inventory.push(inventory._id);
  const match = await Match.create({
    emergencyRequestId: emergency._id,
    resourceType: 'BLOOD_BANK',
    resourceId: bank._id,
    resourceUserId: bankUser._id,
    score: 90,
    rank: 1,
    factors: {
      compatibilityScore: 100,
      availabilityScore: 100,
      distanceScore: 90,
      verificationScore: 100,
      responseReliabilityScore: 80,
      urgencyScore: 90,
    },
    compatibilityType: 'EXACT',
    distanceKm: 1,
    availableQuantity: 4,
    isVerified: true,
    reasons: [],
    status: 'NOTIFIED',
  });
  created.matches.push(match._id);
  await enqueueEmergencyAlertEvent(emergency._id.toString(), 'EMERGENCY_CREATED', 0);
  await enqueueEmergencyAlertEvent(emergency._id.toString(), 'EMERGENCY_CREATED', 0);
  const ownOutboxes = await EmergencyAlertOutbox.find({
    emergencyId: emergency._id,
    recipientUserId: { $in: expiryRecipientIds },
  }).select('recipientUserId').lean();
  assert.equal(ownOutboxes.length, expiryRecipientIds.length);
  assert.deepEqual(
    ownOutboxes.map((outbox) => outbox.recipientUserId.toString()).sort(),
    expiryRecipientIdStrings
  );

  const firstDelivery = await processEmergencyAlertOutboxBatch(2, emergency._id.toString());
  assert.equal(firstDelivery.delivered, 2);

  const deliveredAlerts = await EmergencyAlert.find({
    emergencyId: emergency._id,
    recipientUserId: { $in: expiryRecipientIds },
  });
  assert.equal(deliveredAlerts.length, 2);
  await EmergencyAlert.updateOne(
    { _id: deliveredAlerts[1]._id },
    { $set: { status: 'ACKNOWLEDGED', acknowledgedAt: new Date() } }
  );
  assert.equal(
    await EmergencyAlert.countDocuments({ emergencyId: emergency._id, status: 'ACTIVE' }),
    1
  );
  assert.equal(
    await EmergencyAlert.countDocuments({ emergencyId: emergency._id, status: 'ACKNOWLEDGED' }),
    1
  );
  await EmergencyRequest.updateOne(
    { _id: emergency._id },
    { $set: { requiredBy: new Date(Date.now() - 1000) } }
  );

  const delayedOutbox = await EmergencyAlertOutbox.findOne({
    emergencyId: emergency._id,
    status: 'PENDING',
    recipientUserId: { $in: expiryRecipientIds },
  });
  assert.ok(delayedOutbox);
  const notificationCountBefore = await Notification.countDocuments({
    referenceType: 'EMERGENCY_ALERT',
    userId: { $in: expiryRecipientIds },
  });

  const expiredDelivery = await processEmergencyAlertOutboxBatch(10, emergency._id.toString());
  assert.equal(expiredDelivery.delivered, 0);
  assert.equal(expiredDelivery.claimed, 0);
  const suppressedDelayed = await EmergencyAlertOutbox.findById(delayedOutbox._id);
  assert.equal(suppressedDelayed?.status, 'SUPPRESSED');
  assert.equal(suppressedDelayed?.lastFailureCode, 'EMERGENCY_EXPIRED');
  const resolvedAlerts = await EmergencyAlert.find({
    emergencyId: emergency._id,
    recipientUserId: { $in: expiryRecipientIds },
  });
  assert.equal(resolvedAlerts.length, deliveredAlerts.length);
  assert.ok(resolvedAlerts.every((alert) =>
    alert.status === 'RESOLVED' && alert.resolutionReason === 'EXPIRED'
  ));
  assert.equal(
    await EmergencyAlertOutbox.countDocuments({
      emergencyId: emergency._id,
      recipientUserId: { $in: expiryRecipientIds },
      status: { $in: ['PENDING', 'RETRY', 'PROCESSING'] },
    }),
    0
  );

  await EmergencyAlertOutbox.updateOne(
    { _id: delayedOutbox._id },
    { $set: { status: 'RETRY', availableAt: new Date() } }
  );
  await processEmergencyAlertOutboxBatch(10, emergency._id.toString());
  assert.equal(await EmergencyAlert.countDocuments({ emergencyId: emergency._id }), deliveredAlerts.length);
  assert.equal(
    await EmergencyAlert.countDocuments({
      emergencyId: emergency._id,
      status: { $in: ['ACTIVE', 'ACKNOWLEDGED'] },
    }),
    0
  );
  assert.equal(
    await Notification.countDocuments({
      referenceType: 'EMERGENCY_ALERT',
      userId: { $in: expiryRecipientIds },
    }),
    notificationCountBefore
  );

  const previouslyDelivered = await EmergencyAlertOutbox.findOne({
    emergencyId: emergency._id,
    status: 'DELIVERED',
    recipientUserId: { $in: expiryRecipientIds },
  });
  assert.ok(previouslyDelivered);
  await EmergencyAlertOutbox.updateOne(
    { _id: previouslyDelivered._id },
    { $set: { status: 'RETRY', availableAt: new Date() } }
  );
  await processEmergencyAlertOutboxBatch(10, emergency._id.toString());
  assert.equal(await EmergencyAlert.countDocuments({ emergencyId: emergency._id }), deliveredAlerts.length);
  assert.equal(
    await EmergencyAlert.countDocuments({
      emergencyId: emergency._id,
      recipientUserId: { $in: expiryRecipientIds },
      status: { $in: ['ACTIVE', 'ACKNOWLEDGED'] },
    }),
    0
  );
});

test('resolved alert history is authenticated and scoped to each recipient', async () => {
  await requireTestDatabase();
  const hospitalUser = await makeUser('HOSPITAL', 'history-owner');
  const adminUser = await makeUser('ADMIN', 'history-admin');
  const hospital = await makeHospital(hospitalUser._id, 'history-owner');
  const emergency = await makeCriticalRequest(hospitalUser, hospital, 'history');
  await processEmergencyAlertOutboxBatch(100);
  await updateEmergencyStatus(
    emergency._id.toString(),
    'CANCELLED',
    hospitalUser._id.toString(),
    'History test cancellation'
  );

  const unauthenticated = await callApi(
    listHistoryAlerts,
    '/api/emergency-alerts/history'
  );
  assert.equal(unauthenticated.status, 401);

  const adminHistory = await callApi(
    listHistoryAlerts,
    '/api/emergency-alerts/history',
    await makeToken(adminUser)
  );
  const hospitalHistory = await callApi(
    listHistoryAlerts,
    '/api/emergency-alerts/history',
    await makeToken(hospitalUser)
  );
  const adminBody = await adminHistory.json() as { data: Array<{ recipientUserId: string; status: string }> };
  const hospitalBody = await hospitalHistory.json() as { data: Array<{ recipientUserId: string; status: string }> };
  assert.equal(adminBody.data.length, 1);
  assert.equal(adminBody.data[0].recipientUserId, adminUser._id.toString());
  assert.equal(adminBody.data[0].status, 'RESOLVED');
  assert.equal(hospitalBody.data.length, 1);
  assert.equal(hospitalBody.data[0].recipientUserId, hospitalUser._id.toString());
  assert.equal(hospitalBody.data[0].status, 'RESOLVED');

  const activeAlerts = await callApi(
    listAlerts,
    '/api/emergency-alerts',
    await makeToken(adminUser)
  );
  const activeBody = await activeAlerts.json() as { data: unknown[] };
  assert.deepEqual(activeBody.data, []);
});

test('timeout escalation and no-resource matching produce deterministic events', async () => {
  await requireTestDatabase();
  const hospitalUser = await makeUser('HOSPITAL', 'events-owner');
  await makeUser('ADMIN', 'events-admin');
  const hospital = await makeHospital(hospitalUser._id, 'events-owner');
  hospital.location = { type: 'Point', coordinates: [140, 70] };
  await hospital.save();
  const emergency = await makeCriticalRequest(hospitalUser, hospital, 'events');

  emergency.component = 'FFP';
  emergency.searchRadiusKm = 1;
  emergency.status = 'RESOURCES_NOTIFIED';
  emergency.responseDeadline = new Date(Date.now() - 1000);
  await emergency.save();
  const escalation = await escalateTimedOutRequest(
    emergency._id.toString(),
    hospitalUser._id.toString(),
    true
  );
  assert.equal(escalation.matches.length, 0);

  const types = await EmergencyAlertOutbox.distinct('eventType', {
    emergencyId: emergency._id,
  });
  assert.deepEqual(types.sort(), ['CRITICAL_CREATED', 'ESCALATED', 'NO_RESOURCES']);
});

test('critical timeout escalation cannot extend the response window past required-by', async () => {
  await requireTestDatabase();
  const hospitalUser = await makeUser('HOSPITAL', 'deadline-cap-owner');
  const hospital = await makeHospital(hospitalUser._id, 'deadline-cap-owner');
  const emergency = await makeCriticalRequest(hospitalUser, hospital, 'deadline-cap');
  const requiredBy = new Date(Date.now() + 2 * 60 * 1000);
  emergency.requiredBy = requiredBy;
  emergency.responseTimeoutMinutes = 15;
  emergency.searchRadiusKm = 100;
  emergency.status = 'RESOURCES_NOTIFIED';
  emergency.responseDeadline = new Date(Date.now() - 1000);
  await emergency.save();

  const result = await escalateTimedOutRequest(
    emergency._id.toString(),
    hospitalUser._id.toString()
  );

  assert.equal(result.request?.responseDeadline?.getTime(), requiredBy.getTime());
});

test('critical matching uses the configured response window capped by required-by', async () => {
  await requireTestDatabase();
  const hospitalUser = await makeUser('HOSPITAL', 'initial-deadline-owner');
  const hospital = await makeHospital(hospitalUser._id, 'initial-deadline-owner');
  const donorUser = await makeUser('DONOR', 'initial-deadline-donor');
  const donor = await Donor.create({
    userId: donorUser._id,
    bloodGroup: 'A+',
    address: 'Integration Test Address',
    city: 'Test City',
    state: 'Test State',
    pincode: '400001',
    location: { type: 'Point', coordinates: [72.8777, 19.076] },
    availabilityStatus: 'AVAILABLE',
    isAvailable: true,
    availabilityRadius: 20,
    emergencyNotificationsEnabled: true,
  });
  created.donors.push(donor._id);
  const emergency = await makeCriticalRequest(
    hospitalUser,
    hospital,
    'initial-deadline'
  );
  const requiredBy = new Date(Date.now() + 2 * 60 * 1000);
  emergency.requiredBy = requiredBy;
  await emergency.save();

  const matches = await runMatchingEngine(
    emergency._id.toString(),
    hospitalUser._id.toString()
  );
  assert.ok(matches.length > 0);

  const updatedEmergency = await EmergencyRequest.findById(emergency._id);
  assert.equal(updatedEmergency?.responseTimeoutMinutes, 15);
  assert.equal(updatedEmergency?.responseDeadline?.getTime(), requiredBy.getTime());
});
