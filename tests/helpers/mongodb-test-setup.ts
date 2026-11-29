import mongoose from 'mongoose';
import {
  MONGODB_TEST_DATABASE_NAME,
  MONGODB_TEST_HOST,
  MONGODB_TEST_PORT,
  MONGODB_TEST_REPLICA_SET,
  validateMongoTestUri,
} from '../../src/lib/config/mongodb-test-uri.ts';

export function assertMongoTestConfiguration(): void {
  if (process.env.NODE_ENV !== 'test') {
    throw new Error('MongoDB integration tests require NODE_ENV=test.');
  }
  if (process.env.MONGODB_URI !== undefined) {
    throw new Error('MONGODB_URI is forbidden in MongoDB integration tests.');
  }
  validateMongoTestUri(process.env.MONGODB_TEST_URI || '');
}

assertMongoTestConfiguration();

export async function assertTestDatabaseIdentity(): Promise<void> {
  if (mongoose.connection.readyState !== 1 || !mongoose.connection.db) {
    throw new Error('MongoDB test connection is not ready.');
  }
  if (mongoose.connection.db.databaseName !== MONGODB_TEST_DATABASE_NAME) {
    throw new Error('Connected database is not the dedicated MongoDB test database.');
  }

  const hello = await mongoose.connection.db.admin().command({ hello: 1 });
  if (hello.setName !== MONGODB_TEST_REPLICA_SET || hello.isWritablePrimary !== true) {
    throw new Error('MongoDB test connection is not the writable rs0 replica-set primary.');
  }
  if (hello.me !== `${MONGODB_TEST_HOST}:${MONGODB_TEST_PORT}`) {
    throw new Error('MongoDB connection did not reach the advertised localhost:27018 member.');
  }

  const hosts: unknown = hello.hosts;
  if (
    !Array.isArray(hosts) ||
    hosts.length !== 1 ||
    hosts[0] !== `${MONGODB_TEST_HOST}:${MONGODB_TEST_PORT}`
  ) {
    throw new Error('MongoDB rs0 must advertise only localhost:27018.');
  }
}
