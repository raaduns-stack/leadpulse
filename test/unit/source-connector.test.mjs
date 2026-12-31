import test from 'node:test';
import assert from 'node:assert/strict';
import { validateSourceConnectorInput, toPublicSourceConnector } from '../../src/sourceConnector.ts';

const base = {
  engine: 'mysql', host: 'db.example.net', port: 3306, database: 'trustedg_alpha-marketing-saas',
  schema: null, table: 'clients', username: 'leadpulse_ro', password: 'secret',
  ssl: true, fieldMapping: { company: 'company_name', website: 'website' },
};

test('accepts MySQL source connector settings', () => {
  assert.equal(validateSourceConnectorInput(base).engine, 'mysql');
});

test('accepts PostgreSQL source connector settings', () => {
  assert.equal(validateSourceConnectorInput({ ...base, engine: 'postgres', port: 5432, schema: 'public' }).engine, 'postgres');
});

test('rejects unsupported engines, unsafe identifiers and invalid ports', () => {
  assert.throws(() => validateSourceConnectorInput({ ...base, engine: 'sqlite' }));
  assert.throws(() => validateSourceConnectorInput({ ...base, table: 'clients; DROP TABLE users' }));
  assert.throws(() => validateSourceConnectorInput({ ...base, schema: 'public; DROP' }));
  assert.throws(() => validateSourceConnectorInput({ ...base, port: 70000 }));
});

test('public settings expose credential presence only', () => {
  const result = toPublicSourceConnector({
    source_db_engine: 'postgres', source_db_host: 'db.example.net', source_db_port: 5432,
    source_db_name: 'leads', source_db_schema: 'public', source_db_table: 'clients',
    source_db_user: 'reader', source_db_pass_enc: 'v1.encrypted', source_db_ssl: true,
    source_field_mapping: { company: 'company_name' },
  });
  assert.equal(result.hasPassword, true);
  assert.equal('password' in result, false);
});
