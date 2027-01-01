'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';

type Lead = { id: number; email: string; domain: string; full_name: string | null; job_title: string | null; company_name: string | null; industry: string | null; employee_count: string | null; location: string | null; status: string; mx_valid: boolean | null; smtp_status: string | null; discovered_at: string };
type List = { id: number; name: string; type: string; subscriber_count?: number };
type BlacklistRule = { id: number; pattern: string; reason: string; active: boolean; created_at: string; created_by: string | null; matched_count: number };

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
  const [prefixRules, setPrefixRules] = useState<BlacklistRule[]>([]);
  const [domainRules, setDomainRules] = useState<BlacklistRule[]>([]);
  const [blacklistKind, setBlacklistKind] = useState<'prefix'|'domain'>('prefix');
  const [blacklistPattern, setBlacklistPattern] = useState('');
  const [blacklistReason, setBlacklistReason] = useState('');
  const [blacklistBusy, setBlacklistBusy] = useState(false);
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
  const loadBlacklists = useCallback(async () => {
    try {
      const response = await fetch('/api/blacklists', { cache: 'no-store' });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Blacklist load failed');
      setPrefixRules(data.prefixes); setDomainRules(data.domains);
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Blacklist load failed'); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { void loadLists(); }, [loadLists]);
  useEffect(() => { if (role === 'admin') void loadBlacklists(); }, [role, loadBlacklists]);
  async function addBlacklist(event: React.FormEvent) {
    event.preventDefault(); setBlacklistBusy(true); setMessage('');
    try {
      const response = await fetch('/api/blacklists', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind: blacklistKind, pattern: blacklistPattern, reason: blacklistReason }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Blacklist creation failed');
      setMessage(`Rule added. ${data.leadsMarkedJunk} existing leads marked junk.`);
      setBlacklistPattern(''); setBlacklistReason(''); await loadBlacklists(); await load();
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Blacklist creation failed'); }
    finally { setBlacklistBusy(false); }
  }
  async function quickBlacklist(kind: 'prefix'|'domain', value: string) {
    const pattern = kind === 'domain' ? value : value.split('@')[0];
    const prompt = kind === 'domain' ? `Blacklist domain pattern "${pattern}" and mark all matching existing/future leads as junk?` : `Blacklist email prefix "${pattern}" across all domains and mark matching existing/future leads as junk?`;
    if (!window.confirm(prompt)) return;
    setBlacklistBusy(true); setMessage('');
    try {
      const response = await fetch('/api/blacklists', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind, pattern, reason: 'Admin marked from Leads Explorer' }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Blacklist action failed');
      setMessage(`Blacklist added: ${data.leadsMarkedJunk} existing leads marked junk.`);
      await loadBlacklists(); await load();
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Blacklist action failed'); }
    finally { setBlacklistBusy(false); }
  }
  async function toggleBlacklist(kind: 'prefix'|'domain', rule: BlacklistRule) {
    try {
      const response = await fetch('/api/blacklists', { method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind, id: rule.id, active: !rule.active }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Blacklist update failed');
      await loadBlacklists();
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Blacklist update failed'); }
  }
  async function deleteBlacklist(kind: 'prefix'|'domain', rule: BlacklistRule) {
    if (!window.confirm(`Delete blacklist rule "${rule.pattern}"? Previously marked junk leads will remain junk.`)) return;
    try {
      const response = await fetch('/api/blacklists', { method: 'DELETE', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind, id: rule.id }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Blacklist delete failed');
      await loadBlacklists();
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Blacklist delete failed'); }
  }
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
    {role === 'admin' && <section style={{ border: '1px solid #334155', borderRadius: 8, padding: 16, marginBottom: 18 }}>
      <h2 style={{ fontSize: 18, fontWeight: 700, marginBottom: 6 }}>Junk blacklist management</h2>
      <p style={{ color: '#9ca3af', fontSize: 12, marginBottom: 12 }}>Rules apply to existing and future leads. Disabling or deleting a rule does not restore leads already marked junk.</p>
      <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
        <button type="button" onClick={() => setBlacklistKind('prefix')} style={{ ...button, background: blacklistKind === 'prefix' ? '#1d4ed8' : '#334155' }}>Email prefixes ({prefixRules.length})</button>
        <button type="button" onClick={() => setBlacklistKind('domain')} style={{ ...button, background: blacklistKind === 'domain' ? '#1d4ed8' : '#334155' }}>Domains ({domainRules.length})</button>
      </div>
      <form onSubmit={addBlacklist} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 14 }}>
        <input required aria-label="Blacklist pattern" placeholder={blacklistKind === 'prefix' ? 'Prefix pattern, e.g. noreply or no*' : 'Domain pattern, e.g. .gov or *.example.com'} value={blacklistPattern} onChange={e => setBlacklistPattern(e.target.value)} style={field} />
        <input required aria-label="Blacklist reason" placeholder="Reason" value={blacklistReason} onChange={e => setBlacklistReason(e.target.value)} style={field} />
        <button disabled={blacklistBusy} style={{ ...button, border: 0, cursor: 'pointer', opacity: blacklistBusy ? .5 : 1 }}>Add blacklist rule</button>
      </form>
      <div style={{ overflowX: 'auto' }}><table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
        <thead><tr>{['Pattern','Reason','Matched leads','Status','Actions'].map(h => <th key={h} style={th}>{h}</th>)}</tr></thead>
        <tbody>{(blacklistKind === 'prefix' ? prefixRules : domainRules).map(rule => <tr key={rule.id}>
          <td style={td}>{rule.pattern}</td><td style={td}>{rule.reason}</td><td style={td}>{Number(rule.matched_count).toLocaleString()}</td>
          <td style={td}>{rule.active ? 'Active' : 'Disabled'}</td>
          <td style={td}><button type="button" onClick={() => void toggleBlacklist(blacklistKind, rule)} style={button}>{rule.active ? 'Disable' : 'Enable'}</button>{' '}<button type="button" onClick={() => void deleteBlacklist(blacklistKind, rule)} style={{ ...button, background: '#991b1b' }}>Delete</button></td>
        </tr>)}{!(blacklistKind === 'prefix' ? prefixRules : domainRules).length && <tr><td style={td} colSpan={5}>No blacklist rules.</td></tr>}</tbody>
      </table></div>
      <p style={{ color: '#9ca3af', fontSize: 12, marginTop: 10 }}>Domain shortcut: <code>.gov</code> matches domains ending in .gov and .gov followed by any country suffix, including .gov.uk and .gov.ca. Use * and ? for other wildcard patterns.</p>
    </section>}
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
        <td style={td}>{l.email}{role === 'admin' && <div style={{ display: 'flex', gap: 5, marginTop: 6 }}>
          <button type="button" title="Blacklist this email prefix across all domains" aria-label={`Blacklist prefix ${l.email.split('@')[0]}`} onClick={() => void quickBlacklist('prefix', l.email)} style={{ ...button, padding: '4px 7px', background: '#92400e' }}>⛔ Prefix</button>
          <button type="button" title="Blacklist this domain" aria-label={`Blacklist domain ${l.domain}`} onClick={() => void quickBlacklist('domain', l.domain)} style={{ ...button, padding: '4px 7px', background: '#991b1b' }}>🌐 Domain</button>
        </div>}</td><td style={td}>{l.full_name || '—'}<br /><span style={{ color: '#9ca3af' }}>{l.company_name || '—'}</span></td><td style={td}>{l.domain}</td><td style={td}>{l.status}</td><td style={td}>{l.mx_valid === null ? '—' : l.mx_valid ? 'Valid' : 'Invalid'}</td><td style={td}>{new Date(l.discovered_at).toLocaleDateString()}</td>
      </tr>)}{!leads.length && <tr><td style={td} colSpan={7}>No matching unsuppressed leads.</td></tr>}</tbody>
    </table></div>
    <div style={{ display: 'flex', gap: 12, alignItems: 'center', marginTop: 14 }}><button disabled={offset === 0 || busy} onClick={() => setOffset(Math.max(0, offset - 50))} style={button}>Previous</button><span style={{ color: '#9ca3af' }}>{total === 0 ? 0 : offset + 1}–{Math.min(total, offset + leads.length)} of {total}</span><button disabled={offset + 50 >= total || busy} onClick={() => setOffset(offset + 50)} style={button}>Next</button></div>
  </main>;
}

const field: React.CSSProperties = { background: '#0f172a', border: '1px solid #475569', color: '#e5e7eb', borderRadius: 6, padding: '9px 11px', minWidth: 190 };
const button: React.CSSProperties = { display: 'inline-block', background: '#047857', color: 'white', borderRadius: 6, padding: '9px 13px', textDecoration: 'none' };
const th: React.CSSProperties = { textAlign: 'left', padding: 12, color: '#94a3b8', borderBottom: '1px solid #334155' };
const td: React.CSSProperties = { padding: 12, borderBottom: '1px solid #1e293b', verticalAlign: 'top' };
