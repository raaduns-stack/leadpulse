import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { authenticateRequest } from '../../auth';
import { createDatabasePool } from '../../db';
import SendersConsole from './senders-console';
export const dynamic = 'force-dynamic';
export default async function SendersPage() {
  const pool = createDatabasePool();
  let user;
  try { user = await authenticateRequest(pool, (await cookies()).getAll().map(item => `${item.name}=${item.value}`).join(';')); }
  catch { redirect('/login'); }
  finally { await pool.end(); }
  if (!user) redirect('/login');
  if (user.role !== 'admin') redirect('/main');
  return <SendersConsole />;
}
