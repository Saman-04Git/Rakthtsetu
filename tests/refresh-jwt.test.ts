import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { SignJWT } from 'jose';

for (const line of fs.readFileSync('.env.local', 'utf8').split(/\r?\n/)) {
  const separator = line.indexOf('=');
  if (separator > 0 && !line.startsWith('#')) {
    const key = line.slice(0, separator);
    if (!process.env[key]) process.env[key] = line.slice(separator + 1);
  }
}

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
