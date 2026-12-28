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
      <p style={{ color: '#9ca3af' }}>The authenticated workspace shell is ready. Discovery and lead operations are implemented in subsequent stage-gated work.</p>
      <form action="/api/auth/logout" method="post"><button style={{ padding: '10px 16px', border: 0, borderRadius: 6, background: '#374151', color: 'white' }}>Sign out</button></form>
    </main>
  );
}
