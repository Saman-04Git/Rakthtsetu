import {
  MONGODB_DEMO_DATABASE_NAME,
  MONGODB_DEMO_URI,
  validateMongoDemoUri,
} from './mongodb-demo-uri';
import { MONGODB_TEST_DATABASE_NAME } from './mongodb-test-uri';

export { MONGODB_DEMO_DATABASE_NAME };

export const DEMO_ADMIN_EMAIL = 'admin@demo.rakthsetu.in';
export const DEMO_ADMIN_REPLICA_SET = 'rs0';
export const DEMO_ADMIN_HOST = 'localhost';
export const DEMO_ADMIN_PORT = '27019';

export interface DemoAdminRecoveryEnvironment {
  nodeEnv?: string;
  demoMode?: string;
  mongodbDemoUri?: string;
  mongodbUri?: string;
  mongodbTestUri?: string;
  interactive: boolean;
}

export function assertDemoAdminRecoveryEnvironment(
  input: DemoAdminRecoveryEnvironment
): void {
  if (!input.interactive) {
    throw new Error('Admin recovery requires an interactive local terminal.');
  }
  if (input.nodeEnv !== 'development' || input.demoMode !== 'true') {
    throw new Error('Admin recovery is allowed only in development demo mode.');
  }
  if (input.mongodbTestUri !== undefined) {
    throw new Error('Admin recovery cannot run with a test database URI.');
  }
  if (input.mongodbUri !== undefined && input.mongodbUri !== MONGODB_DEMO_URI) {
    throw new Error('Admin recovery refuses non-demo MongoDB URIs.');
  }

  try {
    validateMongoDemoUri(input.mongodbDemoUri || '');
  } catch {
    throw new Error('Admin recovery requires the exact local demo database URI.');
  }
}

export interface DemoReplicaSetIdentity {
  databaseName?: string;
  replicaSetName?: string;
  member?: string;
  hosts?: unknown;
  isWritablePrimary?: boolean;
}

export function assertDemoAdminRecoveryReplicaSet(
  identity: DemoReplicaSetIdentity
): void {
  const expectedMember = `${DEMO_ADMIN_HOST}:${DEMO_ADMIN_PORT}`;
  if (
    identity.databaseName !== MONGODB_DEMO_DATABASE_NAME ||
    identity.replicaSetName !== DEMO_ADMIN_REPLICA_SET ||
    identity.member !== expectedMember ||
    identity.isWritablePrimary !== true ||
    !Array.isArray(identity.hosts) ||
    identity.hosts.length !== 1 ||
    identity.hosts[0] !== expectedMember
  ) {
    throw new Error('Connected MongoDB server is not the local demo replica-set primary.');
  }
}

export function assertDemoAdminRecoveryServiceDatabase(input: {
  nodeEnv?: string;
  databaseName?: string;
}): void {
  const isLocalDemo =
    input.nodeEnv === 'development' &&
    input.databaseName === MONGODB_DEMO_DATABASE_NAME;
  const isIsolatedTest =
    input.nodeEnv === 'test' &&
    input.databaseName === MONGODB_TEST_DATABASE_NAME;

  if (!isLocalDemo && !isIsolatedTest) {
    throw new Error('Admin recovery service refuses this environment or database.');
  }
}
