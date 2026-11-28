import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  isDemoSeedTargetAllowed,
  MONGODB_DEMO_URI,
  validateMongoDemoUri,
} from '../src/lib/config/mongodb-demo-uri.ts';
import { getMongoUriForEnvironment } from '../src/lib/config/mongodb-test-uri.ts';

const expectedDemoUri =
  'mongodb://localhost:27019/rakhtsetu_demo?replicaSet=rs0';

test('accepts only the exact disposable local demo URI', () => {
  assert.equal(MONGODB_DEMO_URI, expectedDemoUri);
  assert.equal(validateMongoDemoUri(expectedDemoUri), expectedDemoUri);
  assert.equal(
    getMongoUriForEnvironment({
      nodeEnv: 'development',
      demoMode: 'true',
      mongodbDemoUri: expectedDemoUri,
    }),
    expectedDemoUri
  );
});

test('server environment validation accepts the exact local demo URI', async () => {
  const environmentNames = [
    'NODE_ENV',
    'MONGODB_URI',
    'MONGODB_TEST_URI',
    'MONGODB_DEMO_URI',
    'DEMO_MODE',
    'SEED_ON_STARTUP',
    'SEED_SECRET',
    'JWT_ACCESS_SECRET',
    'JWT_REFRESH_SECRET',
    'NEXT_PUBLIC_APP_URL',
    'NEXT_PUBLIC_APP_NAME',
    'NEXT_PUBLIC_MAP_TILE_URL',
    'NEXT_PUBLIC_MAP_ATTRIBUTION',
  ] as const;
  const environment = process.env as Record<string, string | undefined>;
  const previousEnvironment = new Map<string, string | undefined>(
    environmentNames.map((name) => [name, environment[name]])
  );
  for (const name of environmentNames) delete environment[name];
  Object.assign(environment, {
    NODE_ENV: 'development',
    MONGODB_URI: expectedDemoUri,
    MONGODB_DEMO_URI: expectedDemoUri,
    DEMO_MODE: 'true',
    SEED_SECRET: 'synthetic-demo-seed-secret-000000000000',
    JWT_ACCESS_SECRET: 'synthetic-demo-access-secret-000000000000',
    JWT_REFRESH_SECRET: 'synthetic-demo-refresh-secret-000000000000',
  });

  try {
    const { env } = await import('../src/lib/config/env.ts');
    assert.equal(env.MONGODB_URI, expectedDemoUri);
    assert.equal(env.MONGODB_DEMO_URI, expectedDemoUri);
    assert.equal(env.DEMO_MODE, 'true');
  } finally {
    for (const [name, value] of previousEnvironment) {
      if (value === undefined) delete environment[name];
      else environment[name] = value;
    }
  }
});

test('rejects remote, credentialed, non-demo, and option-extended demo URIs', () => {
  const invalidUris = [
    'mongodb+srv://localhost/rakhtsetu_demo?replicaSet=rs0',
    'mongodb://example.com:27019/rakhtsetu_demo?replicaSet=rs0',
    'mongodb://127.0.0.1:27019/rakhtsetu_demo?replicaSet=rs0',
    'mongodb://user:pass@localhost:27019/rakhtsetu_demo?replicaSet=rs0',
    'mongodb://localhost:27018/rakhtsetu_demo?replicaSet=rs0',
    'mongodb://localhost:27019/production?replicaSet=rs0',
    'mongodb://localhost:27019/rakhtsetu_demo?replicaSet=rs0&directConnection=true',
  ];

  for (const uri of invalidUris) {
    assert.throws(() => validateMongoDemoUri(uri));
  }
});

test('demo mode never falls back to MONGODB_URI', () => {
  const remoteUri = 'mongodb+srv://cluster.example/production';

  assert.equal(
    getMongoUriForEnvironment({
      nodeEnv: 'development',
      demoMode: 'true',
      mongodbUri: remoteUri,
      mongodbDemoUri: MONGODB_DEMO_URI,
    }),
    MONGODB_DEMO_URI
  );
  assert.throws(
    () =>
      getMongoUriForEnvironment({
        nodeEnv: 'development',
        demoMode: 'true',
        mongodbUri: remoteUri,
      }),
    /MONGODB_DEMO_URI is required/
  );
});

test('demo URI is unavailable outside development demo mode', () => {
  assert.throws(
    () =>
      getMongoUriForEnvironment({
        nodeEnv: 'production',
        demoMode: 'true',
        mongodbUri: 'mongodb://production.example/app',
        mongodbDemoUri: MONGODB_DEMO_URI,
      }),
    /DEMO_MODE is only allowed in development/
  );
  assert.throws(
    () =>
      getMongoUriForEnvironment({
        nodeEnv: 'development',
        demoMode: 'false',
        mongodbUri: 'mongodb://localhost/app',
        mongodbDemoUri: MONGODB_DEMO_URI,
      }),
    /only allowed in development when DEMO_MODE=true/
  );
});

test('seed guard requires development, demo mode, and the exact local URI', () => {
  const allowedConfig = {
    nodeEnv: 'development' as const,
    demoMode: 'true' as const,
    mongodbDemoUri: MONGODB_DEMO_URI,
  };
  assert.equal(isDemoSeedTargetAllowed(allowedConfig), true);
  assert.equal(
    isDemoSeedTargetAllowed({ ...allowedConfig, mongodbDemoUri: undefined }),
    false
  );
  assert.equal(
    isDemoSeedTargetAllowed({ ...allowedConfig, nodeEnv: 'production' }),
    false
  );
  assert.equal(
    isDemoSeedTargetAllowed({ ...allowedConfig, demoMode: 'false' }),
    false
  );
  assert.equal(
    isDemoSeedTargetAllowed({
      ...allowedConfig,
      mongodbDemoUri: 'mongodb+srv://cluster.example/production',
    }),
    false
  );
});
