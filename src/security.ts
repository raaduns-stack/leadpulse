import { createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual, createHash } from 'node:crypto';
import bcrypt from 'bcryptjs';

const SESSION_TTL_SECONDS = 60 * 60 * 12;
const COOKIE_NAME = 'leadpulse_session';
// Production cookie scope follows the approved LeadPulse production domain.
// Share the central session with first-party subdomains (leadspulse.uk and campaigns.leadspulse.uk).
const COOKIE_DOMAIN = process.env.NODE_ENV === 'production' ? '.leadspulse.uk' : undefined;

function masterKey(): Buffer {
  const value = process.env.MASTER_ENCRYPTION_KEY;
  if (!value) throw new Error('MASTER_ENCRYPTION_KEY is required');
  const key = /^[a-f0-9]{64}$/i.test(value) ? Buffer.from(value, 'hex') : Buffer.from(value, 'base64');
  if (key.length !== 32) throw new Error('MASTER_ENCRYPTION_KEY must encode exactly 32 bytes');
  return key;
}

function sessionKey(): Buffer {
  return createHmac('sha256', masterKey()).update('leadpulse/session-signing/v1').digest();
}

export async function hashPassword(password: string): Promise<string> {
  if (password.length < 12 || Buffer.byteLength(password, 'utf8') > 72) throw new Error('Password must be at least 12 characters and no more than 72 UTF-8 bytes');
  return bcrypt.hash(password, 12);
}

export async function verifyPassword(password: string, encoded: string): Promise<boolean> {
  if (!/^[$]2[aby][$]12[$]/.test(encoded) || Buffer.byteLength(password, 'utf8') > 72) return false;
  try { return await bcrypt.compare(password, encoded); } catch { return false; }
}

export function encryptSecret(plaintext: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', masterKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  return ['v1', iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), ciphertext.toString('base64url')].join('.');
}

export function decryptSecret(envelope: string): string {
  const [version, ivText, tagText, ciphertextText, extra] = envelope.split('.');
  if (version !== 'v1' || !ivText || !tagText || ciphertextText === undefined || extra !== undefined) {
    throw new Error('Unsupported encrypted secret envelope');
  }
  const iv = Buffer.from(ivText, 'base64url');
  const tag = Buffer.from(tagText, 'base64url');
  const ciphertext = Buffer.from(ciphertextText, 'base64url');
  if (iv.length !== 12 || tag.length !== 16) throw new Error('Invalid encrypted secret envelope');
  const decipher = createDecipheriv('aes-256-gcm', masterKey(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
}

export interface SessionClaims { sub: string; sid: string; role: string; iat: number; exp: number; }

export function signSession(userId: string, sessionId: string, role: string): string {
  const now = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(JSON.stringify({ sub: userId, sid: sessionId, role, iat: now, exp: now + SESSION_TTL_SECONDS })).toString('base64url');
  const input = `${header}.${payload}`;
  return `${input}.${createHmac('sha256', sessionKey()).update(input).digest('base64url')}`;
}

export function verifySession(token: string): SessionClaims | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const input = `${parts[0]}.${parts[1]}`;
    const actual = Buffer.from(parts[2], 'base64url');
    const expected = createHmac('sha256', sessionKey()).update(input).digest();
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null;
    const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
    const claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as SessionClaims;
    const now = Math.floor(Date.now() / 1000);
    const validHeader = header && typeof header === 'object' && header.alg === 'HS256' && header.typ === 'JWT'
      && Object.keys(header).length === 2;
    const validClaims = claims && typeof claims === 'object'
      && typeof claims.sub === 'string' && /^[1-9][0-9]*$/.test(claims.sub)
      && typeof claims.sid === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(claims.sid)
      && typeof claims.role === 'string' && ['admin', 'operator', 'readonly'].includes(claims.role)
      && Number.isSafeInteger(claims.iat) && Number.isSafeInteger(claims.exp)
      && claims.iat <= now + 60 && claims.iat > 0
      && claims.exp > now && claims.exp > claims.iat
      && claims.exp - claims.iat <= SESSION_TTL_SECONDS;
    if (!validHeader || !validClaims || Object.keys(claims).length !== 5) return null;
    return claims;
  } catch {
    return null;
  }
}

export function sessionCookie(token: string): string {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  const domain = COOKIE_DOMAIN ? `; Domain=${COOKIE_DOMAIN}` : '';
  return `${COOKIE_NAME}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_TTL_SECONDS}${secure}${domain}`;
}

export function clearSessionCookie(): string {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  const domain = COOKIE_DOMAIN ? `; Domain=${COOKIE_DOMAIN}` : '';
  return `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}${domain}`;
}

export function readSessionCookie(cookieHeader: string | null): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(';')) {
    const [name, ...value] = part.trim().split('=');
    if (name === COOKIE_NAME) return value.join('=') || null;
  }
  return null;
}

export function hashForAudit(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}
