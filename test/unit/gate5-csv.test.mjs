import test from 'node:test';
import assert from 'node:assert/strict';
import { safeCsvCell, toCsv } from '../../src/services/gate5Csv.ts';

test('CSV quotes commas, quotes and embedded newlines', () => {
  assert.equal(safeCsvCell('Smith, "Sam"'), '"Smith, ""Sam"""');
  assert.equal(safeCsvCell('line 1\nline 2'), '"line 1\nline 2"');
});
test('CSV preserves Unicode and serializes nullish values as empty cells', () => {
  assert.equal(safeCsvCell('München 東京'), '"München 東京"');
  assert.equal(safeCsvCell(null), '""');
  assert.equal(safeCsvCell(undefined), '""');
});
test('CSV neutralizes spreadsheet formula prefixes including leading whitespace', () => {
  for (const value of ['=1+1', '+SUM(A1:A2)', '-2+3', '@SUM(A1)', '  =HYPERLINK("https://evil.invalid")']) assert.ok(safeCsvCell(value).startsWith('"\''));
});
test('CSV uses deterministic headers, RFC 4180 CRLF and a trailing CRLF', () => {
  const actual = toCsv([{ email: 'a@example.org', name: 'Ada' }], ['email','name']);
  assert.equal(actual, ['"email","name"', '"a@example.org","Ada"', ''].join('\r\n'));
});
test('CSV rejects empty column definitions', () => {
  assert.throws(() => toCsv([{ email: 'a@example.org' }], []), /At least one CSV column/);
});
