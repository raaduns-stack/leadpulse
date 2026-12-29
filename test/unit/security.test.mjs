import test from 'node:test';
import assert from 'node:assert/strict';

process.env.MASTER_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString('base64');
process.env.NODE_ENV = 'production';
const security = await import('../../src/security.ts');

test('AES-256-GCM encrypt/decrypt round trip', () => {
  const encrypted = security.encryptSecret('credential-value');
  assert.notEqual(encrypted, 'credential-value');
  assert.equal(security.decryptSecret(encrypted), 'credential-value');
});

test('AES-256-GCM rejects tampered ciphertext', () => {
  const encrypted = security.encryptSecret('credential-value');
  const parts = encrypted.split('.');
  parts[3] = Buffer.from('tampered').toString('base64url');
  assert.throws(() => security.decryptSecret(parts.join('.')));
});

test('session JWT verifies and rejects tampering', () => {
  const token = security.signSession('42', 'd2719a7d-2b88-4a5f-9e6c-9b71a9e5cc3d', 'admin');
  assert.equal(security.verifySession(token)?.sub, '42');
  assert.equal(security.verifySession(token + 'x'), null);
});

test('password hash verifies without storing plaintext', async () => {
  const hash = await security.hashPassword('correct horse battery staple');
  assert.notEqual(hash, 'correct horse battery staple');
  assert.equal(await security.verifyPassword('correct horse battery staple', hash), true);
  assert.equal(await security.verifyPassword('wrong password', hash), false);
});

test('session JWT rejects invalid claim types, roles and identifiers', () => {
  assert.equal(security.verifySession(security.signSession('not-a-user-id', 'd2719a7d-2b88-4a5f-9e6c-9b71a9e5cc3d', 'admin')), null);
  assert.equal(security.verifySession(security.signSession('42', 'not-a-uuid', 'admin')), null);
  assert.equal(security.verifySession(security.signSession('42', 'd2719a7d-2b88-4a5f-9e6c-9b71a9e5cc3d', 'root')), null);
});

test('session cookies use the canonical parent-domain scope', () => {
  const token = security.signSession('42', 'd2719a7d-2b88-4a5f-9e6c-9b71a9e5cc3d', 'admin');
  assert.match(security.sessionCookie(token), /; Domain=\\.leadpulse\\.uk$/);
  assert.match(security.clearSessionCookie(), /; Domain=\\.leadpulse\\.uk$/);
});
