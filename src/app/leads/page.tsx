import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { authenticateRequest } from '../../auth';
import { createDatabasePool } from '../../db';
import LeadsExplorer from './LeadsExplorer';

export const dynamic = 'force-dynamic';

export default async function LeadsPage() {
  const pool = createDatabasePool();
  let user;
  try { user = await authenticateRequest(pool, (await cookies()).toString()); }
  finally { await pool.end(); }
  if (!user) redirect('/login');
  return <LeadsExplorer role={user.role} />;
}
