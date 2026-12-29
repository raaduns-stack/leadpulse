const FORMULA_PREFIX = /^[\u0000-\u0020]*[=+@\-]/;

/** Neutralize spreadsheet formulas without changing ordinary CSV field content. */
export function safeCsvCell(value: unknown): string {
  let text = value === null || value === undefined ? '' : String(value);
  if (FORMULA_PREFIX.test(text)) text = "'" + text;
  return '"' + text.replace(/"/g, '""') + '"';
}

/** RFC 4180 CSV with deterministic caller-supplied column order and CRLF records. */
export function toCsv<Row extends Record<string, unknown>>(rows: readonly Row[], columns: readonly (keyof Row & string)[]): string {
  if (columns.length === 0) throw new Error('At least one CSV column is required');
  const header = columns.map(safeCsvCell).join(',');
  const records = rows.map(row => columns.map(column => safeCsvCell(row[column])).join(','));
  return [header, ...records].join('\r\n') + '\r\n';
}
