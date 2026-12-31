const FORMULA_PREFIX = /^[\u0000-\u0020]*[=+@-]/;

export function safeCsvCell(value: unknown): string {
  let text = value === null || value === undefined ? '' : String(value);
  if (FORMULA_PREFIX.test(text)) text = "'" + text;
  return '"' + text.replace(/"/g, '""') + '"';
}

export function toCsv<Row extends Record<string, unknown>>(rows: readonly Row[], columns: readonly (keyof Row & string)[]): string {
  if (columns.length === 0) throw new Error('At least one CSV column is required');
  const header = columns.map(safeCsvCell).join(',');
  const records = rows.map(row => columns.map(column => safeCsvCell(row[column])).join(','));
  return [header, ...records].join('\r\n') + '\r\n';
}
