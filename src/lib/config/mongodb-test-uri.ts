import { validateMongoDemoUri } from '@/lib/config/mongodb-demo-uri';

export const MONGODB_TEST_DATABASE_NAME = 'rakthsetu_test';
export const MONGODB_TEST_REPLICA_SET = 'rs0';
export const MONGODB_TEST_HOST = 'localhost';
export const MONGODB_TEST_PORT = '27018';

export function validateMongoTestUri(value: string): string {
  let uri: URL;
  try {
    uri = new URL(value);
  } catch {
    throw new Error('MONGODB_TEST_URI must be a valid MongoDB connection URI.');
  }

  if (uri.protocol !== 'mongodb:') {
    throw new Error('MONGODB_TEST_URI must use mongodb://, not mongodb+srv://.');
  }
  if (uri.hostname !== MONGODB_TEST_HOST || uri.port !== MONGODB_TEST_PORT) {
    throw new Error('MONGODB_TEST_URI must target localhost:27018.');
  }
  const authority = value.slice(value.indexOf('://') + 3).split(/[/?#]/, 1)[0];
  if (uri.username || uri.password || authority.includes('@')) {
    throw new Error('MONGODB_TEST_URI must not contain credentials.');
  }
  if (uri.pathname !== `/${MONGODB_TEST_DATABASE_NAME}`) {
    throw new Error(`MONGODB_TEST_URI must use the ${MONGODB_TEST_DATABASE_NAME} database.`);
  }
  if (
    uri.hash ||
    uri.searchParams.getAll('replicaSet').length !== 1 ||
    uri.searchParams.get('replicaSet') !== MONGODB_TEST_REPLICA_SET
  ) {
    throw new Error('MONGODB_TEST_URI must specify replicaSet=rs0 and no fragment.');
  }
  for (const key of uri.searchParams.keys()) {
    if (key !== 'replicaSet') {
      throw new Error(`MONGODB_TEST_URI option "${key}" is not allowed.`);
    }
  }

  return value;
}

export function getMongoUriForEnvironment(input: {
  nodeEnv: 'development' | 'test' | 'production';
  mongodbUri?: string;
  mongodbTestUri?: string;
  mongodbDemoUri?: string;
  demoMode?: 'true' | 'false';
}): string | undefined {
  if (input.nodeEnv === 'test') {
    if (input.demoMode === 'true') {
      throw new Error('DEMO_MODE is not allowed when NODE_ENV=test.');
    }
    if (input.mongodbUri !== undefined) {
      throw new Error('MONGODB_URI must not be set when NODE_ENV=test.');
    }
    if (input.mongodbDemoUri !== undefined) {
      throw new Error('MONGODB_DEMO_URI is not allowed when NODE_ENV=test.');
    }
    return input.mongodbTestUri === undefined
      ? undefined
      : validateMongoTestUri(input.mongodbTestUri);
  }

  if (input.mongodbTestUri !== undefined) {
    throw new Error('MONGODB_TEST_URI is only allowed when NODE_ENV=test.');
  }
  if (input.demoMode === 'true') {
    if (input.nodeEnv !== 'development') {
      throw new Error('DEMO_MODE is only allowed in development.');
    }
    if (input.mongodbDemoUri === undefined) {
      throw new Error('MONGODB_DEMO_URI is required when DEMO_MODE=true.');
    }
    return validateMongoDemoUri(input.mongodbDemoUri);
  }
  if (input.mongodbDemoUri !== undefined) {
    throw new Error(
      'MONGODB_DEMO_URI is only allowed in development when DEMO_MODE=true.'
    );
  }
  if (!input.mongodbUri) {
    throw new Error('MONGODB_URI is required outside test mode.');
  }

  return input.mongodbUri;
}
