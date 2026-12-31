import mysql from 'mysql2/promise';
import pg from 'pg';
import { decryptSecret } from '../security.ts';

const { Pool } = pg;
const DAILY_LIMIT = 100;
const PAGE_SIZE = 1000;
const OWNER = `daily-import-${process.pid}`;

type SourceRow = {
  id: string | number; company: string | null; website: string | null; email: string | null;
  firstname: string | null; lastname: string | null; title: string | null; industry: string | null;
  city: string | null; company_city: string | null; country: string | null;
  person_linkedin_url: string | null; employees: string | null;
};

const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
const clean = (v: unknown): string | null => typeof v === 'string' && v.trim() ? v.trim() : null;
const employeeCount = (v: unknown): number | null => {
  if (typeof v !== 'string' && typeof v !== 'number') return null;
  const n = Number(String(v).replace(/[^0-9.-]/g, ''));
  return Number.isSafeInteger(n) && n >= 0 && n <= 2147483647 ? n : null;
};

async function main() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required');
  const settings = await pool.query(`SELECT source_db_host,source_db_port,source_db_name,source_db_user,source_db_pass_enc,source_db_table,source_field_mapping FROM system_settings WHERE id=1`);
  const s = settings.rows[0];
  if (!s?.source_db_pass_enc || !s.source_db_host || !s.source_db_name || !s.source_db_user) throw new Error('Remote source connector is not configured');
  if (s.source_db_table !== 'clients') throw new Error('Configured source table is not clients');
  const source = await mysql.createConnection({
    host: s.source_db_host, port: Number(s.source_db_port), database: s.source_db_name,
    user: s.source_db_user, password: decryptSecret(s.source_db_pass_enc),
    connectTimeout: 10000, multipleStatements: false,
  });
  const db = await pool.connect();
  try {
    const lock = await db.query('SELECT pg_try_advisory_lock($1) AS locked', [724190031]);
    if (!lock.rows[0]?.locked) { process.stdout.write('Import skipped: another importer holds the lock.\n'); return; }
    const daily = await db.query('SELECT COUNT(*)::int AS count FROM remote_clients WHERE import_batch_date=CURRENT_DATE');
    const remaining = Math.max(0, DAILY_LIMIT - Number(daily.rows[0].count));
    if (!remaining) { process.stdout.write('Daily import limit already reached.\n'); return; }

    const [[bounds]] = await source.query('SELECT MIN(id) AS min_id, MAX(id) AS max_id FROM clients') as [Array<{min_id:number|string|null;max_id:number|string|null}>, unknown];
    if (bounds.min_id == null || bounds.max_id == null) throw new Error('Remote clients table is empty');
    const minId = BigInt(bounds.min_id); const maxId = BigInt(bounds.max_id);
    const span = maxId - minId + 1n;
    const start = minId + BigInt(Math.floor(Math.random() * Number(span > BigInt(Number.MAX_SAFE_INTEGER) ? BigInt(Number.MAX_SAFE_INTEGER) : span)));
    const selected: SourceRow[] = [];
    const scan = async (from: bigint, to: bigint) => {
      let cursor = from;
      while (cursor <= to && selected.length < remaining) {
        const [rows] = await source.query(
          'SELECT id,company,website,email,firstname,lastname,title,industry,city,company_city,country,person_linkedin_url,employees FROM clients WHERE id >= ? AND id <= ? ORDER BY id ASC LIMIT ?',
          [cursor.toString(), to.toString(), PAGE_SIZE],
        ) as [SourceRow[], unknown];
        if (!rows.length) break;
        cursor = BigInt(rows[rows.length - 1].id) + 1n;
        const ids = rows.map(r => String(r.id));
        const known = await db.query('SELECT client_record_id FROM client_record_claims WHERE client_record_id = ANY($1::bigint[])', [ids]);
        const consumed = new Set(known.rows.map(r => String(r.client_record_id)));
        for (const row of rows) { if (!consumed.has(String(row.id)) && selected.length < remaining) selected.push(row); }
      }
    };
    await scan(start, maxId);
    if (selected.length < remaining) await scan(minId, start - 1n);

    if (!selected.length) { process.stdout.write('No unconsumed source records found in sampled ranges.\n'); return; }

    await db.query('BEGIN');
    try {
      const selectedIds = selected.map(r => String(r.id));
      const inserted = await db.query(
        `INSERT INTO client_record_claims (client_record_id,random_bucket,status,leased_by,consumed_at,updated_at)
         SELECT id,mod(abs(hashtextextended(id::text,0)),1024)::smallint,'consumed',$2,NOW(),NOW()
         FROM unnest($1::bigint[]) AS id ON CONFLICT (client_record_id) DO NOTHING RETURNING client_record_id`,
        [selectedIds, OWNER],
      );
      const actuallyClaimed = new Set(inserted.rows.map(r => String(r.client_record_id)));
      const rows = selected.filter(r => actuallyClaimed.has(String(r.id)));
      for (const r of rows) {
        await db.query(
          `INSERT INTO remote_clients (source_client_id,company,website,email,firstname,lastname,title,industry,city,company_city,country,linkedin,employees,random_bucket,import_batch_date)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,mod(abs(hashtextextended($1::bigint::text,0)),1024)::smallint,CURRENT_DATE)
           ON CONFLICT (source_client_id) DO NOTHING`,
          [String(r.id),clean(r.company),clean(r.website),clean(r.email),clean(r.firstname),clean(r.lastname),clean(r.title),clean(r.industry),clean(r.city),clean(r.company_city),clean(r.country),clean(r.person_linkedin_url),employeeCount(r.employees)],
        );
      }
      await db.query('COMMIT');
      process.stdout.write(JSON.stringify({ imported: rows.length, daily_limit: DAILY_LIMIT, daily_before: Number(daily.rows[0].count), date: new Date().toISOString().slice(0,10) }) + '\n');
    } catch (error) { await db.query('ROLLBACK'); throw error; }
  } finally {
    try { await db.query('SELECT pg_advisory_unlock($1)', [724190031]); } catch {}
    db.release(); await source.end();
  }
}

main().catch(error => { process.stderr.write(`Daily remote import failed: ${error instanceof Error ? error.message : 'unknown error'}\n`); process.exitCode = 1; }).finally(() => pool.end());
