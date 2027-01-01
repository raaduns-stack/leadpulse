import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { createDatabasePool } from '../../db';
import { authenticateRequest } from '../../auth';
import DashboardMetrics from './dashboard-metrics';
import DashboardWorkers from './dashboard-workers';

export const dynamic = 'force-dynamic';

export default async function MainPage() {
  let user = null;
  let pool;
  try {
    pool = createDatabasePool();
    user = await authenticateRequest(pool, (await cookies()).toString());
  } catch {
    redirect('/login');
  } finally {
    await pool?.end();
  }
  if (!user) redirect('/login');

  return (
    <main style={{ maxWidth: 1180, margin: '0 auto', padding: '34px 22px 60px' }}>
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 16, flexWrap: 'wrap', marginBottom: 28 }}>
        <div>
          <div style={{ color: '#34d399', fontSize: 12, fontWeight: 700, letterSpacing: 3 }}>LEADPULSE / CRAWLFORGE</div>
          <h1 style={{ color: '#f8fafc', fontSize: 28, margin: '9px 0 5px' }}>Operations Dashboard</h1>
          <p style={{ color: '#94a3b8', fontSize: 13, margin: 0 }}>Signed in as {user.email} · {user.role}</p>
        </div>
        <form action="/api/auth/logout" method="post">
          <button type="submit" style={{ background: '#334155', border: 0, color: 'white', padding: '10px 14px', borderRadius: 8, cursor: 'pointer' }}>Sign out</button>
        </form>
      </header>

      {user.role === 'admin' && (
        <nav aria-label="Administrator workspace" style={{ display: 'flex', flexWrap: 'wrap', gap: 16, marginBottom: 24 }}>
          <a href="/discovery" style={{ color: '#93c5fd' }}>Discovery &amp; Serper →</a>
          <a href="/settings" style={{ color: '#93c5fd' }}>Admin settings →</a>
          <a href="/senders" style={{ color: '#93c5fd' }}>Campaign sender management →</a>
          <a href="https://campaign.leadspulse.uk/" style={{ color: '#93c5fd' }}>Campaign centre (SSO) →</a>
        </nav>
      )}
      <nav aria-label="Lead workspace" style={{ display: 'flex', flexWrap: 'wrap', gap: 16, marginBottom: 24 }}>
        <a href="/leads" style={{ color: '#93c5fd' }}>Leads Explorer →</a>
        <a href="https://campaign.leadspulse.uk/admin" style={{ color: '#93c5fd' }}>Campaign workspace →</a>
      </nav>

      <DashboardMetrics />
      {user.role === 'admin' && <DashboardWorkers />}

      <section style={{ marginTop: 22, background: '#111c2e', border: '1px solid #263449', borderRadius: 12, padding: 20 }}>
        <h2 style={{ color: '#e2e8f0', fontSize: 14, margin: '0 0 8px', letterSpacing: 1, textTransform: 'uppercase' }}>System integrity</h2>
        <p style={{ color: '#94a3b8', fontSize: 13, lineHeight: 1.7, margin: 0 }}>
          Metrics are read directly from the LeadPulse PostgreSQL application database. Worker controls and activity history are omitted until verified runtime and audit contracts are available.
        </p>
      </section>
      <footer style={{ color: '#64748b', fontSize: 11, marginTop: 24 }}>Authenticated workspace · Live database metrics</footer>
    </main>
  );
}
