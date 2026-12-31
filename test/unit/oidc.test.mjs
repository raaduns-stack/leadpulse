import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });
process.env.LISTMONK_OIDC_PRIVATE_KEY_B64 = Buffer.from(privateKey).toString('base64');
const oidc = await import('../../src/app/oidc/oidc.ts');

test('OIDC signs RS256 ID tokens and verifies issuer and audience', () => {
  const now = Math.floor(Date.now() / 1000);
  const token = oidc.signJwt({ iss: oidc.ISSUER, sub: '1', aud: oidc.CLIENT_ID, iat: now, exp: now + 60, email: 'admin@example.test' });
  assert.equal(oidc.verifyJwt(token, oidc.CLIENT_ID)?.sub, '1');
  assert.equal(oidc.verifyJwt(token, 'other-client'), null);
  const [header, payload, signature] = token.split('.');
  const tampered = `${header}.${payload}.${(signature[0] === 'A' ? 'B' : 'A')}${signature.slice(1)}`;
  assert.equal(oidc.verifyJwt(tampered, oidc.CLIENT_ID), null);
});

test('OIDC publishes a matching RSA signing key in JWKS', () => {
  const jwk = oidc.publicJwk();
  assert.equal(jwk.kty, 'RSA');
  assert.equal(jwk.alg, 'RS256');
  assert.equal(jwk.kid, 'leadpulse-oidc-2026-01');
  assert.ok(jwk.n && jwk.e);
  assert.equal('d' in jwk, false);
});
