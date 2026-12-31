import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { createDatabasePool } from '../../db';
import { authenticateRequest } from '../../auth';
import LlmSettingsForm from './llm-settings-form';
import SourceConnectorForm from './source-connector-form';
import Link from 'next/link';

export const dynamic = 'force-dynamic';

export default async function SettingsPage() {
  const pool = createDatabasePool();
  let user;
  try { user = await authenticateRequest(pool, (await cookies()).getAll().map(({ name, value }) => `${name}=${value}`).join('; ')); }
  catch { redirect('/login'); }
  finally { await pool.end(); }
  if (!user) redirect('/login');
  if (user.role !== 'admin') redirect('/main');

  return (
    <main style={{ maxWidth: 900, margin: '6vh auto', padding: 28 }}>
      <p style={{ color: '#60a5fa', fontWeight: 700, letterSpacing: 2 }}>LEADPULSE / ADMIN</p>
      <h1 style={{ fontSize: 32, marginBottom: 8 }}>Settings</h1>
      <p style={{ color: '#9ca3af', marginBottom: 28 }}>Runtime configuration. Credentials are encrypted at rest and never returned to the browser.</p>
      <LlmSettingsForm />
      <SourceConnectorForm />
      <p style={{ marginTop: 20 }}><Link href="/discovery" style={{ color: "#93c5fd" }}>Open Record Discovery &amp; Serper Rules →</Link></p>
      <p style={{ marginTop: 28 }}><a href="/main" style={{ color: '#93c5fd' }}>Back to dashboard</a></p>
    </main>
  );
}
