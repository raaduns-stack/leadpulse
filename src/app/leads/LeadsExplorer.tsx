'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';

type Lead = { id: number; email: string; domain: string; full_name: string | null; job_title: string | null; company_name: string | null; industry: string | null; employee_count: string | null; location: string | null; status: string; mx_valid: boolean | null; smtp_status: string | null; discovered_at: string };
type List = { id: number; name: string; type: string; subscriber_count?: number };

export default function LeadsExplorer({ role }: { role: string }) {
  const [leads, setLeads] = useState<Lead[]>([]);
  const [selected, setSelected] = useState<number[]>([]);
  const [total, setTotal] = useState(0);
  const [status, setStatus] = useState('all');
  const [query, setQuery] = useState('');
  const [offset, setOffset] = useState(0);
  const [busy, setBusy] = useState(false);
  const [target, setTarget] = useState('');
  const [reason, setReason] = useState('manual');
  const [message, setMessage] = useState('');
  const [lists, setLists] = useState<List[]>([]);
  const [listId, setListId] = useState('');
  const [listError, setListError] = useState('');
  const [syncing, setSyncing] = useState(false);
  const eligible = useMemo(() => leads.filter(l => ['valid','enriched'].includes(l.status)).map(l => l.id), [leads]);
  const load = useCallback(async () => {
    setBusy(true);
    try {
      const params = new URLSearchParams({ status, q: query, limit: '50', offset: String(offset) });
      const response = await fetch(`/api/leads?${params}`, { cache: 'no-store' });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Lead query failed');
      setLeads(data.leads); setTotal(data.total);
      setSelected(current => current.filter(id => data.leads.some((lead: Lead) => lead.id === id)));
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Lead query failed'); }
    finally { setBusy(false); }
  }, [status, query, offset]);
  const loadLists = useCallback(async () => {
    try {
      const response = await fetch('/api/leads/lists', { cache: 'no-store' });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Listmonk unavailable');
      setLists(data.lists);
      if (data.lists.length && !listId) setListId(String(data.lists[0].id));
      setListError(data.lists.length ? '' : 'No active Listmonk lists exist. Create the destination list in Campaigns, then refresh this page.');
    } catch (error) { setListError(error instanceof Error ? error.message : 'Listmonk unavailable'); }
  }, [listId]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { void loadLists(); }, [loadLists]);
  function toggle(id: number) { setSelected(current => current.includes(id) ? current.filter(x => x !== id) : [...current, id]); }
  async function suppress(event: React.FormEvent) {
    event.preventDefault(); setMessage('');
    const value = target.trim();
    const isEmail = value.includes('@');
    try {
      const response = await fetch('/api/leads', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ [isEmail ? 'email' : 'domain']: value, reason }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Suppression failed');
      setMessage('Suppressed target; ' + data.leadsUpdated + ' lead records updated. ' + (data.listmonkUpdated ? 'Listmonk updated.' : 'Listmonk propagation failed and is recorded for follow-up.')); setTarget(''); await load();
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Suppression failed'); }
  }
  async function sync() {
    if (!listId || !selected.length) return;
    setSyncing(true); setMessage('');
    try {
      const response = await fetch('/api/leads/sync', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ listId: Number(listId), leadIds: selected }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Listmonk sync failed');
      setMessage(`Listmonk sync: ${data.synced} synced, ${data.alreadySynced} already synced, ${data.suppressed} suppressed, ${data.skipped} skipped, ${data.failed} failed.`);
      setSelected([]);
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Listmonk sync failed'); }
    finally { setSyncing(false); }
  }
  return <main style={{ maxWidth: 1180, margin: '36px auto', padding: 24, color: '#e5e7eb' }}>
    <p style={{ color: '#60a5fa', fontWeight: 700, letterSpacing: 2 }}>LEADPULSE / GATE 5</p>
    <h1 style={{ fontSize: 30, fontWeight: 700 }}>Leads Explorer</h1>
    <p style={{ color: '#9ca3af', margin: '8px 0 24px' }}>Search, filter, export and suppress leads. Suppressed email addresses and domains are excluded from every result and export.</p>
    <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 16 }}>
      <input aria-label="Search leads" placeholder="Email, domain, name or company" value={query} onChange={e => { setOffset(0); setQuery(e.target.value); }} style={field} />
      <select aria-label="Lead status" value={status} onChange={e => { setOffset(0); setStatus(e.target.value); }} style={field}>
        {['all','pending','processing','valid','enriched','invalid','junk','catch_all'].map(s => <option key={s} value={s}>{s}</option>)}
      </select>
      <a href={`/api/leads?format=csv&q=${encodeURIComponent(query)}`} style={button}>Export valid CSV</a>
    </div>
    {role === 'admin' || role === 'operator' ? <form onSubmit={suppress} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 18 }}>
      <input required aria-label="Suppression email or domain" placeholder="Email or domain to suppress" value={target} onChange={e => setTarget(e.target.value)} style={field} />
      <input aria-label="Suppression reason" value={reason} onChange={e => setReason(e.target.value)} style={field} />
      <button style={{ ...button, background: '#991b1b', border: 0, cursor: 'pointer' }}>Apply suppression</button>
    </form> : null}
    {(role === 'admin' || role === 'operator') && <section style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', marginBottom: 18 }}>
      <select aria-label="Listmonk destination list" value={listId} onChange={e => setListId(e.target.value)} style={field}>
        <option value="">Select Listmonk list</option>{lists.map(list => <option key={list.id} value={list.id}>{list.name} ({list.subscriber_count ?? 0})</option>)}
      </select>
      <button disabled={!listId || !selected.length || syncing} onClick={() => void sync()} style={{ ...button, opacity: !listId || !selected.length || syncing ? .5 : 1, border: 0, cursor: 'pointer' }}>{syncing ? 'Syncing…' : `Push selected (${selected.length}) to Listmonk`}</button>
      <button onClick={() => void loadLists()} style={button}>Refresh lists</button>
      {listError && <span role="status" style={{ color: '#fbbf24', fontSize: 12 }}>{listError}</span>}
    </section>}
    {message && <p role="status" style={{ color: '#fbbf24', marginBottom: 12 }}>{message}</p>}
    <div style={{ color: '#9ca3af', marginBottom: 10 }}>{busy ? 'Loading…' : `${total.toLocaleString()} unsuppressed leads`}</div>
    <div style={{ overflowX: 'auto', border: '1px solid #334155', borderRadius: 8 }}><table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
      <thead><tr><th style={th}><input aria-label="Select all eligible on page" type="checkbox" checked={eligible.length > 0 && eligible.every(id => selected.includes(id))} onChange={e => setSelected(current => e.target.checked ? [...new Set([...current, ...eligible])] : current.filter(id => !eligible.includes(id)))} /></th>{['Email','Contact / Company','Domain','Status','MX','Discovered'].map(h => <th key={h} style={th}>{h}</th>)}</tr></thead>
      <tbody>{leads.map(l => <tr key={l.id}>
        <td style={td}><input aria-label={`Select ${l.email}`} type="checkbox" disabled={!['valid','enriched'].includes(l.status)} checked={selected.includes(l.id)} onChange={() => toggle(l.id)} /></td>
        <td style={td}>{l.email}</td><td style={td}>{l.full_name || '—'}<br /><span style={{ color: '#9ca3af' }}>{l.company_name || '—'}</span></td><td style={td}>{l.domain}</td><td style={td}>{l.status}</td><td style={td}>{l.mx_valid === null ? '—' : l.mx_valid ? 'Valid' : 'Invalid'}</td><td style={td}>{new Date(l.discovered_at).toLocaleDateString()}</td>
      </tr>)}{!leads.length && <tr><td style={td} colSpan={7}>No matching unsuppressed leads.</td></tr>}</tbody>
    </table></div>
    <div style={{ display: 'flex', gap: 12, alignItems: 'center', marginTop: 14 }}><button disabled={offset === 0 || busy} onClick={() => setOffset(Math.max(0, offset - 50))} style={button}>Previous</button><span style={{ color: '#9ca3af' }}>{total === 0 ? 0 : offset + 1}–{Math.min(total, offset + leads.length)} of {total}</span><button disabled={offset + 50 >= total || busy} onClick={() => setOffset(offset + 50)} style={button}>Next</button></div>
  </main>;
}

const field: React.CSSProperties = { background: '#0f172a', border: '1px solid #475569', color: '#e5e7eb', borderRadius: 6, padding: '9px 11px', minWidth: 190 };
const button: React.CSSProperties = { display: 'inline-block', background: '#047857', color: 'white', borderRadius: 6, padding: '9px 13px', textDecoration: 'none' };
const th: React.CSSProperties = { textAlign: 'left', padding: 12, color: '#94a3b8', borderBottom: '1px solid #334155' };
const td: React.CSSProperties = { padding: 12, borderBottom: '1px solid #1e293b', verticalAlign: 'top' };
