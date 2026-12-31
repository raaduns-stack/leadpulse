'use client';

import { useCallback, useEffect, useState } from 'react';

type Summary = {
  claimsReady: number;
  activeLeases: number;
  validLeads: number;
  pendingSeeds: number;
  activeCampaigns: number;
  suppressedTargets: number;
};

function Metric({ label, value, detail }: { label: string; value: number | null; detail: string }) {
  return (
    <article style={{ background: '#111c2e', border: '1px solid #263449', borderRadius: 12, padding: 18 }}>
      <div style={{ color: '#94a3b8', fontSize: 12 }}>{label}</div>
      <div style={{ color: '#f8fafc', fontSize: 30, fontWeight: 700, margin: '8px 0 4px', fontVariantNumeric: 'tabular-nums' }}>
        {value === null ? '—' : value.toLocaleString()}
      </div>
      <div style={{ color: '#64748b', fontSize: 11 }}>{detail}</div>
    </article>
  );
}

export default function DashboardMetrics() {
  const [summary, setSummary] = useState<Summary | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await fetch('/api/dashboard/summary', { cache: 'no-store' });
      if (response.status === 401) {
        window.location.assign('/login');
        return;
      }
      if (!response.ok) throw new Error('Dashboard data unavailable');
      setSummary(await response.json() as Summary);
    } catch {
      setError('Unable to load live database metrics. Retry the request.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  return (
    <>
      <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 18 }}>
        <button onClick={() => void refresh()} disabled={loading} style={{ background: '#1e293b', border: '1px solid #334155', color: '#e2e8f0', padding: '9px 13px', borderRadius: 8, cursor: 'pointer' }}>
          {loading ? 'Refreshing…' : 'Refresh metrics'}
        </button>
      </div>
      {error && <p role="alert" style={{ color: '#fca5a5', background: '#3b1720', padding: 12, borderRadius: 8 }}>{error}</p>}
      <section aria-label="Live pipeline metrics" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))', gap: 13 }}>
        <Metric label="Claims ready" value={summary?.claimsReady ?? null} detail="Unclaimed source records" />
        <Metric label="Active leases" value={summary?.activeLeases ?? null} detail="Currently leased records" />
        <Metric label="Valid leads" value={summary?.validLeads ?? null} detail="Valid or enriched emails" />
        <Metric label="Pending seeds" value={summary?.pendingSeeds ?? null} detail="Waiting in discovery queue" />
        <Metric label="Active campaigns" value={summary?.activeCampaigns ?? null} detail="Enabled keyword campaigns" />
        <Metric label="Suppressed targets" value={summary?.suppressedTargets ?? null} detail="Email and domain suppressions" />
      </section>
    </>
  );
}
