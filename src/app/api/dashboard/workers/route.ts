import { NextRequest, NextResponse } from 'next/server';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { authenticateRequest } from '../../../../auth';
import { createDatabasePool } from '../../../../db';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const execFileAsync = promisify(execFile);
const monitoredProcesses = [
  { name: 'web-dashboard', label: 'Web dashboard' },
  { name: 'crawlee-daemon', label: 'Crawlee daemon' },
  { name: 'enrich-worker', label: 'Enrichment worker' },
  { name: 'sender-relay', label: 'Campaign sender relay' },
  { name: 'reply-poller', label: 'Campaign reply poller' },
] as const;

type Pm2Process = {
  name?: string;
  pid?: number;
  pm2_env?: { status?: string; restart_time?: number; pm_uptime?: number };
};

export async function GET(request: NextRequest) {
  const pool = createDatabasePool();
  try {
    const user = await authenticateRequest(pool, request.headers.get('cookie'));
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    if (user.role !== 'admin') return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

    const { stdout } = await execFileAsync('/usr/bin/pm2', ['jlist'], {
      timeout: 5000,
      maxBuffer: 1024 * 1024,
      encoding: 'utf8',
    });
    const processes = JSON.parse(stdout) as Pm2Process[];
    const byName = new Map(processes.map((process) => [process.name, process]));
    const workers = monitoredProcesses.map(({ name, label }) => {
      const process = byName.get(name);
      const env = process?.pm2_env;
      const pmUptime = env?.pm_uptime;
      const restartCount = env?.restart_time;
      return {
        name,
        label,
        status: env?.status ?? 'not_registered',
        pid: Number.isInteger(process?.pid) && Number(process?.pid) > 0 ? process?.pid : null,
        restarts: typeof restartCount === 'number' && Number.isFinite(restartCount) ? restartCount : null,
        uptimeMs: env?.status === 'online' && Number.isFinite(pmUptime)
          ? Math.max(0, Date.now() - Number(pmUptime))
          : null,
      };
    });
    return NextResponse.json({ workers, source: 'pm2', observedAt: new Date().toISOString() }, {
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch {
    return NextResponse.json({ error: 'Worker runtime status unavailable' }, {
      status: 503,
      headers: { 'Cache-Control': 'no-store' },
    });
  } finally {
    await pool.end();
  }
}
