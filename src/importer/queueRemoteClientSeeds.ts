import pg from 'pg';
const { Pool } = pg;
const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
function normalizeWebsite(value: string | null): { url: string; domain: string } | null {
  if (!value?.trim()) return null;
  let raw = value.trim();
  if (!/^https?:\/\//i.test(raw)) raw = `https://${raw}`;
  try {
    const u = new URL(raw);
    if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password) return null;
    const host = u.hostname.toLowerCase().replace(/^www\./, '');
    if (!host || !host.includes('.') || host === 'localhost') return null;
    return { url: `${u.protocol}//${u.host}/`, domain: host };
  } catch { return null; }
}
async function main() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const settings = await client.query('SELECT discovery_enabled,serper_enabled FROM system_settings WHERE id=1');
    const s = settings.rows[0];
    const batch = await client.query(`SELECT r.* FROM remote_clients r LEFT JOIN clients c ON c.source_client_id=r.source_client_id WHERE c.id IS NULL ORDER BY r.id LIMIT 100 FOR UPDATE OF r SKIP LOCKED`);
    let created = 0, suppressed = 0, noWebsite = 0, existingSeed = 0;
    for (const r of batch.rows) {
      const site = normalizeWebsite(r.website);
      const email = typeof r.email === 'string' ? r.email.trim().toLowerCase() : '';
      const emailDomain = email.includes('@') ? email.split('@').pop()! : '';
      const blocked = await client.query(`SELECT 1 FROM suppression_list WHERE (email IS NOT NULL AND lower(email)=lower($1)) OR (domain IS NOT NULL AND lower(domain)=lower($2)) LIMIT 1`, [email || null, site?.domain ?? (emailDomain || null)]);
      if (blocked.rowCount) { suppressed++; continue; }
      const internal = await client.query(`INSERT INTO clients (source_client_id,company,website,email,firstname,lastname,title,industry,city,company_city,country,linkedin,employees,crawl_status,enrichment_status) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,'pending','pending') ON CONFLICT (source_client_id) WHERE source_client_id IS NOT NULL DO NOTHING RETURNING id`, [r.source_client_id,r.company,r.website,r.email,r.firstname,r.lastname,r.title,r.industry,r.city,r.company_city,r.country,r.linkedin,r.employees]);
      if (!internal.rowCount) continue;
      if (!site) { noWebsite++; continue; }
      const seed = await client.query(`INSERT INTO seed_urls (url,domain,source_client_id,discovery_source,hop_depth,status) VALUES ($1,$2,$3,'record_queue',0,'pending') ON CONFLICT (url,hop_depth) DO NOTHING RETURNING id`, [site.url,site.domain,r.source_client_id]);
      if (seed.rowCount) created++; else existingSeed++;
    }
    await client.query('COMMIT');
    process.stdout.write(JSON.stringify({ examined:batch.rows.length,internal_clients_created:batch.rows.length-suppressed,root_seeds_created:created,suppressed,no_website:noWebsite,existing_seed:existingSeed,discovery_enabled:s?.discovery_enabled===true,serper_enabled:s?.serper_enabled===true })+'\n');
  } catch (e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
}
main().catch(e=>{process.stderr.write(`Seed preparation failed: ${e instanceof Error?e.message:'unknown'}\n`);process.exitCode=1;}).finally(()=>pool.end());
