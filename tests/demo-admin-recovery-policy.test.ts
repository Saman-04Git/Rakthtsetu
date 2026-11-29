import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import {
  assertDemoAdminRecoveryEnvironment,
  assertDemoAdminRecoveryReplicaSet,
  assertDemoAdminRecoveryServiceDatabase,
  DEMO_ADMIN_HOST,
  DEMO_ADMIN_PORT,
  DEMO_ADMIN_REPLICA_SET,
} from '../src/lib/config/demo-admin-recovery.ts';
import {
  MONGODB_DEMO_DATABASE_NAME,
  MONGODB_DEMO_URI,
} from '../src/lib/config/mongodb-demo-uri.ts';
import { MONGODB_TEST_DATABASE_NAME } from '../src/lib/config/mongodb-test-uri.ts';

const allowedEnvironment = {
  nodeEnv: 'development',
  demoMode: 'true',
  mongodbDemoUri: MONGODB_DEMO_URI,
  interactive: true,
};

test('allows only an interactive development demo invocation with the exact local URI', () => {
  assert.doesNotThrow(() => assertDemoAdminRecoveryEnvironment(allowedEnvironment));
  assert.doesNotThrow(() =>
    assertDemoAdminRecoveryEnvironment({
      ...allowedEnvironment,
      mongodbUri: MONGODB_DEMO_URI,
    })
  );
});

test('refuses production, test, Atlas, wrong-database, and non-interactive configurations', () => {
  const invalidEnvironments = [
    { ...allowedEnvironment, nodeEnv: 'production' },
    { ...allowedEnvironment, nodeEnv: 'test' },
    { ...allowedEnvironment, demoMode: 'false' },
    { ...allowedEnvironment, mongodbDemoUri: 'mongodb+srv://cluster.example/production' },
    {
      ...allowedEnvironment,
      mongodbDemoUri: 'mongodb://localhost:27019/production?replicaSet=rs0',
    },
    {
      ...allowedEnvironment,
      mongodbUri: 'mongodb+srv://cluster.example/production',
    },
    { ...allowedEnvironment, mongodbTestUri: 'mongodb://localhost:27018/rakhtsetu_test?replicaSet=rs0' },
    { ...allowedEnvironment, interactive: false },
  ];

  for (const environment of invalidEnvironments) {
    assert.throws(() => assertDemoAdminRecoveryEnvironment(environment));
  }
});

test('accepts only the local demo replica-set primary identity', () => {
  assert.doesNotThrow(() =>
    assertDemoAdminRecoveryReplicaSet({
      databaseName: MONGODB_DEMO_DATABASE_NAME,
      replicaSetName: DEMO_ADMIN_REPLICA_SET,
      member: `${DEMO_ADMIN_HOST}:${DEMO_ADMIN_PORT}`,
      hosts: [`${DEMO_ADMIN_HOST}:${DEMO_ADMIN_PORT}`],
      isWritablePrimary: true,
    })
  );

  const invalidIdentities = [
    { databaseName: 'production' },
    { databaseName: MONGODB_TEST_DATABASE_NAME },
    { databaseName: MONGODB_DEMO_DATABASE_NAME, member: 'atlas.example:27017' },
    { databaseName: MONGODB_DEMO_DATABASE_NAME, replicaSetName: 'other' },
    {
      databaseName: MONGODB_DEMO_DATABASE_NAME,
      replicaSetName: DEMO_ADMIN_REPLICA_SET,
      member: `${DEMO_ADMIN_HOST}:${DEMO_ADMIN_PORT}`,
      hosts: [`${DEMO_ADMIN_HOST}:${DEMO_ADMIN_PORT}`, 'other.example:27017'],
      isWritablePrimary: true,
    },
  ];

  for (const identity of invalidIdentities) {
    assert.throws(() => assertDemoAdminRecoveryReplicaSet(identity));
  }
});

test('service database guard allows only local demo or isolated test database in matching modes', () => {
  assert.doesNotThrow(() =>
    assertDemoAdminRecoveryServiceDatabase({
      nodeEnv: 'development',
      databaseName: MONGODB_DEMO_DATABASE_NAME,
    })
  );
  assert.doesNotThrow(() =>
    assertDemoAdminRecoveryServiceDatabase({
      nodeEnv: 'test',
      databaseName: MONGODB_TEST_DATABASE_NAME,
    })
  );
  assert.throws(() =>
    assertDemoAdminRecoveryServiceDatabase({
      nodeEnv: 'production',
      databaseName: MONGODB_DEMO_DATABASE_NAME,
    })
  );
  assert.throws(() =>
    assertDemoAdminRecoveryServiceDatabase({
      nodeEnv: 'development',
      databaseName: MONGODB_TEST_DATABASE_NAME,
    })
  );
  assert.throws(() =>
    assertDemoAdminRecoveryServiceDatabase({
      nodeEnv: 'test',
      databaseName: MONGODB_DEMO_DATABASE_NAME,
    })
  );
});

test('the executable refuses non-interactive invocations before environment loading or database access', () => {
  const result = spawnSync(
    process.execPath,
    ['--import', 'tsx', 'scripts/recover-demo-admin.ts'],
    {
      cwd: process.cwd(),
      env: { ...process.env, NODE_ENV: 'test' },
      input: '',
      encoding: 'utf8',
      timeout: 15_000,
    }
  );

  assert.equal(result.status, 1);
  assert.match(result.stderr, /interactive local terminal/i);
});
