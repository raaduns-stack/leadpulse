'use client';

import { useCallback, useEffect, useState } from 'react';

type Telemetry = {
  settings: Record<string, unknown> | null;
  claims: Array<{status:string;count:string;retries:string}>;
  seeds: Array<{discovery_source:string;count:string;latest_seed:string|null}>;
  campaigns: {total:string;active:string;urls_discovered:string;latest_run:string|null};
  workers: Array<{worker_id:string;status:string;last_heartbeat_at:string|null;last_batch_at:string|null;last_batch_claimed:number;total_processed:string;total_suppressed:string;total_failed:string;last_error:string|null}>;
};

export default function DiscoveryOperations() {
  const [data,setData] = useState<Telemetry|null>(null);
  const [message,setMessage] = useState('');
  const [busy,setBusy] = useState(false);
  const refresh = useCallback(async () => {
    const response = await fetch('/api/discovery/telemetry',{cache:'no-store'});
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Telemetry unavailable');
    setData(result as Telemetry);
  },[]);
  useEffect(() => { void refresh().catch(error => setMessage(error.message)); },[refresh]);

  async function sample() {
    setBusy(true); setMessage('Sampling 5 unclaimed source records in dry-run mode…');
    try {
      const response = await fetch('/api/discovery/sample',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({limit:5})});
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Sampling failed');
      setMessage(`Dry-run complete: ${result.sampled} records previewed; ${result.serperCalls} Serper calls; ${result.sourceWrites} source writes.`);
      await refresh();
    } catch(error) { setMessage(error instanceof Error ? error.message : 'Sampling failed'); }
    finally { setBusy(false); }
  }

  const card = {border:'1px solid #263244',borderRadius:8,padding:14,background:'#111827'};
  const metric = (label:string,value:unknown) => <div style={card}><div style={{color:'#9ca3af',fontSize:12}}>{label}</div><strong style={{fontSize:24}}>{String(value ?? '—')}</strong></div>;
  if (!data) return <section style={{marginTop:28}}><h2>Discovery operations</h2><p>{message || 'Loading telemetry…'}</p></section>;
  const claims = Object.fromEntries(data.claims.map(item=>[item.status,item.count]));
  const cfg = data.settings || {};
  return <section style={{marginTop:28,borderTop:'1px solid #263244',paddingTop:22}}>
    <h2>Discovery operations</h2>
    <p style={{color:'#9ca3af'}}>Runtime telemetry · refreshed on demand. Dry-run is non-dispatching.</p>
    <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(140px,1fr))',gap:10}}>
      {metric('Unclaimed',claims.unclaimed || 0)}
      {metric('Leased',claims.leased || 0)}
      {metric('Consumed',claims.consumed || 0)}
      {metric('Suppressed',claims.suppressed || 0)}
      {metric('Keyword campaigns',data.campaigns?.total || 0)}
      {metric('Discovered URLs',data.campaigns?.urls_discovered || 0)}
    </div>
    <p>Discovery: <strong>{cfg.discovery_enabled ? 'enabled' : 'disabled'}</strong> · Mode: <strong>{cfg.discovery_dry_run ? 'DRY RUN' : 'LIVE'}</strong> · Serper: <strong>{cfg.serper_paused ? 'paused' : cfg.serper_enabled ? 'enabled' : 'disabled'}</strong></p>
    <h3>Workers</h3>
    {data.workers.length ? data.workers.map(worker=><p key={worker.worker_id} style={{fontSize:13}}>
      <strong>{worker.worker_id}</strong> · {worker.status} · heartbeat {worker.last_heartbeat_at ? new Date(worker.last_heartbeat_at).toLocaleString() : '—'} · last batch {worker.last_batch_claimed} · processed {worker.total_processed} · failed {worker.total_failed}
    </p>) : <p style={{color:'#9ca3af'}}>No worker has registered yet.</p>}
    <div style={{display:'flex',gap:10,flexWrap:'wrap'}}>
      <button disabled={busy || cfg.discovery_dry_run !== true} onClick={()=>void sample()} style={{padding:'9px 14px'}}>Sample 5 records (dry run)</button>
      <button disabled={busy} onClick={()=>void refresh().catch(error=>setMessage(error.message))} style={{padding:'9px 14px'}}>Refresh telemetry</button>
    </div>
    {message && <p role="status" style={{color:'#93c5fd'}}>{message}</p>}
    <h3>Seed queue</h3>
    {data.seeds.map(seed=><p key={seed.discovery_source} style={{fontSize:13}}>{seed.discovery_source}: {seed.count} · latest {seed.latest_seed ? new Date(seed.latest_seed).toLocaleString() : '—'}</p>)}
  </section>;
}
