export type SourceDbEngine = 'mysql' | 'postgres';

export interface SourceConnectorInput {
  engine: SourceDbEngine;
  host: string;
  port: number;
  database: string;
  schema: string | null;
  table: string;
  username: string;
  password?: string;
  clearPassword?: boolean;
  ssl: boolean;
  fieldMapping: Record<string, string>;
}

export interface PublicSourceConnector {
  engine: SourceDbEngine;
  host: string | null;
  port: number;
  database: string | null;
  schema: string | null;
  table: string;
  username: string | null;
  hasPassword: boolean;
  ssl: boolean;
  fieldMapping: Record<string, string>;
}

const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_$]{0,127}$/;

export function validateSourceConnectorInput(value: unknown): SourceConnectorInput {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Settings payload must be an object');
  const input = value as Record<string, unknown>;
  const engine = input.engine;
  if (engine !== 'mysql' && engine !== 'postgres') throw new Error('engine must be mysql or postgres');
  const host = typeof input.host === 'string' ? input.host.trim() : '';
  const database = typeof input.database === 'string' ? input.database.trim() : '';
  const table = typeof input.table === 'string' ? input.table.trim() : '';
  const username = typeof input.username === 'string' ? input.username.trim() : '';
  const schema = input.schema === undefined || input.schema === null || input.schema === '' ? null : input.schema;
  if (!host || host.length > 255 || /[\s/\\]/.test(host)) throw new Error('A valid database host is required');
  if (!database || database.length > 255) throw new Error('A valid database name is required');
  if (!IDENTIFIER.test(table)) throw new Error('Table must be a simple SQL identifier');
  if (schema !== null && (typeof schema !== 'string' || !IDENTIFIER.test(schema))) throw new Error('Schema must be a simple SQL identifier');
  if (!username || username.length > 255) throw new Error('A database username is required');
  const port = input.port;
  if (!Number.isInteger(port) || Number(port) < 1 || Number(port) > 65535) throw new Error('port must be between 1 and 65535');
  if (typeof input.ssl !== 'boolean') throw new Error('ssl must be a boolean');
  const password = input.password === undefined ? undefined : input.password;
  if (password !== undefined && (typeof password !== 'string' || password.length > 4096)) throw new Error('password must be at most 4096 characters');
  if (input.clearPassword !== undefined && typeof input.clearPassword !== 'boolean') throw new Error('clearPassword must be a boolean');
  if (input.clearPassword === true && typeof password === 'string' && password.length > 0) throw new Error('Do not provide password and clearPassword together');
  const fieldMapping = input.fieldMapping === undefined ? {} : input.fieldMapping;
  if (!fieldMapping || typeof fieldMapping !== 'object' || Array.isArray(fieldMapping)) throw new Error('fieldMapping must be an object');
  const entries = Object.entries(fieldMapping as Record<string, unknown>);
  if (entries.length > 100 || entries.some(([key, column]) => !/^[a-z][a-z0-9_]{0,63}$/.test(key) || typeof column !== 'string' || !IDENTIFIER.test(column))) {
    throw new Error('fieldMapping must contain valid LeadPulse tokens and source column identifiers');
  }
  return {
    engine, host, port: Number(port), database,
    schema: schema as string | null, table, username,
    ...(password === undefined ? {} : { password: password as string }),
    ...(input.clearPassword === true ? { clearPassword: true } : {}),
    ssl: input.ssl, fieldMapping: fieldMapping as Record<string, string>,
  };
}

export function toPublicSourceConnector(row: Record<string, unknown>): PublicSourceConnector {
  let fieldMapping: Record<string, string> = {};
  const raw = row.source_field_mapping;
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) fieldMapping = raw as Record<string, string>;
  else if (typeof raw === 'string') {
    try { fieldMapping = JSON.parse(raw) as Record<string, string>; } catch { /* keep empty mapping */ }
  }
  return {
    engine: row.source_db_engine === 'postgres' ? 'postgres' : 'mysql',
    host: typeof row.source_db_host === 'string' ? row.source_db_host : null,
    port: Number(row.source_db_port),
    database: typeof row.source_db_name === 'string' ? row.source_db_name : null,
    schema: typeof row.source_db_schema === 'string' ? row.source_db_schema : null,
    table: String(row.source_db_table || 'clients'),
    username: typeof row.source_db_user === 'string' ? row.source_db_user : null,
    hasPassword: Boolean(row.source_db_pass_enc),
    ssl: row.source_db_ssl !== false,
    fieldMapping,
  };
}
