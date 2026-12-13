import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  comparePasswords,
  hashPassword,
} from '../src/lib/auth/password.ts';
import {
  createProductionAdmin,
  PRODUCTION_ADMIN_ATLAS_HOST,
  PRODUCTION_ADMIN_DATABASE_NAME,
  ProductionAdminProvisioningError,
  validateProductionMongoUri,
  type ProductionAdminAccount,
  type ProductionAdminDependencies,
} from '../src/lib/services/production-admin-provisioning.ts';

const validUri =
  'mongodb+srv://admin:encoded%40password@rakhtsetu.nh4g1nv.mongodb.net/rakhtsetu_prod?retryWrites=true&w=majority&appName=RakhtSetu';

const validInput = {
  name: 'Production Admin',
  email: '  ADMIN@example.com ',
  phone: '+91 98765-43210',
  password: 'a-strong-password-123',
  passwordConfirmation: 'a-strong-password-123',
};

test('accepts only the expected production Atlas database identity', () => {
  assert.deepEqual(validateProductionMongoUri(validUri), {
    hostname: PRODUCTION_ADMIN_ATLAS_HOST,
    databaseName: PRODUCTION_ADMIN_DATABASE_NAME,
  });
});

test('rejects a URI targeting a different database', () => {
  assert.throws(
    () =>
      validateProductionMongoUri(
        validUri.replace('/rakhtsetu_prod?', '/rakhtsetu_test?')
      ),
    ProductionAdminProvisioningError
  );
});

test('rejects unexpected hosts, including lookalike cluster names', () => {
  const invalidHosts = [
    'other.mongodb.net',
    'rakhtsetu.nh4g1nv.mongodb.net.attacker.example',
    'localhost',
  ];

  for (const host of invalidHosts) {
    assert.throws(
      () =>
        validateProductionMongoUri(
          validUri.replace(PRODUCTION_ADMIN_ATLAS_HOST, host)
        ),
      ProductionAdminProvisioningError
    );
  }
});

test('rejects local, demo, test, non-SRV, and credential-free URIs', () => {
  const invalidUris = [
    'mongodb://localhost:27019/rakhtsetu_demo?replicaSet=rs0',
    'mongodb://localhost:27018/rakhtsetu_test?replicaSet=rs0',
    'mongodb://rakhtsetu.nh4g1nv.mongodb.net/rakhtsetu_prod',
    'mongodb+srv://user:pass@rakhtsetu.nh4g1nv.mongodb.net/rakhtsetu_prod?srvServiceName=other',
    'mongodb+srv://user:pass@rakhtsetu.nh4g1nv.mongodb.net/rakhtsetu_prod?tls=false',
    'mongodb+srv://user:pass@rakhtsetu.nh4g1nv.mongodb.net/rakhtsetu_prod?TLSAllowInvalidHostnames=true',
  ];

  for (const uri of invalidUris) {
    assert.throws(
      () => validateProductionMongoUri(uri),
      ProductionAdminProvisioningError
    );
  }
});

test('refuses any existing account at the requested email without hashing or writing', async () => {
  let createCalls = 0;
  let hashCalls = 0;
  let searchedEmail = '';
  const dependencies: ProductionAdminDependencies = {
    async findUserByEmail(email) {
      searchedEmail = email;
      return true;
    },
    async createUser() {
      createCalls += 1;
    },
    async hashPassword() {
      hashCalls += 1;
      return 'unused';
    },
  };

  await assert.rejects(
    createProductionAdmin(validInput, dependencies),
    /already exists/
  );
  assert.equal(searchedEmail, 'admin@example.com');
  assert.equal(hashCalls, 0);
  assert.equal(createCalls, 0);
});

test('hashes the password and creates one active, verified ADMIN account', async () => {
  const createdAccounts: ProductionAdminAccount[] = [];
  let searchedEmail = '';
  const dependencies: ProductionAdminDependencies = {
    async findUserByEmail(email) {
      searchedEmail = email;
      return false;
    },
    async createUser(account) {
      createdAccounts.push(account);
    },
    hashPassword,
  };

  const result = await createProductionAdmin(validInput, dependencies);
  assert.equal(result.email, 'admin@example.com');
  assert.equal(searchedEmail, 'admin@example.com');
  assert.equal(createdAccounts.length, 1);
  assert.deepEqual(
    {
      email: createdAccounts[0].email,
      name: createdAccounts[0].name,
      phone: createdAccounts[0].phone,
      role: createdAccounts[0].role,
      isActive: createdAccounts[0].isActive,
      verificationStatus: createdAccounts[0].verificationStatus,
    },
    {
      email: 'admin@example.com',
      name: 'Production Admin',
      phone: '+91 98765-43210',
      role: 'ADMIN',
      isActive: true,
      verificationStatus: 'VERIFIED',
    }
  );
  assert.notEqual(createdAccounts[0].password, validInput.password);
  assert.equal(
    await comparePasswords(validInput.password, createdAccounts[0].password),
    true
  );
});

test('rejects mismatched passwords before checking or creating an account', async () => {
  let databaseCalls = 0;
  const dependencies: ProductionAdminDependencies = {
    async findUserByEmail() {
      databaseCalls += 1;
      return false;
    },
    async createUser() {
      databaseCalls += 1;
    },
    async hashPassword() {
      databaseCalls += 1;
      return 'unused';
    },
  };

  await assert.rejects(
    createProductionAdmin(
      { ...validInput, passwordConfirmation: 'a-different-password' },
      dependencies
    ),
    /Passwords do not match/
  );
  assert.equal(databaseCalls, 0);
});

test('handles a duplicate-email race without modifying an existing account', async () => {
  let createCalls = 0;
  const dependencies: ProductionAdminDependencies = {
    async findUserByEmail() {
      return false;
    },
    async createUser() {
      createCalls += 1;
      throw { code: 11000 };
    },
    async hashPassword() {
      return 'hashed-password';
    },
  };

  await assert.rejects(
    createProductionAdmin(validInput, dependencies),
    /already exists/
  );
  assert.equal(createCalls, 1);
});
