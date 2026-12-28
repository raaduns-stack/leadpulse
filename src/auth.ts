import type { Pool } from 'pg';
import { readSessionCookie, verifySession } from './security.js';

export interface AuthenticatedUser { id: string; email: string; role: string; }

export async function authenticateRequest(pool: Pool, cookieHeader: string | null): Promise<AuthenticatedUser | null> {
  const token = readSessionCookie(cookieHeader);
  if (!token) return null;
  const claims = verifySession(token);
  if (!claims) return null;
  const result = await pool.query(
    `SELECT u.id, u.email, u.role
       FROM user_sessions s
       JOIN users u ON u.id = s.user_id
      WHERE s.id = $1::uuid AND s.user_id = $2
        AND s.expires_at > NOW() AND s.revoked = FALSE AND u.is_active = TRUE`,
    [claims.sid, claims.sub],
  );
  if (result.rowCount !== 1) return null;
  return { id: String(result.rows[0].id), email: result.rows[0].email, role: result.rows[0].role };
}
