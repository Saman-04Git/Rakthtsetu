import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  getMongoUriForEnvironment,
  validateMongoTestUri,
} from '../src/lib/config/mongodb-test-uri.ts';

const validTestUri = 'mongodb://localhost:27018/rakthsetu_test?replicaSet=rs0';

test('accepts only the dedicated local replica-set test URI', () => {
  assert.equal(validateMongoTestUri(validTestUri), validTestUri);
  assert.equal(
    getMongoUriForEnvironment({
      nodeEnv: 'test',
      mongodbTestUri: validTestUri,
    }),
    validTestUri
  );
});

test('rejects missing or production MongoDB configuration in test mode', () => {
  assert.equal(getMongoUriForEnvironment({ nodeEnv: 'test' }), undefined);
  assert.throws(
    () =>
      getMongoUriForEnvironment({
        nodeEnv: 'test',
        mongodbUri: 'mongodb://production.example/app',
      }),
    /MONGODB_URI must not be set/
  );
  assert.throws(() => validateMongoTestUri(''), /valid MongoDB connection URI/);
});

test('rejects SRV, remote hosts, credentials, and non-test database names', () => {
  const invalidUris = [
    'mongodb+srv://localhost/rakthsetu_test?replicaSet=rs0',
    'mongodb://db.example.com:27018/rakthsetu_test?replicaSet=rs0',
    'mongodb://user:pass@localhost:27018/rakthsetu_test?replicaSet=rs0',
    'mongodb://@localhost:27018/rakthsetu_test?replicaSet=rs0',
    'mongodb://localhost:27018/production?replicaSet=rs0',
    'mongodb://localhost:27017/rakthsetu_test?replicaSet=rs0',
  ];

  for (const uri of invalidUris) {
    assert.throws(() => validateMongoTestUri(uri));
  }
});

test('requires exactly replicaSet=rs0 and rejects topology-changing options', () => {
  assert.throws(
    () => validateMongoTestUri('mongodb://localhost:27018/rakthsetu_test'),
    /replicaSet=rs0/
  );
  assert.throws(
    () =>
      validateMongoTestUri(
        'mongodb://localhost:27018/rakthsetu_test?replicaSet=other'
      ),
    /replicaSet=rs0/
  );
  assert.throws(
    () =>
      validateMongoTestUri(
        'mongodb://localhost:27018/rakthsetu_test?replicaSet=rs0&directConnection=true'
      ),
    /option "directConnection" is not allowed/
  );
});

test('does not use a test URI outside test mode', () => {
  assert.throws(
    () =>
      getMongoUriForEnvironment({
        nodeEnv: 'development',
        mongodbUri: 'mongodb://localhost/app',
        mongodbTestUri: validTestUri,
      }),
    /only allowed when NODE_ENV=test/
  );
  assert.throws(
    () => getMongoUriForEnvironment({ nodeEnv: 'production' }),
    /MONGODB_URI is required/
  );
});
