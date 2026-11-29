export const MONGODB_DEMO_DATABASE_NAME = 'rakhtsetu_demo';
export const MONGODB_DEMO_URI =
  'mongodb://localhost:27019/rakhtsetu_demo?replicaSet=rs0';

export function validateMongoDemoUri(value: string): string {
  if (value !== MONGODB_DEMO_URI) {
    throw new Error(
      'MONGODB_DEMO_URI must be exactly mongodb://localhost:27019/rakhtsetu_demo?replicaSet=rs0.'
    );
  }

  return value;
}

export function isDemoSeedTargetAllowed(input: {
  nodeEnv: 'development' | 'test' | 'production';
  demoMode: 'true' | 'false';
  mongodbDemoUri?: string;
}): boolean {
  return (
    input.nodeEnv === 'development' &&
    input.demoMode === 'true' &&
    input.mongodbDemoUri === MONGODB_DEMO_URI
  );
}
