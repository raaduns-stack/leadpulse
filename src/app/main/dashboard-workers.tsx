'use client';

import { useCallback, useEffect, useState } from 'react';

type Worker = {
  name: string;
  label: string;
  status: string;
  pid: number | null;
  restarts: number | null;
  uptimeMs: number | null;
};

function uptime(value: number | null) {
  if (value === null) return '—';
  const seconds = Math.floor(value / 1000);
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return days ? `${days}d ${hours}h` : hours ? `${hours}h ${minutes}m` : `${minutes}m`;
}

export default function DashboardWorkers() {
  const [workers, setWorkers] = useState<Worker[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await fetch('/api/dashboard/workers', { cache: 'no-store' });
      if (response.status === 401) {
        window.location.assign('/login');
        return;
      }
      if (!response.ok) throw new Error('Worker status unavailable');
      const data = await response.json() as { workers: Worker[] };
      setWorkers(data.workers);
    } catch {
      setError('Live PM2 status is temporarily unavailable.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  return (
    <section aria-label="Live worker status" style={{ marginTop: 22, background: '#111c2e', border: '1px solid #263449', borderRadius: 12, padding: 20 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 14 }}>
        <div>
          <h2 style={{ color: '#e2e8f0', fontSize: 14, margin: 0, letterSpacing: 1, textTransform: 'uppercase' }}>Runtime workers</h2>
          <p style={{ color: '#64748b', fontSize: 11, margin: '5px 0 0' }}>Read-only process state from PM2 · no process controls</p>
        </div>
        <button type="button" onClick={() => void refresh()} disabled={loading} style={{ background: '#1e293b', border: '1px solid #334155', color: '#e2e8f0', padding: '7px 11px', borderRadius: 8, cursor: 'pointer' }}>
          {loading ? 'Refreshing…' : 'Refresh workers'}
        </button>
      </div>
      {error && <p role="alert" style={{ color: '#fca5a5', fontSize: 13 }}>{error}</p>}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 10 }}>
        {workers.map((worker) => {
          const online = worker.status === 'online';
          return (
            <article key={worker.name} style={{ background: '#0b1423', border: '1px solid #263449', borderRadius: 9, padding: 13 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <strong style={{ color: '#e2e8f0', fontSize: 12 }}>{worker.label}</strong>
                <span style={{ color: online ? '#34d399' : '#fbbf24', fontSize: 11, textTransform: 'uppercase' }}>{worker.status.replace('_', ' ')}</span>
              </div>
              <div style={{ color: '#94a3b8', fontSize: 11, marginTop: 9 }}>PID {worker.pid ?? '—'} · Restarts {worker.restarts ?? '—'}</div>
              <div style={{ color: '#64748b', fontSize: 11, marginTop: 4 }}>Uptime {uptime(worker.uptimeMs)}</div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
