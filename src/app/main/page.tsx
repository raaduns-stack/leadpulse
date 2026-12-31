import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { createDatabasePool } from '../../db';
import { authenticateRequest } from '../../auth';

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
    <main style={{ maxWidth: 760, margin: '10vh auto', padding: 28 }}>
      <p style={{ color: '#60a5fa', fontWeight: 700, letterSpacing: 2 }}>LEADPULSE / MAIN</p>
      <h1>Operations dashboard</h1>
      <p>Signed in as {user.email} · {user.role}</p>
      <p style={{ color: '#9ca3af' }}>The discovery queue is available for direct website seeding. Record-driven discovery and crawler automation are being delivered in the next stages.</p>
      {user.role === 'admin' && (
        <nav aria-label="Administrator workspace" style={{ display: 'flex', flexWrap: 'wrap', gap: 16, margin: '22px 0' }}>
          <a href="/settings" style={{ color: '#93c5fd' }}>Admin settings · database credentials →</a>
          <a href="/discovery" style={{ color: '#93c5fd' }}>Discovery &amp; Serper configuration →</a>
          <a href="/senders" style={{ color: '#93c5fd' }}>Campaign Operations · Sender management →</a>
        </nav>
      )}
      <form action="/api/auth/logout" method="post"><button style={{ padding: '10px 16px', border: 0, borderRadius: 6, background: '#374151', color: 'white' }}>Sign out</button></form>
    </main>
  );
}
