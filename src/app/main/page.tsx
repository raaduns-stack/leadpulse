import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { createDatabasePool } from '../../db';
import { authenticateRequest } from '../../auth';
import DiscoveryOperations from './discovery-operations';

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
    <main style={{ maxWidth: 960, margin: '6vh auto', padding: 28 }}>
      <p style={{ color: '#60a5fa', fontWeight: 700, letterSpacing: 2 }}>LEADPULSE / MAIN</p>
      <h1>Operations dashboard</h1>
      <p>Signed in as {user.email} · {user.role}</p>
      {user.role === 'admin' && <DiscoveryOperations />}
      <form action="/api/auth/logout" method="post" style={{ marginTop: 28 }}>
        <button style={{ padding: '10px 16px', border: 0, borderRadius: 6, background: '#374151', color: 'white' }}>Sign out</button>
      </form>
    </main>
  );
}
