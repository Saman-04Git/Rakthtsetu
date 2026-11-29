import assert from 'node:assert/strict';
import { test, after } from 'node:test';
import mongoose from 'mongoose';
import {
  assertMongoTestConfiguration,
  assertTestDatabaseIdentity,
} from './helpers/mongodb-test-setup.ts';
import { User } from '../src/models/User.ts';
import { Hospital } from '../src/models/Hospital.ts';
import { BloodBank } from '../src/models/BloodBank.ts';
import { Donor } from '../src/models/Donor.ts';
import { Inventory } from '../src/models/Inventory.ts';
import { EmergencyRequest } from '../src/models/EmergencyRequest.ts';
import { Match } from '../src/models/Match.ts';
import { Reservation } from '../src/models/Reservation.ts';
import { Notification } from '../src/models/Notification.ts';
import { AuditLog } from '../src/models/AuditLog.ts';
import { RefreshFamily } from '../src/models/RefreshFamily.ts';
import { createRefreshFamily } from '../src/lib/auth/refresh-family.ts';

let connectToDatabase: typeof import('../src/lib/db/mongodb.ts').connectToDatabase;
let respondToMatch: typeof import('../src/lib/services/matching.service.ts').respondToMatch;
let addMatchResponseAvailability: typeof import('../src/lib/services/matching.service.ts').addMatchResponseAvailability;
let reserveAcceptedMatch: typeof import('../src/lib/services/reservation.service.ts').reserveAcceptedMatch;
let signAccessToken: typeof import('../src/lib/auth/jwt.ts').signAccessToken;
let listEmergencies: typeof import('../src/app/api/emergencies/route.ts').GET;
let getEmergency: typeof import('../src/app/api/emergencies/[id]/route.ts').GET;
let updateEmergency: typeof import('../src/app/api/emergencies/[id]/route.ts').PATCH;
let updateEmergencyStatus: typeof import('../src/app/api/emergencies/[id]/status/route.ts').PATCH;
let releaseInventoryReservation: typeof import('../src/app/api/inventory/release/route.ts').POST;
let confirmReceipt: typeof import('../src/app/api/emergencies/[id]/receipt/route.ts').POST;
let selectResource: typeof import('../src/app/api/emergencies/[id]/select/route.ts').POST;
let getAnalytics: typeof import('../src/app/api/analytics/route.ts').GET;
let getCommandCenter: typeof import('../src/app/api/command-center/route.ts').GET;
let getResourceMatches: typeof import('../src/app/api/matches/route.ts').GET;
let getDonorDashboard: typeof import('../src/app/api/donor/dashboard/route.ts').GET;
let getEmergencyMatches: typeof import('../src/app/api/emergencies/[id]/matches/route.ts').GET;
let getEmergencyTimeline: typeof import('../src/app/api/emergencies/[id]/timeline/route.ts').GET;
let cookieName: typeof import('../src/lib/auth/cookies.ts').COOKIE_NAMES.ACCESS_TOKEN;
let servicesLoaded = false;

async function loadServices() {
  if (servicesLoaded) return;
  ({ connectToDatabase } = await import('../src/lib/db/mongodb.ts'));
  ({ respondToMatch, addMatchResponseAvailability } = await import('../src/lib/services/matching.service.ts'));
  ({ reserveAcceptedMatch } = await import('../src/lib/services/reservation.service.ts'));
  ({ signAccessToken } = await import('../src/lib/auth/jwt.ts'));
  ({ GET: listEmergencies } = await import('../src/app/api/emergencies/route.ts'));
  ({ GET: getEmergency, PATCH: updateEmergency } = await import('../src/app/api/emergencies/[id]/route.ts'));
  ({ PATCH: updateEmergencyStatus } = await import('../src/app/api/emergencies/[id]/status/route.ts'));
  ({ POST: releaseInventoryReservation } = await import('../src/app/api/inventory/release/route.ts'));
  ({ POST: confirmReceipt } = await import('../src/app/api/emergencies/[id]/receipt/route.ts'));
  ({ POST: selectResource } = await import('../src/app/api/emergencies/[id]/select/route.ts'));
  ({ GET: getAnalytics } = await import('../src/app/api/analytics/route.ts'));
  ({ GET: getCommandCenter } = await import('../src/app/api/command-center/route.ts'));
  ({ GET: getResourceMatches } = await import('../src/app/api/matches/route.ts'));
  ({ GET: getDonorDashboard } = await import('../src/app/api/donor/dashboard/route.ts'));
  ({ GET: getEmergencyMatches } = await import('../src/app/api/emergencies/[id]/matches/route.ts'));
  ({ GET: getEmergencyTimeline } = await import('../src/app/api/emergencies/[id]/timeline/route.ts'));
  ({ COOKIE_NAMES: { ACCESS_TOKEN: cookieName } } = await import('../src/lib/auth/cookies.ts'));
  servicesLoaded = true;
}

const prefix = `delivery-test-${Date.now()}`;
const createdIds = {
  users: [] as mongoose.Types.ObjectId[],
  hospitals: [] as mongoose.Types.ObjectId[],
  banks: [] as mongoose.Types.ObjectId[],
  donors: [] as mongoose.Types.ObjectId[],
  inventory: [] as mongoose.Types.ObjectId[],
  requests: [] as mongoose.Types.ObjectId[],
  refreshFamilies: [] as string[],
};

async function requireDatabase(_t: { skip: (reason?: string) => void }) {
  void _t;
  assertMongoTestConfiguration();
  await loadServices();
  await connectToDatabase();
  await assertTestDatabaseIdentity();
  return true;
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
  createdIds.users.push(user._id);
  return user;
}

async function makeHospital(userId: mongoose.Types.ObjectId, suffix: string) {
  const hospital = await Hospital.create({
    userId,
    name: `${prefix} ${suffix}`,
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
  createdIds.hospitals.push(hospital._id);
  return hospital;
}

async function createRequest(hospital: InstanceType<typeof Hospital>, userId: mongoose.Types.ObjectId, suffix: string, status: 'CREATED' | 'RESOURCES_NOTIFIED') {
  const request = await EmergencyRequest.create({
    requestId: `${prefix}-${suffix}`,
    hospitalId: hospital._id,
    createdBy: userId,
    patientReference: `${prefix}-patient-${suffix}`,
    bloodGroup: 'A+',
    component: 'PRBC',
    quantity: 3,
    quantityFulfilled: 0,
    severity: 'HIGH',
    requiredBy: new Date(Date.now() + 60 * 60 * 1000),
    location: hospital.location,
    address: hospital.address,
    city: hospital.city,
    status,
    contactPerson: hospital.contactPerson,
    contactPhone: hospital.contactPhone,
    searchRadiusKm: 10,
    matchCount: 1,
    responseCount: 0,
    responseTimeoutMinutes: 15,
    escalationLevel: 0,
  });
  createdIds.requests.push(request._id);
  return request;
}

async function makeToken(user: InstanceType<typeof User>) {
  const family = await createRefreshFamily(user._id, user.__v);
  createdIds.refreshFamilies.push(family.sessionId);
  return signAccessToken({
    userId: user._id.toString(),
    sessionId: family.sessionId,
    email: user.email,
    role: user.role,
    name: user.name,
    verificationStatus: user.verificationStatus,
  });
}

async function callApi<T extends (request: import('next/server').NextRequest, context: { params: Promise<Record<string, string>> }) => Promise<Response>>(
  handler: T,
  path: string,
  token: string,
  method = 'GET',
  params: Record<string, string> = {},
  body?: unknown
) {
  const { NextRequest } = await import('next/server');
  const request = new NextRequest(`http://localhost${path}`, {
    method,
    headers: {
      cookie: `${cookieName}=${token}`,
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return handler(request, { params: Promise.resolve(params) });
}

async function cleanup() {
  if (mongoose.connection.readyState !== 1) {
    if (Object.values(createdIds).some((ids) => ids.length > 0)) {
      throw new Error('Cannot clean up MongoDB fixtures without an active test connection.');
    }
    return;
  }
  await assertTestDatabaseIdentity();
  await AuditLog.deleteMany({ userId: { $in: createdIds.users } });
  await Notification.deleteMany({ userId: { $in: createdIds.users } });
  await Notification.deleteMany({ referenceId: { $in: createdIds.requests } });
  await Reservation.deleteMany({ emergencyRequestId: { $in: createdIds.requests } });
  await Match.deleteMany({ emergencyRequestId: { $in: createdIds.requests } });
  await EmergencyRequest.deleteMany({ _id: { $in: createdIds.requests } });
  await Inventory.deleteMany({ _id: { $in: createdIds.inventory } });
  await BloodBank.deleteMany({ _id: { $in: createdIds.banks } });
  await Donor.deleteMany({ _id: { $in: createdIds.donors } });
  await Hospital.deleteMany({ _id: { $in: createdIds.hospitals } });
  await RefreshFamily.deleteMany({ familyId: { $in: createdIds.refreshFamilies } });
  await User.deleteMany({ _id: { $in: createdIds.users } });
}

test('emergency detail serializes the populated hospital virtual', async (t) => {
  if (!(await requireDatabase(t))) return;
  try {
    const hospitalUser = await makeUser('HOSPITAL', 'hospital-populate-user');
    const hospital = await makeHospital(hospitalUser._id, 'Hospital Populate');
    const request = await createRequest(
      hospital,
      hospitalUser._id,
      'hospital-populate',
      'RESOURCES_NOTIFIED'
    );
    const token = await makeToken(hospitalUser);
    const response = await callApi(
      getEmergency,
      `/api/emergencies/${request._id}`,
      token,
      'GET',
      { id: request._id.toString() }
    );

    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.data.hospital._id, hospital._id.toString());
    assert.equal(body.data.hospital.name, hospital.name);
  } finally {
    await cleanup();
  }
});

test('hospital confirms accepted blood-bank delivery exactly once', async (t) => {
  if (!(await requireDatabase(t))) return;
  try {
    const hospitalUser = await makeUser('HOSPITAL', 'hospital-user');
    const otherHospitalUser = await makeUser('HOSPITAL', 'other-hospital-user');
    const bankUser = await makeUser('BLOOD_BANK', 'bank-user');
    const hospital = await makeHospital(hospitalUser._id, 'Hospital');
    await makeHospital(otherHospitalUser._id, 'Other Hospital');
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
    createdIds.banks.push(bank._id);
    const inventory = await Inventory.create({
      bloodBankId: bank._id,
      bloodGroup: 'A+',
      component: 'PRBC',
      availableUnits: 6,
      reservedUnits: 0,
      totalUnits: 6,
      lastUpdated: new Date(),
    });
    createdIds.inventory.push(inventory._id);

    const emergency = await createRequest(hospital, hospitalUser._id, 'accepted', 'RESOURCES_NOTIFIED');
    await Match.create({
      emergencyRequestId: emergency._id,
      resourceType: 'BLOOD_BANK',
      resourceId: bank._id,
      resourceUserId: bankUser._id,
      score: 90,
      rank: 1,
      factors: { compatibilityScore: 100, availabilityScore: 100, distanceScore: 100, verificationScore: 100, responseReliabilityScore: 60, urgencyScore: 70 },
      compatibilityType: 'EXACT',
      distanceKm: 1,
      availableQuantity: 6,
      isVerified: true,
      reasons: ['integration test'],
      status: 'NOTIFIED',
    });

    await respondToMatch(
      (await Match.findOne({ emergencyRequestId: emergency._id }))!._id.toString(),
      bankUser._id.toString(),
      true
    );

    const afterAcceptance = await Inventory.findById(inventory._id);
    assert.equal(afterAcceptance?.availableUnits, 3);
    assert.equal(afterAcceptance?.reservedUnits, 3);
    assert.equal(afterAcceptance?.totalUnits, 6);

    const hospitalToken = await makeToken(hospitalUser);
    const otherHospitalToken = await makeToken(otherHospitalUser);
    const crossHospitalStatusResponse = await callApi(
      updateEmergencyStatus,
      `/api/emergencies/${emergency._id}/status`,
      otherHospitalToken,
      'PATCH',
      { id: emergency._id.toString() },
      { status: 'CANCELLED', cancellationReason: 'unauthorized cross-hospital update' }
    );
    assert.equal(crossHospitalStatusResponse.status, 403);
    const unchangedEmergency = await EmergencyRequest.findById(emergency._id);
    const unchangedInventory = await Inventory.findById(inventory._id);
    assert.equal(unchangedEmergency?.status, 'RESPONSES_RECEIVED');
    assert.equal(unchangedInventory?.availableUnits, 3);
    assert.equal(unchangedInventory?.reservedUnits, 3);

    const trackerResponse = await callApi(
      listEmergencies,
      '/api/emergencies?limit=100&includeMatches=true',
      hospitalToken
    );
    assert.equal(trackerResponse.status, 200);
    const tracker = await trackerResponse.json();
    const trackedRequest = tracker.data.find((request: { _id: string }) => request._id === emergency._id.toString());
    assert.ok(trackedRequest, JSON.stringify(tracker));
    assert.equal(trackedRequest.bloodGroup, 'A+');
    assert.equal(trackedRequest.component, 'PRBC');
    assert.equal(trackedRequest.quantity, 3);
    assert.equal(trackedRequest.matchedBloodBanks[0].name, bank.name);
    assert.equal(trackedRequest.status, 'RESPONSES_RECEIVED');

    const receiptParams = { id: emergency._id.toString() };
    const receiptBeforeSelection = await callApi(
      confirmReceipt,
      `/api/emergencies/${emergency._id}/receipt`,
      hospitalToken,
      'POST',
      receiptParams
    );
    assert.equal(receiptBeforeSelection.status, 409);

    const unauthorizedSelection = await callApi(
      selectResource,
      `/api/emergencies/${emergency._id}/select`,
      otherHospitalToken,
      'POST',
      receiptParams,
      { matchId: (await Match.findOne({ emergencyRequestId: emergency._id }))!._id.toString() }
    );
    assert.equal(unauthorizedSelection.status, 403);

    const unauthorizedResponse = await callApi(
      confirmReceipt,
      `/api/emergencies/${emergency._id}/receipt`,
      otherHospitalToken,
      'POST',
      receiptParams
    );
    assert.equal(unauthorizedResponse.status, 403);

    const invalidStatusRequest = await createRequest(hospital, hospitalUser._id, 'invalid-status', 'CREATED');
    const invalidStatusResponse = await callApi(
      confirmReceipt,
      `/api/emergencies/${invalidStatusRequest._id}/receipt`,
      hospitalToken,
      'POST',
      { id: invalidStatusRequest._id.toString() }
    );
    assert.equal(invalidStatusResponse.status, 409);

    const directFulfillmentResponse = await callApi(
      updateEmergency,
      `/api/emergencies/${emergency._id}`,
      hospitalToken,
      'PATCH',
      receiptParams,
      { status: 'FULFILLED' }
    );
    assert.equal(directFulfillmentResponse.status, 409);
    const directWorkflowResponse = await callApi(
      updateEmergencyStatus,
      `/api/emergencies/${emergency._id}/status`,
      hospitalToken,
      'PATCH',
      receiptParams,
      { status: 'FULFILLED' }
    );
    assert.equal(directWorkflowResponse.status, 409);

    await EmergencyRequest.updateOne({ _id: emergency._id }, { $set: { status: 'CANCELLED' } });
    const cancelledResponse = await callApi(
      confirmReceipt,
      `/api/emergencies/${emergency._id}/receipt`,
      hospitalToken,
      'POST',
      receiptParams
    );
    assert.equal(cancelledResponse.status, 409);
    await EmergencyRequest.updateOne({ _id: emergency._id }, { $set: { status: 'RESPONSES_RECEIVED' } });

    const acceptedMatch = await Match.findOne({ emergencyRequestId: emergency._id });
    assert.ok(acceptedMatch);
    const selectionResponse = await callApi(
      selectResource,
      `/api/emergencies/${emergency._id}/select`,
      hospitalToken,
      'POST',
      receiptParams,
      { matchId: acceptedMatch._id.toString() }
    );
    assert.equal(selectionResponse.status, 200);
    const selectedRequest = await EmergencyRequest.findById(emergency._id);
    assert.equal(selectedRequest?.selectedMatchId?.toString(), acceptedMatch._id.toString());
    assert.equal(selectedRequest?.status, 'RESERVED');
    const repeatedSelectionResponse = await callApi(
      selectResource,
      `/api/emergencies/${emergency._id}/select`,
      hospitalToken,
      'POST',
      receiptParams,
      { matchId: acceptedMatch._id.toString() }
    );
    assert.equal(repeatedSelectionResponse.status, 200);
    assert.equal((await repeatedSelectionResponse.json()).data.alreadySelected, true);

    const receiptResponses = await Promise.all([
      callApi(confirmReceipt, `/api/emergencies/${emergency._id}/receipt`, hospitalToken, 'POST', receiptParams),
      callApi(confirmReceipt, `/api/emergencies/${emergency._id}/receipt`, hospitalToken, 'POST', receiptParams),
    ]);
    assert.deepEqual(receiptResponses.map((response) => response.status), [200, 200]);
    const receiptResults = await Promise.all(receiptResponses.map((response) => response.json()));
    assert.ok(receiptResults.every((response) => response.data.status === 'FULFILLED'));
    assert.equal(receiptResults.filter((response) => !response.data.alreadyReceived).length, 1);

    const fulfilledRequest = await EmergencyRequest.findById(emergency._id);
    const fulfilledMatch = await Match.findOne({ emergencyRequestId: emergency._id });
    const fulfilledReservation = await Reservation.findOne({ emergencyRequestId: emergency._id });
    const afterReceipt = await Inventory.findById(inventory._id);
    assert.equal(fulfilledRequest?.status, 'FULFILLED');
    assert.equal(fulfilledRequest?.quantityFulfilled, emergency.quantity);
    assert.equal(fulfilledMatch?.status, 'FULFILLED');
    assert.equal(fulfilledReservation?.status, 'FULFILLED');
    assert.equal(afterReceipt?.availableUnits, 3);
    assert.equal(afterReceipt?.reservedUnits, 0);
    assert.equal(afterReceipt?.totalUnits, 3);

    const duplicateResponse = await callApi(
      confirmReceipt,
      `/api/emergencies/${emergency._id}/receipt`,
      hospitalToken,
      'POST',
      receiptParams
    );
    assert.equal(duplicateResponse.status, 200);
    assert.equal(
      await Notification.countDocuments({
        userId: bankUser._id,
        type: 'FULFILLMENT_UPDATE',
        referenceType: 'EMERGENCY_RECEIPT',
        referenceId: emergency._id,
      }),
      1
    );
    assert.equal(
      await Notification.countDocuments({
        userId: hospitalUser._id,
        referenceType: 'EMERGENCY_RECEIPT',
        referenceId: emergency._id,
      }),
      0
    );
    const bankNotification = await Notification.findOne({
      userId: bankUser._id,
      type: 'FULFILLMENT_UPDATE',
      referenceType: 'EMERGENCY_RECEIPT',
      referenceId: emergency._id,
    });
    assert.ok(bankNotification);
    assert.match(bankNotification.message, /confirmed receipt/i);
    assert.ok(bankNotification.message.includes(hospital.name));
    assert.ok(bankNotification.message.includes(emergency.requestId));
    const inventoryAfterDuplicates = await Inventory.findById(inventory._id);
    assert.equal(inventoryAfterDuplicates?.availableUnits, 3);
    assert.equal(inventoryAfterDuplicates?.reservedUnits, 0);
    assert.equal(inventoryAfterDuplicates?.totalUnits, 3);

    const analyticsResponse = await callApi(getAnalytics, '/api/analytics?days=30', hospitalToken);
    const dashboardResponse = await callApi(getCommandCenter, '/api/command-center?days=30', hospitalToken);
    assert.equal(analyticsResponse.status, 200);
    assert.equal(dashboardResponse.status, 200);
    const analytics = await analyticsResponse.json();
    const dashboard = await dashboardResponse.json();
    assert.equal(analytics.data.stats.totalFulfilled, dashboard.data.stats.totalFulfilled);
    assert.equal(dashboard.data.roleDashboard.fulfilledRequests, analytics.data.stats.totalFulfilled);
    assert.ok(analytics.data.stats.totalFulfilled >= 1);
  } finally {
    await cleanup();
  }
});

test('competing blood-bank acceptances cannot reserve more than the emergency quantity', async (t) => {
  if (!(await requireDatabase(t))) return;
  try {
    const hospitalUser = await makeUser('HOSPITAL', 'allocation-hospital');
    const hospital = await makeHospital(hospitalUser._id, 'Allocation Hospital');
    const emergency = await createRequest(hospital, hospitalUser._id, 'competing-banks', 'RESOURCES_NOTIFIED');
    const bankFixtures: Array<{
      bankUser: InstanceType<typeof User>;
      inventory: InstanceType<typeof Inventory>;
      match: InstanceType<typeof Match>;
    }> = [];
    for (const suffix of ['first', 'second']) {
      const bankUser = await makeUser('BLOOD_BANK', `allocation-${suffix}-user`);
      const bank = await BloodBank.create({
        userId: bankUser._id,
        name: `${prefix} ${suffix} Blood Bank`,
        licenseNumber: `${prefix}-${suffix}-license`,
        type: 'STANDALONE',
        address: 'Integration Test Address',
        city: 'Test City',
        state: 'Test State',
        pincode: '400001',
        location: { type: 'Point', coordinates: [72.8777, 19.076] },
        contactPerson: 'Test Contact',
        contactPhone: '9999999999',
        contactEmail: `${prefix}-${suffix}@example.invalid`,
        operatingHours: '24/7',
        operationalStatus: 'OPEN',
        componentCapabilities: ['PRBC'],
      });
      createdIds.banks.push(bank._id);
      const inventory = await Inventory.create({
        bloodBankId: bank._id,
        bloodGroup: 'A+',
        component: 'PRBC',
        availableUnits: 3,
        reservedUnits: 0,
        totalUnits: 3,
        lastUpdated: new Date(),
      });
      createdIds.inventory.push(inventory._id);
      const match = await Match.create({
        emergencyRequestId: emergency._id,
        resourceType: 'BLOOD_BANK',
        resourceId: bank._id,
        resourceUserId: bankUser._id,
        score: 90,
        rank: bankFixtures.length + 1,
        factors: { compatibilityScore: 100, availabilityScore: 100, distanceScore: 100, verificationScore: 100, responseReliabilityScore: 60, urgencyScore: 70 },
        compatibilityType: 'EXACT',
        distanceKm: 1,
        availableQuantity: 3,
        isVerified: true,
        reasons: ['integration test'],
        status: 'NOTIFIED',
      });
      bankFixtures.push({ bankUser, inventory, match });
    }

    const results = await Promise.allSettled(
      bankFixtures.map(({ bankUser, match }) =>
        respondToMatch(match._id.toString(), bankUser._id.toString(), true)
      )
    );
    assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1);
    assert.equal(results.filter((result) => result.status === 'rejected').length, 1);
    const activeReservations = await Reservation.find({ emergencyRequestId: emergency._id, status: 'ACTIVE' });
    assert.equal(activeReservations.length, 1);
    assert.equal(activeReservations[0].units, 3);
    assert.equal(
      await Reservation.aggregate([
        { $match: { emergencyRequestId: emergency._id, status: 'ACTIVE' } },
        { $group: { _id: null, units: { $sum: '$units' } } },
      ]).then((rows) => rows[0]?.units ?? 0),
      emergency.quantity
    );

    const selectedMatch = await Match.findById(activeReservations[0].matchId);
    assert.ok(selectedMatch);
    const unselectedFixture = bankFixtures.find(({ match }) => match._id.toString() !== selectedMatch._id.toString());
    assert.ok(unselectedFixture);
    unselectedFixture.match.status = 'RESERVED';
    await unselectedFixture.match.save();
    await Inventory.updateOne(
      { _id: unselectedFixture.inventory._id },
      { $set: { availableUnits: 2, reservedUnits: 1, totalUnits: 3, status: 'RESERVED' } }
    );
    await Reservation.create({
      emergencyRequestId: emergency._id,
      matchId: unselectedFixture.match._id,
      inventoryId: unselectedFixture.inventory._id,
      inventoryAllocations: [{ inventoryId: unselectedFixture.inventory._id, units: 1 }],
      bloodBankId: unselectedFixture.match.resourceId,
      resourceUserId: unselectedFixture.bankUser._id,
      units: 1,
      status: 'ACTIVE',
    });
    const hospitalToken = await makeToken(hospitalUser);
    const selection = await callApi(
      selectResource,
      `/api/emergencies/${emergency._id}/select`,
      hospitalToken,
      'POST',
      { id: emergency._id.toString() },
      { matchId: selectedMatch._id.toString() }
    );
    assert.equal(selection.status, 200);
    assert.equal(
      (await Reservation.findOne({ emergencyRequestId: emergency._id, matchId: unselectedFixture.match._id }))?.status,
      'RELEASED'
    );
    assert.equal((await Match.findById(unselectedFixture.match._id))?.status, 'CANCELLED');
    const releasedInventory = await Inventory.findById(unselectedFixture.inventory._id);
    assert.equal(releasedInventory?.availableUnits, 3);
    assert.equal(releasedInventory?.reservedUnits, 0);
    const conflictingSelection = await callApi(
      selectResource,
      `/api/emergencies/${emergency._id}/select`,
      hospitalToken,
      'POST',
      { id: emergency._id.toString() },
      { matchId: unselectedFixture.match._id.toString() }
    );
    assert.equal(conflictingSelection.status, 409);

    const receipt = await callApi(
      confirmReceipt,
      `/api/emergencies/${emergency._id}/receipt`,
      hospitalToken,
      'POST',
      { id: emergency._id.toString() }
    );
    assert.equal(receipt.status, 200);
    assert.equal(
      await Reservation.countDocuments({ emergencyRequestId: emergency._id, status: 'FULFILLED' }),
      1
    );
    const untouchedInventory = await Inventory.findById(
      bankFixtures.find(({ match }) => match._id.toString() !== selectedMatch._id.toString())!.inventory._id
    );
    assert.equal(untouchedInventory?.availableUnits, 3);
    assert.equal(untouchedInventory?.reservedUnits, 0);
    assert.equal(untouchedInventory?.totalUnits, 3);
  } finally {
    await cleanup();
  }
});

test('bank and donor reservations propagate to hospitals, other resources, notifications, and command center', async (t) => {
  if (!(await requireDatabase(t))) return;
  try {
    const hospitalUser = await makeUser('HOSPITAL', 'cross-role-hospital');
    const adminUser = await makeUser('ADMIN', 'cross-role-admin');
    const hospital = await makeHospital(hospitalUser._id, 'Cross-role Hospital');
    const winningBankUser = await makeUser('BLOOD_BANK', 'cross-role-winner-bank');
    const waitingBankUser = await makeUser('BLOOD_BANK', 'cross-role-waiting-bank');
    const waitingDonorUser = await makeUser('DONOR', 'cross-role-waiting-donor');
    const winningBank = await BloodBank.create({
      userId: winningBankUser._id,
      name: `${prefix} Winning Blood Bank`,
      licenseNumber: `${prefix}-cross-role-winning-license`,
      type: 'STANDALONE',
      address: 'Integration Test Address',
      city: 'Test City',
      state: 'Test State',
      pincode: '400001',
      location: { type: 'Point', coordinates: [72.8777, 19.076] },
      contactPerson: 'Test Contact',
      contactPhone: '9999999999',
      contactEmail: `${prefix}-cross-role-winner@example.invalid`,
      operatingHours: '24/7',
      operationalStatus: 'OPEN',
      isOpen: true,
      componentCapabilities: ['PRBC'],
    });
    const waitingBank = await BloodBank.create({
      userId: waitingBankUser._id,
      name: `${prefix} Waiting Blood Bank`,
      licenseNumber: `${prefix}-cross-role-waiting-license`,
      type: 'STANDALONE',
      address: 'Integration Test Address',
      city: 'Test City',
      state: 'Test State',
      pincode: '400001',
      location: { type: 'Point', coordinates: [72.8777, 19.076] },
      contactPerson: 'Test Contact',
      contactPhone: '9999999999',
      contactEmail: `${prefix}-cross-role-waiting@example.invalid`,
      operatingHours: '24/7',
      operationalStatus: 'OPEN',
      isOpen: true,
      componentCapabilities: ['PRBC'],
    });
    createdIds.banks.push(winningBank._id, waitingBank._id);
    const winningInventory = await Inventory.create({
      bloodBankId: winningBank._id,
      bloodGroup: 'A+',
      component: 'PRBC',
      availableUnits: 3,
      reservedUnits: 0,
      totalUnits: 3,
      lastUpdated: new Date(),
    });
    const waitingInventory = await Inventory.create({
      bloodBankId: waitingBank._id,
      bloodGroup: 'A+',
      component: 'PRBC',
      availableUnits: 6,
      reservedUnits: 0,
      totalUnits: 6,
      lastUpdated: new Date(),
    });
    createdIds.inventory.push(winningInventory._id, waitingInventory._id);
    const waitingDonor = await Donor.create({
      userId: waitingDonorUser._id,
      bloodGroup: 'A+',
      address: 'Integration Test Address',
      city: 'Test City',
      state: 'Test State',
      pincode: '400001',
      location: { type: 'Point', coordinates: [72.8777, 19.076] },
      availabilityStatus: 'AVAILABLE',
      isAvailable: true,
      availabilityRadius: 10,
      emergencyNotificationsEnabled: true,
    });
    createdIds.donors.push(waitingDonor._id);

    const bankEmergency = await createRequest(hospital, hospitalUser._id, 'cross-role-bank', 'RESOURCES_NOTIFIED');
    bankEmergency.responseDeadline = new Date(Date.now() + 60 * 60 * 1000);
    await bankEmergency.save();
    const makeMatch = (request: InstanceType<typeof EmergencyRequest>, resourceType: 'BLOOD_BANK' | 'DONOR', resourceId: mongoose.Types.ObjectId, resourceUserId: mongoose.Types.ObjectId, rank: number) =>
      Match.create({
        emergencyRequestId: request._id,
        resourceType,
        resourceId,
        resourceUserId,
        score: 90,
        rank,
        factors: { compatibilityScore: 100, availabilityScore: 100, distanceScore: 100, verificationScore: 100, responseReliabilityScore: 60, urgencyScore: 70 },
        compatibilityType: 'EXACT',
        distanceKm: 1,
        availableQuantity: resourceType === 'DONOR' ? 1 : 6,
        isVerified: true,
        reasons: ['cross-role integration test'],
        status: 'NOTIFIED',
      });
    const winningBankMatch = await makeMatch(bankEmergency, 'BLOOD_BANK', winningBank._id, winningBankUser._id, 1);
    const waitingBankMatch = await makeMatch(bankEmergency, 'BLOOD_BANK', waitingBank._id, waitingBankUser._id, 2);
    const waitingDonorMatch = await makeMatch(bankEmergency, 'DONOR', waitingDonor._id, waitingDonorUser._id, 3);

    await respondToMatch(winningBankMatch._id.toString(), winningBankUser._id.toString(), true);
    const bankReservation = await Reservation.findOne({
      emergencyRequestId: bankEmergency._id,
      matchId: winningBankMatch._id,
      status: 'ACTIVE',
    });
    assert.ok(bankReservation);
    const bankRequestAfterAcceptance = await EmergencyRequest.findById(bankEmergency._id);
    assert.equal(bankRequestAfterAcceptance?.status, 'RESPONSES_RECEIVED');
    assert.equal(bankRequestAfterAcceptance?.selectedMatchId, undefined);
    assert.ok(bankRequestAfterAcceptance!.requiredBy > new Date());
    assert.ok(bankRequestAfterAcceptance!.responseDeadline! > new Date());

    const waitingBankToken = await makeToken(waitingBankUser);
    const bankMatchesResponse = await callApi(
      getResourceMatches,
      '/api/matches?limit=50',
      waitingBankToken
    );
    const waitingBankMatches = await bankMatchesResponse.json();
    const waitingBankState = waitingBankMatches.data.find(
      (match: { _id: string }) => match._id === waitingBankMatch._id.toString()
    );
    assert.equal(waitingBankState.responseAvailability.state, 'RESERVED_BY_OTHER');
    assert.equal(waitingBankState.responseAvailability.canRespond, false);

    const waitingDonorToken = await makeToken(waitingDonorUser);
    const donorDashboardResponse = await callApi(
      getDonorDashboard,
      '/api/donor/dashboard',
      waitingDonorToken
    );
    const donorDashboard = await donorDashboardResponse.json();
    const waitingDonorState = donorDashboard.data.matches.find(
      (match: { _id: string }) => match._id === waitingDonorMatch._id.toString()
    );
    assert.equal(waitingDonorState.responseAvailability.state, 'RESERVED_BY_OTHER');
    assert.equal(waitingDonorState.responseAvailability.canRespond, false);
    assert.ok(await Notification.findOne({
      userId: waitingBankUser._id,
      referenceType: 'RESERVATION',
      referenceId: bankReservation!._id,
      type: 'MATCH_ACCEPTED',
    }));
    assert.ok(await Notification.findOne({
      userId: waitingDonorUser._id,
      referenceType: 'RESERVATION',
      referenceId: bankReservation!._id,
      type: 'MATCH_ACCEPTED',
    }));
    assert.ok(await Notification.findOne({
      userId: hospitalUser._id,
      referenceType: 'RESERVATION',
      referenceId: bankReservation!._id,
      type: 'MATCH_ACCEPTED',
    }));

    const hospitalToken = await makeToken(hospitalUser);
    const emergencyMatchesResponse = await callApi(
      getEmergencyMatches,
      `/api/emergencies/${bankEmergency._id}/matches`,
      hospitalToken,
      'GET',
      { id: bankEmergency._id.toString() }
    );
    const emergencyMatches = await emergencyMatchesResponse.json();
    assert.ok(emergencyMatches.data.some(
      (match: { _id: string; status: string }) =>
        match._id === winningBankMatch._id.toString() && match.status === 'RESERVED'
    ));
    const hospitalDashboardResponse = await callApi(
      getCommandCenter,
      '/api/command-center',
      hospitalToken
    );
    const hospitalDashboard = await hospitalDashboardResponse.json();
    assert.equal(hospitalDashboard.data.roleDashboard.acceptedMatches, 1);
    assert.equal(hospitalDashboard.data.roleDashboard.pendingMatches, 0);
    const timelineResponse = await callApi(
      getEmergencyTimeline,
      `/api/emergencies/${bankEmergency._id}/timeline`,
      hospitalToken,
      'GET',
      { id: bankEmergency._id.toString() }
    );
    const timeline = await timelineResponse.json();
    assert.ok(timeline.data.some(
      (event: { action: string }) => event.action === 'ACCEPT_MATCH'
    ));

    const adminToken = await makeToken(adminUser);
    const commandCenterResponse = await callApi(getCommandCenter, '/api/command-center', adminToken);
    const commandCenter = await commandCenterResponse.json();
    assert.ok(commandCenter.data.board.some(
      (request: { _id: string; responseStatus: string }) =>
        request._id === bankEmergency._id.toString() && request.responseStatus === 'RESPONDED'
    ));
    assert.ok(commandCenter.data.activity.some(
      (event: { action: string; description: string }) =>
        event.action === 'ACCEPT_MATCH' && event.description.includes(bankEmergency.requestId)
    ));

    const donorEmergency = await createRequest(hospital, hospitalUser._id, 'cross-role-donor', 'RESOURCES_NOTIFIED');
    donorEmergency.quantity = 1;
    donorEmergency.responseDeadline = new Date(Date.now() + 60 * 60 * 1000);
    await donorEmergency.save();
    const acceptingDonorUser = await makeUser('DONOR', 'cross-role-accepting-donor');
    const acceptingDonor = await Donor.create({
      userId: acceptingDonorUser._id,
      bloodGroup: 'A+',
      address: 'Integration Test Address',
      city: 'Test City',
      state: 'Test State',
      pincode: '400001',
      location: { type: 'Point', coordinates: [72.8777, 19.076] },
      availabilityStatus: 'AVAILABLE',
      isAvailable: true,
      availabilityRadius: 10,
      emergencyNotificationsEnabled: true,
    });
    createdIds.donors.push(acceptingDonor._id);
    const donorMatch = await makeMatch(
      donorEmergency,
      'DONOR',
      acceptingDonor._id,
      acceptingDonorUser._id,
      1
    );
    const bankMatch = await makeMatch(
      donorEmergency,
      'BLOOD_BANK',
      waitingBank._id,
      waitingBankUser._id,
      2
    );

    await respondToMatch(donorMatch._id.toString(), acceptingDonorUser._id.toString(), true);
    const donorReservation = await Reservation.findOne({
      emergencyRequestId: donorEmergency._id,
      matchId: donorMatch._id,
      status: 'ACTIVE',
    });
    assert.ok(donorReservation);
    const bankMatchesAfterDonorAcceptance = await callApi(
      getResourceMatches,
      '/api/matches?limit=50',
      waitingBankToken
    );
    const bankMatchesAfterDonor = await bankMatchesAfterDonorAcceptance.json();
    const bankStateAfterDonor = bankMatchesAfterDonor.data.find(
      (match: { _id: string }) => match._id === bankMatch._id.toString()
    );
    assert.equal(bankStateAfterDonor.responseAvailability.state, 'RESERVED_BY_OTHER');
    assert.equal(bankStateAfterDonor.responseAvailability.canRespond, false);
    assert.ok(await Notification.findOne({
      userId: waitingBankUser._id,
      referenceType: 'RESERVATION',
      referenceId: donorReservation!._id,
      type: 'MATCH_ACCEPTED',
    }));
  } finally {
    await cleanup();
  }
});

test('response deadline is distinct from required-by time and expired matches cannot respond', async (t) => {
  if (!(await requireDatabase(t))) return;
  try {
    const hospitalUser = await makeUser('HOSPITAL', 'deadline-hospital');
    const donorUser = await makeUser('DONOR', 'deadline-donor');
    const hospital = await makeHospital(hospitalUser._id, 'Deadline Hospital');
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
      availabilityRadius: 10,
      emergencyNotificationsEnabled: true,
    });
    createdIds.donors.push(donor._id);

    const expiredResponseWindow = await createRequest(
      hospital,
      hospitalUser._id,
      'deadline-window-expired',
      'RESOURCES_NOTIFIED'
    );
    expiredResponseWindow.responseDeadline = new Date(Date.now() - 1000);
    await expiredResponseWindow.save();
    const expiredWindowMatch = await Match.create({
      emergencyRequestId: expiredResponseWindow._id,
      resourceType: 'DONOR',
      resourceId: donor._id,
      resourceUserId: donorUser._id,
      score: 90,
      rank: 1,
      factors: { compatibilityScore: 100, availabilityScore: 100, distanceScore: 100, verificationScore: 100, responseReliabilityScore: 60, urgencyScore: 70 },
      compatibilityType: 'EXACT',
      distanceKm: 1,
      availableQuantity: 1,
      isVerified: true,
      reasons: ['response deadline test'],
      status: 'NOTIFIED',
    });
    assert.ok(expiredResponseWindow.requiredBy > new Date());
    const expiredWindowAvailability = await addMatchResponseAvailability([expiredWindowMatch]);
    assert.equal(expiredWindowAvailability[0].responseAvailability.state, 'RESPONSE_WINDOW_CLOSED');
    assert.equal(expiredWindowAvailability[0].responseAvailability.canRespond, false);
    await assert.rejects(
      () => respondToMatch(expiredWindowMatch._id.toString(), donorUser._id.toString(), true),
      /response window has expired/i
    );
    assert.equal((await Match.findById(expiredWindowMatch._id))?.status, 'NOTIFIED');
    assert.equal(await Reservation.countDocuments({ emergencyRequestId: expiredResponseWindow._id }), 0);

    expiredWindowMatch.status = 'ACCEPTED';
    await expiredWindowMatch.save();
    await assert.rejects(
      () => reserveAcceptedMatch(expiredWindowMatch._id.toString(), {
        userId: donorUser._id.toString(),
        userName: donorUser.name,
      }),
      /no longer active or has expired/i
    );
    assert.equal((await Match.findById(expiredWindowMatch._id))?.status, 'ACCEPTED');
    assert.equal(await Reservation.countDocuments({ emergencyRequestId: expiredResponseWindow._id }), 0);

    const expiredEmergency = await createRequest(
      hospital,
      hospitalUser._id,
      'required-by-expired',
      'RESOURCES_NOTIFIED'
    );
    expiredEmergency.requiredBy = new Date(Date.now() - 1000);
    expiredEmergency.responseDeadline = new Date(Date.now() + 60 * 60 * 1000);
    await expiredEmergency.save();
    const expiredEmergencyMatch = await Match.create({
      emergencyRequestId: expiredEmergency._id,
      resourceType: 'DONOR',
      resourceId: donor._id,
      resourceUserId: donorUser._id,
      score: 90,
      rank: 1,
      factors: { compatibilityScore: 100, availabilityScore: 100, distanceScore: 100, verificationScore: 100, responseReliabilityScore: 60, urgencyScore: 70 },
      compatibilityType: 'EXACT',
      distanceKm: 1,
      availableQuantity: 1,
      isVerified: true,
      reasons: ['required-by expiry test'],
      status: 'NOTIFIED',
    });
    const expiredRequiredByAvailability = await addMatchResponseAvailability([expiredEmergencyMatch]);
    assert.equal(expiredRequiredByAvailability[0].responseAvailability.state, 'REQUEST_EXPIRED');
    assert.equal(expiredRequiredByAvailability[0].responseAvailability.canRespond, false);
    await assert.rejects(
      () => respondToMatch(expiredEmergencyMatch._id.toString(), donorUser._id.toString(), true),
      /no longer active or has expired/i
    );
    assert.equal((await Match.findById(expiredEmergencyMatch._id))?.status, 'NOTIFIED');
    assert.equal(await Reservation.countDocuments({ emergencyRequestId: expiredEmergency._id }), 0);
  } finally {
    await cleanup();
  }
});

test('stale donor matches cannot bypass current verification or blood-group compatibility', async (t) => {
  if (!(await requireDatabase(t))) return;
  try {
    const hospitalUser = await makeUser('HOSPITAL', 'donor-eligibility-hospital');
    const hospital = await makeHospital(hospitalUser._id, 'Donor Eligibility Hospital');
    const pendingDonorUser = await makeUser('DONOR', 'donor-no-longer-verified');
    const pendingDonor = await Donor.create({
      userId: pendingDonorUser._id,
      bloodGroup: 'A+',
      address: 'Integration Test Address',
      city: 'Test City',
      state: 'Test State',
      pincode: '400001',
      location: { type: 'Point', coordinates: [72.8777, 19.076] },
      availabilityStatus: 'AVAILABLE',
      isAvailable: true,
      availabilityRadius: 10,
      emergencyNotificationsEnabled: true,
    });
    createdIds.donors.push(pendingDonor._id);
    pendingDonorUser.verificationStatus = 'PENDING';
    await pendingDonorUser.save();
    const verificationRequest = await createRequest(
      hospital,
      hospitalUser._id,
      'donor-no-longer-verified',
      'RESOURCES_NOTIFIED'
    );
    verificationRequest.quantity = 1;
    await verificationRequest.save();
    const pendingVerificationMatch = await Match.create({
      emergencyRequestId: verificationRequest._id,
      resourceType: 'DONOR',
      resourceId: pendingDonor._id,
      resourceUserId: pendingDonorUser._id,
      score: 90,
      rank: 1,
      factors: { compatibilityScore: 100, availabilityScore: 100, distanceScore: 100, verificationScore: 100, responseReliabilityScore: 60, urgencyScore: 70 },
      compatibilityType: 'EXACT',
      distanceKm: 1,
      availableQuantity: 1,
      isVerified: true,
      reasons: ['verification revalidation test'],
      status: 'NOTIFIED',
    });
    await assert.rejects(
      () => respondToMatch(pendingVerificationMatch._id.toString(), pendingDonorUser._id.toString(), true),
      /donor account is no longer active and verified/i
    );
    assert.equal((await Match.findById(pendingVerificationMatch._id))?.status, 'NOTIFIED');

    const incompatibleDonorUser = await makeUser('DONOR', 'donor-incompatible');
    const incompatibleDonor = await Donor.create({
      userId: incompatibleDonorUser._id,
      bloodGroup: 'B+',
      address: 'Integration Test Address',
      city: 'Test City',
      state: 'Test State',
      pincode: '400001',
      location: { type: 'Point', coordinates: [72.8777, 19.076] },
      availabilityStatus: 'AVAILABLE',
      isAvailable: true,
      availabilityRadius: 10,
      emergencyNotificationsEnabled: true,
    });
    createdIds.donors.push(incompatibleDonor._id);
    const compatibilityRequest = await createRequest(
      hospital,
      hospitalUser._id,
      'donor-incompatible',
      'RESOURCES_NOTIFIED'
    );
    compatibilityRequest.quantity = 1;
    await compatibilityRequest.save();
    const incompatibleMatch = await Match.create({
      emergencyRequestId: compatibilityRequest._id,
      resourceType: 'DONOR',
      resourceId: incompatibleDonor._id,
      resourceUserId: incompatibleDonorUser._id,
      score: 90,
      rank: 1,
      factors: { compatibilityScore: 100, availabilityScore: 100, distanceScore: 100, verificationScore: 100, responseReliabilityScore: 60, urgencyScore: 70 },
      compatibilityType: 'EXACT',
      distanceKm: 1,
      availableQuantity: 1,
      isVerified: true,
      reasons: ['compatibility revalidation test'],
      status: 'NOTIFIED',
    });
    await assert.rejects(
      () => respondToMatch(incompatibleMatch._id.toString(), incompatibleDonorUser._id.toString(), true),
      /donor is no longer operationally available/i
    );
    assert.equal((await Match.findById(incompatibleMatch._id))?.status, 'NOTIFIED');
    assert.equal(await Reservation.countDocuments({
      emergencyRequestId: { $in: [verificationRequest._id, compatibilityRequest._id] },
    }), 0);
  } finally {
    await cleanup();
  }
});

test('donor acceptance can be selected and cancellation releases its reservation', async (t) => {
  if (!(await requireDatabase(t))) return;
  try {
    const hospitalUser = await makeUser('HOSPITAL', 'donor-selection-hospital');
    const otherHospitalUser = await makeUser('HOSPITAL', 'donor-selection-other-hospital');
    const donorUser = await makeUser('DONOR', 'donor-selection-user');
    const hospital = await makeHospital(hospitalUser._id, 'Donor Selection Hospital');
    const emergency = await createRequest(hospital, hospitalUser._id, 'donor-selection', 'RESOURCES_NOTIFIED');
    emergency.quantity = 1;
    await emergency.save();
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
      availabilityRadius: 10,
      emergencyNotificationsEnabled: true,
    });
    createdIds.donors.push(donor._id);
    const match = await Match.create({
      emergencyRequestId: emergency._id,
      resourceType: 'DONOR',
      resourceId: donor._id,
      resourceUserId: donorUser._id,
      score: 90,
      rank: 1,
      factors: { compatibilityScore: 100, availabilityScore: 100, distanceScore: 100, verificationScore: 100, responseReliabilityScore: 60, urgencyScore: 70 },
      compatibilityType: 'EXACT',
      distanceKm: 1,
      availableQuantity: 1,
      isVerified: true,
      reasons: ['integration test'],
      status: 'NOTIFIED',
    });

    await respondToMatch(match._id.toString(), donorUser._id.toString(), true);
    assert.equal((await Match.findById(match._id))?.status, 'RESERVED');
    assert.equal((await Donor.findById(donor._id))?.availabilityStatus, 'TEMPORARILY_UNAVAILABLE');
    assert.equal(
      await Reservation.countDocuments({ emergencyRequestId: emergency._id, matchId: match._id, status: 'ACTIVE' }),
      1
    );
    assert.equal(await Reservation.countDocuments({ emergencyRequestId: emergency._id, status: 'ACTIVE' }), 1);

    const hospitalToken = await makeToken(hospitalUser);
    const otherHospitalToken = await makeToken(otherHospitalUser);
    const otherEmergency = await createRequest(
      hospital,
      hospitalUser._id,
      'donor-selection-other-request',
      'RESOURCES_NOTIFIED'
    );
    const unrelatedMatch = await Match.create({
      emergencyRequestId: otherEmergency._id,
      resourceType: 'DONOR',
      resourceId: donor._id,
      resourceUserId: donorUser._id,
      score: 90,
      rank: 1,
      factors: { compatibilityScore: 100, availabilityScore: 100, distanceScore: 100, verificationScore: 100, responseReliabilityScore: 60, urgencyScore: 70 },
      compatibilityType: 'EXACT',
      distanceKm: 1,
      availableQuantity: 1,
      isVerified: true,
      reasons: ['integration test'],
      status: 'RESERVED',
    });
    const crossRequestSelection = await callApi(
      selectResource,
      `/api/emergencies/${emergency._id}/select`,
      hospitalToken,
      'POST',
      { id: emergency._id.toString() },
      { matchId: unrelatedMatch._id.toString() }
    );
    assert.equal(crossRequestSelection.status, 404);
    const unauthorizedSelection = await callApi(
      selectResource,
      `/api/emergencies/${emergency._id}/select`,
      otherHospitalToken,
      'POST',
      { id: emergency._id.toString() },
      { matchId: match._id.toString() }
    );
    assert.equal(unauthorizedSelection.status, 403);
    const selection = await callApi(
      selectResource,
      `/api/emergencies/${emergency._id}/select`,
      hospitalToken,
      'POST',
      { id: emergency._id.toString() },
      { matchId: match._id.toString() }
    );
    assert.equal(selection.status, 200);
    assert.equal((await EmergencyRequest.findById(emergency._id))?.selectedMatchId?.toString(), match._id.toString());

    const cancellation = await callApi(
      updateEmergencyStatus,
      `/api/emergencies/${emergency._id}/status`,
      hospitalToken,
      'PATCH',
      { id: emergency._id.toString() },
      { status: 'CANCELLED', cancellationReason: 'integration-test cancellation' }
    );
    assert.equal(cancellation.status, 200);
    assert.equal(
      await Reservation.countDocuments({ emergencyRequestId: emergency._id, status: 'RELEASED' }),
      1
    );
    assert.equal((await Donor.findById(donor._id))?.availabilityStatus, 'AVAILABLE');
    assert.equal((await Match.findById(match._id))?.status, 'CANCELLED');

    const receiptEmergency = await createRequest(
      hospital,
      hospitalUser._id,
      'donor-receipt',
      'RESOURCES_NOTIFIED'
    );
    receiptEmergency.quantity = 1;
    await receiptEmergency.save();
    const receiptMatch = await Match.create({
      emergencyRequestId: receiptEmergency._id,
      resourceType: 'DONOR',
      resourceId: donor._id,
      resourceUserId: donorUser._id,
      score: 90,
      rank: 1,
      factors: { compatibilityScore: 100, availabilityScore: 100, distanceScore: 100, verificationScore: 100, responseReliabilityScore: 60, urgencyScore: 70 },
      compatibilityType: 'EXACT',
      distanceKm: 1,
      availableQuantity: 1,
      isVerified: true,
      reasons: ['integration test'],
      status: 'NOTIFIED',
    });
    await respondToMatch(receiptMatch._id.toString(), donorUser._id.toString(), true);
    const donorSelection = await callApi(
      selectResource,
      `/api/emergencies/${receiptEmergency._id}/select`,
      hospitalToken,
      'POST',
      { id: receiptEmergency._id.toString() },
      { matchId: receiptMatch._id.toString() }
    );
    assert.equal(donorSelection.status, 200);
    const donorReceipt = await callApi(
      confirmReceipt,
      `/api/emergencies/${receiptEmergency._id}/receipt`,
      hospitalToken,
      'POST',
      { id: receiptEmergency._id.toString() }
    );
    assert.equal(donorReceipt.status, 200);
    assert.equal((await EmergencyRequest.findById(receiptEmergency._id))?.quantityFulfilled, 1);
    assert.equal(
      (await Reservation.findOne({ emergencyRequestId: receiptEmergency._id }))?.status,
      'FULFILLED'
    );
  } finally {
    await cleanup();
  }
});

test('blood banks can release only their own reservations and admins can release emergency-wide', async (t) => {
  if (!(await requireDatabase(t))) return;
  try {
    const hospitalUser = await makeUser('HOSPITAL', 'release-hospital-user');
    const hospital = await makeHospital(hospitalUser._id, 'Release Hospital');
    const bankAUser = await makeUser('BLOOD_BANK', 'release-bank-a-user');
    const bankBUser = await makeUser('BLOOD_BANK', 'release-bank-b-user');
    const adminUser = await makeUser('ADMIN', 'release-admin-user');

    const makeBloodBank = async (userId: mongoose.Types.ObjectId, suffix: string) => {
      const bank = await BloodBank.create({
        userId,
        name: `${prefix} ${suffix}`,
        licenseNumber: `${prefix}-${suffix}`,
        type: 'STANDALONE',
        address: 'Integration Test Address',
        city: 'Test City',
        state: 'Test State',
        pincode: '400001',
        location: { type: 'Point', coordinates: [72.8777, 19.076] },
        contactPerson: 'Test Contact',
        contactPhone: '9999999999',
        contactEmail: `${prefix}-${suffix}@example.invalid`,
        operatingHours: '24/7',
        operationalStatus: 'OPEN',
        componentCapabilities: ['PRBC'],
      });
      createdIds.banks.push(bank._id);
      return bank;
    };

    const bankA = await makeBloodBank(bankAUser._id, 'Release Bank A');
    const bankB = await makeBloodBank(bankBUser._id, 'Release Bank B');
    const inventoryA = await Inventory.create({
      bloodBankId: bankA._id,
      bloodGroup: 'A+',
      component: 'PRBC',
      availableUnits: 3,
      reservedUnits: 0,
      totalUnits: 3,
      lastUpdated: new Date(),
    });
    const inventoryB = await Inventory.create({
      bloodBankId: bankB._id,
      bloodGroup: 'A+',
      component: 'PRBC',
      availableUnits: 6,
      reservedUnits: 0,
      totalUnits: 6,
      lastUpdated: new Date(),
    });
    createdIds.inventory.push(inventoryA._id, inventoryB._id);

    const emergencyA = await createRequest(hospital, hospitalUser._id, 'release-scope-a', 'RESOURCES_NOTIFIED');
    const emergencyB = await createRequest(hospital, hospitalUser._id, 'release-scope-b', 'RESOURCES_NOTIFIED');
    const createAcceptedMatch = async (
      request: InstanceType<typeof EmergencyRequest>,
      bank: InstanceType<typeof BloodBank>,
      user: InstanceType<typeof User>,
      rank: number
    ) => Match.create({
      emergencyRequestId: request._id,
      resourceType: 'BLOOD_BANK',
      resourceId: bank._id,
      resourceUserId: user._id,
      score: 90,
      rank,
      factors: { compatibilityScore: 100, availabilityScore: 100, distanceScore: 90, verificationScore: 100, responseReliabilityScore: 60, urgencyScore: 70 },
      compatibilityType: 'EXACT',
      distanceKm: rank,
      availableQuantity: 3,
      isVerified: true,
      reasons: ['reservation release ownership test'],
      status: 'ACCEPTED',
    });

    const matchA = await createAcceptedMatch(emergencyA, bankA, bankAUser, 1);
    const matchB1 = await createAcceptedMatch(emergencyB, bankB, bankBUser, 2);
    const matchB2 = await createAcceptedMatch(emergencyB, bankB, bankBUser, 3);
    const reservationA = await reserveAcceptedMatch(matchA._id.toString(), {
      userId: bankAUser._id.toString(),
      userName: bankAUser.name,
    });
    const reservationB1 = await reserveAcceptedMatch(matchB1._id.toString(), {
      userId: bankBUser._id.toString(),
      userName: bankBUser.name,
    });

    const bankAToken = await makeToken(bankAUser);
    const bankBToken = await makeToken(bankBUser);
    const adminToken = await makeToken(adminUser);
    const hospitalToken = await makeToken(hospitalUser);

    const crossBankReservationAttempt = await callApi(
      releaseInventoryReservation,
      '/api/inventory/release',
      bankAToken,
      'POST',
      {},
      { reservationId: reservationB1._id.toString(), reason: 'cross-bank attempt' }
    );
    assert.equal(crossBankReservationAttempt.status, 403);
    assert.equal((await Reservation.findById(reservationB1._id))?.status, 'ACTIVE');
    assert.equal((await Inventory.findById(inventoryB._id))?.reservedUnits, 3);

    const bankARelease = await callApi(
      releaseInventoryReservation,
      '/api/inventory/release',
      bankAToken,
      'POST',
      {},
      { reservationId: reservationA._id.toString(), reason: 'bank A release' }
    );
    assert.equal(bankARelease.status, 200);
    assert.equal((await Inventory.findById(inventoryA._id))?.availableUnits, 3);
    assert.equal((await Inventory.findById(inventoryA._id))?.reservedUnits, 0);

    const crossBankEmergencyAttempt = await callApi(
      releaseInventoryReservation,
      '/api/inventory/release',
      bankAToken,
      'POST',
      {},
      { emergencyRequestId: emergencyB._id.toString(), reason: 'cross-bank emergency attempt' }
    );
    assert.equal(crossBankEmergencyAttempt.status, 403);
    assert.equal((await Reservation.findById(reservationB1._id))?.status, 'ACTIVE');

    const bankBRelease = await callApi(
      releaseInventoryReservation,
      '/api/inventory/release',
      bankBToken,
      'POST',
      {},
      { reservationId: reservationB1._id.toString(), reason: 'bank B release' }
    );
    assert.equal(bankBRelease.status, 200);
    assert.equal((await Inventory.findById(inventoryB._id))?.availableUnits, 6);
    assert.equal((await Inventory.findById(inventoryB._id))?.reservedUnits, 0);

    const reservationB2 = await reserveAcceptedMatch(matchB2._id.toString(), {
      userId: bankBUser._id.toString(),
      userName: bankBUser.name,
    });

    const adminReleases = await Promise.all([
      callApi(
        releaseInventoryReservation,
        '/api/inventory/release',
        adminToken,
        'POST',
        {},
        { emergencyRequestId: emergencyB._id.toString(), reason: 'admin emergency-wide release' }
      ),
      callApi(
        releaseInventoryReservation,
        '/api/inventory/release',
        adminToken,
        'POST',
        {},
        { emergencyRequestId: emergencyB._id.toString(), reason: 'admin emergency-wide release' }
      ),
    ]);
    assert.ok(adminReleases.some((response) => response.status === 200));
    assert.ok(adminReleases.every((response) => [200, 404, 409].includes(response.status)));
    assert.equal((await Reservation.findById(reservationB2._id))?.status, 'RELEASED');
    assert.equal((await Inventory.findById(inventoryB._id))?.availableUnits, 6);
    assert.equal((await Inventory.findById(inventoryB._id))?.reservedUnits, 0);

    const duplicateAdminRelease = await callApi(
      releaseInventoryReservation,
      '/api/inventory/release',
      adminToken,
      'POST',
      {},
      { reservationId: reservationB2._id.toString(), reason: 'duplicate admin release' }
    );
    assert.equal(duplicateAdminRelease.status, 404);
    assert.equal((await Inventory.findById(inventoryB._id))?.availableUnits, 6);
    assert.equal((await Inventory.findById(inventoryB._id))?.reservedUnits, 0);

    const cancellationRequest = await createRequest(hospital, hospitalUser._id, 'cancel-release-interaction', 'RESOURCES_NOTIFIED');
    const cancellationMatch = await createAcceptedMatch(cancellationRequest, bankB, bankBUser, 1);
    const cancellationReservation = await reserveAcceptedMatch(cancellationMatch._id.toString(), {
      userId: bankBUser._id.toString(),
      userName: bankBUser.name,
    });
    const cancellationResponse = await callApi(
      updateEmergency,
      `/api/emergencies/${cancellationRequest._id}`,
      hospitalToken,
      'PATCH',
      { id: cancellationRequest._id.toString() },
      { status: 'CANCELLED', cancellationReason: 'hospital cancellation integration test' }
    );
    assert.equal(cancellationResponse.status, 200);
    assert.equal((await Reservation.findById(cancellationReservation._id))?.status, 'RELEASED');
    assert.equal((await Inventory.findById(inventoryB._id))?.availableUnits, 6);
    assert.equal((await Inventory.findById(inventoryB._id))?.reservedUnits, 0);
  } finally {
    await cleanup();
  }
});

after(async () => {
  await cleanup();
  if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
});
