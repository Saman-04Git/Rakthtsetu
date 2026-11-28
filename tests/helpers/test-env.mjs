if (process.env.NODE_ENV && process.env.NODE_ENV !== 'test') {
  throw new Error('Tests must run with NODE_ENV=test.');
}
if (process.env.MONGODB_URI !== undefined) {
  throw new Error('MONGODB_URI is forbidden in test processes; use MONGODB_TEST_URI.');
}

process.env.NODE_ENV = 'test';
process.env.JWT_ACCESS_SECRET ??= 'synthetic-unit-access-secret-000000000000000000000000';
process.env.JWT_REFRESH_SECRET ??= 'synthetic-unit-refresh-secret-000000000000000000000000';
