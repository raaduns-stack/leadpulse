import test from 'node:test';
import assert from 'node:assert/strict';
import { safeCsvCell, toCsv } from '../../src/services/gate5Csv.ts';

test('CSV fields quote commas, quotes, and embedded newlines', () => {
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
  assert.equal(safeCsvCell('ordinary text'), '"ordinary text"');
});

test('CSV has deterministic headers, RFC 4180 CRLF records, and trailing CRLF', () => {
  assert.equal(toCsv([{ email: 'a@example.org', name: 'Ada' }], ['email', 'name']), '"email","name"\r\n"a@example.org","Ada"\r\n');
});

test('CSV rejects an empty column definition', () => {
  assert.throws(() => toCsv([{ email: 'a@example.org' }], []), /At least one CSV column/);
});
