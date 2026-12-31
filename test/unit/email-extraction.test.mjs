import test from 'node:test';
import assert from 'node:assert/strict';
import { extractEmailsFromHtml } from '../../src/crawler/emailExtraction.ts';

function cloudflareEncode(email, key = 0x42) {
  const bytes = [key];
  for (const character of email) bytes.push(character.charCodeAt(0) ^ key);
  return bytes.map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

test('extracts visible and mailto addresses and deduplicates case-insensitively', () => {
  const result = extractEmailsFromHtml('<a href="mailto:Sales@Example.com">Contact</a><p>sales@example.com</p>');
  assert.deepEqual(result.map((entry) => entry.email), ['sales@example.com']);
});

test('normalizes bracket-obfuscated addresses', () => {
  const result = extractEmailsFromHtml('<p>sales [at] example [dot] org</p><p>info (at) example (dot) org</p>');
  assert.deepEqual(result.map((entry) => entry.email), ['sales@example.org', 'info@example.org']);
});

test('decodes Cloudflare data-cfemail values', () => {
  const encoded = cloudflareEncode('hello@example.com');
  const result = extractEmailsFromHtml('<span data-cfemail="' + encoded + '"></span>');
  assert.deepEqual(result, [{ email: 'hello@example.com', source: 'cloudflare' }]);
});

test('rejects malformed addresses and enforces the HTML input cap', () => {
  assert.deepEqual(extractEmailsFromHtml('<p>bad@@example.com</p><p>a@localhost</p>'), []);
  assert.throws(() => extractEmailsFromHtml('x'.repeat(2 * 1024 * 1024 + 1)), /2 MiB/);
});
