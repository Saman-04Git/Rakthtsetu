import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SEVERITY_LEVELS, TERMINAL_STATUSES } from '../src/lib/engine/compatibility.ts';
import {
  canTransitionEmergencyAlert,
  classifyEmergencyAlertEvent,
  filterPreviouslyQueuedRecipients,
  isTerminalEmergencyStatus,
  selectEmergencyAlertRecipients,
  type EmergencyAlertRecipientCandidate,
} from '../src/lib/engine/emergency-alert-policy.ts';

const activeStatus = 'RESOURCES_NOTIFIED';

test('preserves the existing emergency severity definitions and classifies only critical triggers', () => {
  assert.deepEqual(SEVERITY_LEVELS, ['CRITICAL', 'HIGH', 'NORMAL']);
  assert.equal(
    classifyEmergencyAlertEvent({
      trigger: 'EMERGENCY_CREATED',
      severity: 'CRITICAL',
      emergencyStatus: activeStatus,
    }),
    'CRITICAL_CREATED'
  );
  assert.equal(
    classifyEmergencyAlertEvent({
      trigger: 'EMERGENCY_ESCALATED',
      severity: 'CRITICAL',
      emergencyStatus: 'ESCALATED',
    }),
    'ESCALATED'
  );
  assert.equal(
    classifyEmergencyAlertEvent({
      trigger: 'NO_SUITABLE_RESOURCES',
      severity: 'CRITICAL',
      emergencyStatus: activeStatus,
    }),
    'NO_RESOURCES'
  );
  assert.equal(
    classifyEmergencyAlertEvent({
      trigger: 'STATUS_UPDATED',
      severity: 'CRITICAL',
      emergencyStatus: activeStatus,
    }),
    null
  );
  assert.equal(
    classifyEmergencyAlertEvent({
      trigger: 'EMERGENCY_CREATED',
      severity: 'HIGH',
      emergencyStatus: activeStatus,
    }),
    null
  );
});

test('filters terminal emergencies from every critical event trigger', () => {
  for (const status of TERMINAL_STATUSES) {
    assert.equal(isTerminalEmergencyStatus(status), true);
    for (const trigger of [
      'EMERGENCY_CREATED',
      'EMERGENCY_ESCALATED',
      'NO_SUITABLE_RESOURCES',
    ] as const) {
      assert.equal(
        classifyEmergencyAlertEvent({
          trigger,
          severity: 'CRITICAL',
          emergencyStatus: status,
        }),
        null
      );
    }
  }
});

test('selects only authorized and eligible recipients without returning donor details', () => {
  const candidates: EmergencyAlertRecipientCandidate[] = [
    {
      userId: 'donor-eligible',
      role: 'DONOR',
      isActive: true,
      isVerified: true,
      isAvailable: true,
      emergencyNotificationsEnabled: true,
      eligibleByExistingMatchingRules: true,
    },
    {
      userId: 'donor-opted-out',
      role: 'DONOR',
      isActive: true,
      isVerified: true,
      isAvailable: true,
      emergencyNotificationsEnabled: false,
      eligibleByExistingMatchingRules: true,
    },
    {
      userId: 'donor-no-match',
      role: 'DONOR',
      isActive: true,
      isVerified: true,
      isAvailable: true,
      emergencyNotificationsEnabled: true,
      eligibleByExistingMatchingRules: false,
    },
    {
      userId: 'bank-eligible',
      role: 'BLOOD_BANK',
      isActive: true,
      isVerified: true,
      hasRequiredAvailableInventory: true,
      eligibleByExistingMatchingRules: true,
    },
    {
      userId: 'hospital-owner',
      role: 'HOSPITAL',
      isActive: true,
      isAuthorized: true,
      ownsEmergency: true,
    },
    {
      userId: 'admin-authorized',
      role: 'ADMIN',
      isActive: true,
      isAuthorized: true,
    },
    {
      userId: 'admin-inactive',
      role: 'ADMIN',
      isActive: false,
      isAuthorized: true,
    },
  ];

  const recipients = selectEmergencyAlertRecipients(candidates);
  assert.deepEqual(recipients, [
    { userId: 'donor-eligible', role: 'DONOR' },
    { userId: 'bank-eligible', role: 'BLOOD_BANK' },
    { userId: 'hospital-owner', role: 'HOSPITAL' },
    { userId: 'admin-authorized', role: 'ADMIN' },
  ]);
  assert.deepEqual(Object.keys(recipients[0]).sort(), ['role', 'userId']);
});

test('prevents duplicate event-recipient deliveries using deterministic keys', () => {
  const event = { emergencyId: 'emergency-1', eventType: 'ESCALATED' as const, revision: 2 };
  const recipients = [
    { userId: 'user-1', role: 'ADMIN' as const },
    { userId: 'user-1', role: 'ADMIN' as const },
    { userId: 'user-2', role: 'ADMIN' as const },
  ];
  const existing = ['emergency-1:ESCALATED:2:user-1:IN_APP'];

  assert.deepEqual(filterPreviouslyQueuedRecipients(event, recipients, existing), [
    { userId: 'user-2', role: 'ADMIN' },
  ]);
});

test('allows only forward lifecycle transitions', () => {
  assert.equal(canTransitionEmergencyAlert('ACTIVE', 'ACKNOWLEDGED'), true);
  assert.equal(canTransitionEmergencyAlert('ACTIVE', 'RESOLVED'), true);
  assert.equal(canTransitionEmergencyAlert('ACKNOWLEDGED', 'RESOLVED'), true);
  assert.equal(canTransitionEmergencyAlert('ACKNOWLEDGED', 'ACTIVE'), false);
  assert.equal(canTransitionEmergencyAlert('RESOLVED', 'ACTIVE'), false);
});
