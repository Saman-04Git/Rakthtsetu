import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { SignJWT } from 'jose';

test('Proxy-safe access-token verification does not require MongoDB environment', async () => {
  const environmentNames = [
    'NODE_ENV',
    'MONGODB_URI',
    'MONGODB_TEST_URI',
    'MONGODB_DEMO_URI',
    'DEMO_MODE',
    'SEED_ON_STARTUP',
    'JWT_REFRESH_SECRET',
  ] as const;
  const environment = process.env as Record<string, string | undefined>;
  const previousEnvironment = new Map<string, string | undefined>(
    environmentNames.map((name) => [name, environment[name]])
  );
  for (const name of environmentNames) delete environment[name];
  environment.NODE_ENV = 'development';

  try {
    const { verifyAccessToken } = await import(
      '../src/lib/auth/access-token-verification.ts'
    );
    const accessSecret = process.env.JWT_ACCESS_SECRET;
    assert.ok(accessSecret);
    const payload = {
      userId: randomUUID(),
      sessionId: randomUUID(),
      email: 'proxy-test@example.invalid',
      role: 'DONOR',
      name: 'Proxy Test',
      verificationStatus: 'VERIFIED',
    } as const;
    const token = await new SignJWT(payload)
      .setProtectedHeader({ alg: 'HS256' })
      .setIssuedAt()
      .setExpirationTime('15m')
      .sign(new TextEncoder().encode(accessSecret));

    const verified = await verifyAccessToken(token);
    assert.equal(verified?.userId, payload.userId);
    assert.equal(verified?.sessionId, payload.sessionId);
    assert.equal(verified?.role, payload.role);
    assert.equal(verified?.verificationStatus, payload.verificationStatus);
  } finally {
    for (const [name, value] of previousEnvironment) {
      if (value === undefined) delete environment[name];
      else environment[name] = value;
    }
  }
});

test('access and refresh JWTs carry session identity and legacy refresh tokens are rejected', async () => {
  const { signAccessToken, signRefreshToken, verifyAccessToken, verifyRefreshToken } =
    await import('../src/lib/auth/jwt.ts');
  const { createRefreshTokenIdentity } = await import('../src/lib/auth/refresh-family.ts');
  const sessionId = randomUUID();
  const identity = createRefreshTokenIdentity();
  const userId = randomUUID();

  const accessToken = await signAccessToken({
    userId,
    sessionId,
    email: 'session-test@example.invalid',
    role: 'DONOR',
    name: 'Session Test',
    verificationStatus: 'VERIFIED',
  });
  const access = await verifyAccessToken(accessToken);
  assert.equal(access?.sessionId, sessionId);

  const refreshToken = await signRefreshToken({
    userId,
    sessionId,
    jti: identity.jti,
    expiresAt: identity.expiresAt,
  });
  const refresh = await verifyRefreshToken(refreshToken);
  assert.equal(refresh?.sessionId, sessionId);
  assert.equal(refresh?.jti, identity.jti);

  const expiredToken = await signRefreshToken({
    userId,
    sessionId,
    jti: randomUUID(),
    expiresAt: new Date(Date.now() - 1000),
  });
  assert.equal(await verifyRefreshToken(expiredToken), null);

  const refreshSecret = process.env.JWT_REFRESH_SECRET;
  assert.ok(refreshSecret);
  const legacyToken = await new SignJWT({ userId })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('7d')
    .sign(new TextEncoder().encode(refreshSecret));
  assert.equal(await verifyRefreshToken(legacyToken), null);

  const accessSecret = process.env.JWT_ACCESS_SECRET;
  assert.ok(accessSecret);
  const legacyAccessToken = await new SignJWT({
    userId,
    email: 'session-test@example.invalid',
    role: 'DONOR',
    name: 'Session Test',
    verificationStatus: 'VERIFIED',
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('15m')
    .sign(new TextEncoder().encode(accessSecret));
  assert.equal(await verifyAccessToken(legacyAccessToken), null);
});
