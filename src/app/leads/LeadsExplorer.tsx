'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';

type Lead = { id: number; email: string; domain: string; full_name: string | null; job_title: string | null; company_name: string | null; industry: string | null; employee_count: string | null; location: string | null; status: string; mx_valid: boolean | null; smtp_status: string | null; discovered_at: string };
type List = { id: number; name: string; type: string; subscriber_count?: number };
type BlacklistRule = { id: number; pattern: string; reason: string; active: boolean; created_at: string; created_by: string | null; matched_count: number };
type Workspace = 'leads' | 'blacklists' | 'suppression' | 'sync';

export default function LeadsExplorer({ role }: { role: string }) {
  const [workspace, setWorkspace] = useState<Workspace>('leads');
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
  useEffect(() => { if (role === 'admin' || role === 'operator') void loadLists(); }, [role, loadLists]);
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
      setMessage('Suppressed target; ' + data.leadsUpdated + ' lead records updated. ' + (data.listmonkUpdated ? 'Listmonk updated.' : 'Listmonk propagation failed and is recorded for follow-up.'));
      setTarget(''); await load();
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

  const tabs: { id: Workspace; label: string; description: string }[] = [
    { id: 'leads', label: 'Leads', description: 'Search, inspect, filter and export lead records' },
    ...(role === 'admin' ? [{ id: 'blacklists' as const, label: 'Blacklists', description: 'Manage junk prefixes, domains and wildcard rules' }] : []),
    ...(role === 'admin' || role === 'operator' ? [{ id: 'suppression' as const, label: 'Suppression', description: 'Manage opt-outs and excluded email addresses or domains' }, { id: 'sync' as const, label: 'Campaign Sync', description: 'Select eligible leads and send them to Listmonk' }] : [])
  ];

  const [activeView, setActiveView] = useState<'leads'|'blacklists'|'suppression'|'sync'>('leads');
  const navItems = [
    { id: 'leads' as const, label: 'Leads', description: 'Search, filter and inspect leads' },
    { id: 'blacklists' as const, label: 'Blacklists', description: 'Manage junk prefixes and domains' },
    { id: 'suppression' as const, label: 'Suppression', description: 'Manage opt-outs and exclusions' },
    { id: 'sync' as const, label: 'Campaign Sync', description: 'Manage Listmonk destinations' },
  ];
  return <main style={{ maxWidth: 1440, margin: '0 auto', padding: '28px clamp(16px, 3vw, 36px)', color: '#e5e7eb' }}>
    <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'end', gap: 16, flexWrap: 'wrap', marginBottom: 22 }}>
      <div><p style={{ color: '#60a5fa', fontWeight: 700, letterSpacing: 2, margin: '0 0 8px' }}>LEADPULSE / LEAD OPERATIONS</p>
        <h1 style={{ fontSize: 30, fontWeight: 750, margin: 0 }}>Leads Explorer</h1>
        <p style={{ color: '#9ca3af', margin: '8px 0 0' }}>Find, qualify and manage your lead database.</p></div>
      <div style={{ border: '1px solid #334155', background: '#111c2e', borderRadius: 10, padding: '12px 18px', minWidth: 160 }}>
        <div style={{ color: '#94a3b8', fontSize: 12 }}>LEADS IN CURRENT VIEW</div><strong style={{ fontSize: 24 }}>{total.toLocaleString()}</strong>
      </div>
    </header>
    <nav aria-label="Lead management sections" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 10, marginBottom: 22 }}>
      {navItems.map(item => <button key={item.id} type="button" onClick={() => setActiveView(item.id)} aria-current={activeView === item.id ? 'page' : undefined}
        style={{ textAlign: 'left', padding: '14px 16px', borderRadius: 10, border: activeView === item.id ? '1px solid #38bdf8' : '1px solid #334155',
          background: activeView === item.id ? '#12304a' : '#111c2e', color: '#e5e7eb', cursor: 'pointer' }}>
        <span style={{ display: 'block', fontWeight: 700, fontSize: 15 }}>{item.label}</span>
        <span style={{ display: 'block', color: '#94a3b8', fontSize: 12, marginTop: 5 }}>{item.description}</span>
      </button>)}
    </nav>
    {message && <div role="status" style={{ border: '1px solid #854d0e', background: '#422006', color: '#fde68a', padding: '11px 14px', borderRadius: 8, marginBottom: 16 }}>{message}</div>}
    {activeView === 'leads' && <section aria-label="Lead search and results">
      <div style={panel}>
        <h2 style={sectionTitle}>Find leads</h2>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <input aria-label="Search leads" placeholder="Search email, domain, name or company" value={query} onChange={e => { setOffset(0); setQuery(e.target.value); }} style={{ ...field, flex: '2 1 280px' }} />
          <select aria-label="Lead status" value={status} onChange={e => { setOffset(0); setStatus(e.target.value); }} style={field}>
            {['all','pending','processing','valid','enriched','invalid','junk','catch_all'].map(s => <option key={s} value={s}>{s === 'all' ? 'All statuses' : s.replace('_',' ')}</option>)}
          </select>
          <a href={`/api/leads?format=csv&q=${encodeURIComponent(query)}`} style={button}>Export CSV</a>
        </div>
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', margin: '18px 0 10px' }}>
        <strong>{busy ? 'Loading leads…' : `${total.toLocaleString()} matching leads`}</strong>
        <span style={{ color: '#94a3b8', fontSize: 12 }}>Select eligible leads to prepare a campaign sync.</span>
      </div>
      <div style={{ overflowX: 'auto', border: '1px solid #334155', borderRadius: 10, background: '#0f1929' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
          <thead><tr><th style={th}><input aria-label="Select all eligible on page" type="checkbox" checked={eligible.length > 0 && eligible.every(id => selected.includes(id))} onChange={e => setSelected(current => e.target.checked ? [...new Set([...current, ...eligible])] : current.filter(id => !eligible.includes(id)))} /></th>{['Email','Contact / Company','Domain','Status','MX','Discovered','Actions'].map(h => <th key={h} style={th}>{h}</th>)}</tr></thead>
          <tbody>{leads.map(l => <tr key={l.id}>
            <td style={td}><input aria-label={`Select ${l.email}`} type="checkbox" disabled={!['valid','enriched'].includes(l.status)} checked={selected.includes(l.id)} onChange={() => toggle(l.id)} /></td>
            <td style={td}><strong>{l.email}</strong></td>
            <td style={td}>{l.full_name || '—'}<br /><span style={{ color: '#94a3b8' }}>{l.company_name || '—'}</span></td>
            <td style={td}>{l.domain || '—'}</td><td style={td}>{l.status}</td><td style={td}>{l.mx_valid === null ? '—' : l.mx_valid ? 'Valid' : 'Invalid'}</td><td style={td}>{new Date(l.discovered_at).toLocaleDateString()}</td>
            <td style={td}><details><summary style={{ cursor: 'pointer', color: '#93c5fd' }}>Actions</summary>{role === 'admin' && <div style={{ display: 'grid', gap: 6, paddingTop: 8, minWidth: 150 }}>
              <button type="button" onClick={() => void quickBlacklist('prefix', l.email)} style={menuButton}>Blacklist prefix</button>
              <button type="button" onClick={() => void quickBlacklist('domain', l.domain)} style={menuButton}>Blacklist domain</button>
            </div>}</details></td>
          </tr>)}{!leads.length && <tr><td style={td} colSpan={8}>No matching leads.</td></tr>}</tbody>
        </table>
      </div>
      <div style={{ display: 'flex', gap: 12, alignItems: 'center', marginTop: 14 }}>
        <button disabled={offset === 0 || busy} onClick={() => setOffset(Math.max(0, offset - 50))} style={button}>Previous</button>
        <span style={{ color: '#9ca3af' }}>{total === 0 ? 0 : offset + 1}–{Math.min(total, offset + leads.length)} of {total}</span>
        <button disabled={offset + 50 >= total || busy} onClick={() => setOffset(offset + 50)} style={button}>Next</button>
      </div>
    </section>}
    {activeView === 'blacklists' && (role === 'admin' ? <section style={panel}>
      <h2 style={sectionTitle}>Junk blacklist management</h2>
      <p style={helpText}>Rules apply to existing and future leads. Disabling or deleting a rule does not restore leads already marked junk.</p>
      <div style={{ display: 'flex', gap: 8, margin: '16px 0' }}>
        <button type="button" onClick={() => setBlacklistKind('prefix')} style={{ ...button, background: blacklistKind === 'prefix' ? '#1d4ed8' : '#334155' }}>Email prefixes ({prefixRules.length})</button>
        <button type="button" onClick={() => setBlacklistKind('domain')} style={{ ...button, background: blacklistKind === 'domain' ? '#1d4ed8' : '#334155' }}>Domains ({domainRules.length})</button>
      </div>
      <form onSubmit={addBlacklist} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 10, marginBottom: 18 }}>
        <input required aria-label="Blacklist pattern" placeholder={blacklistKind === 'prefix' ? 'Prefix: investors*' : 'Domain: .gov or *.example.com'} value={blacklistPattern} onChange={e => setBlacklistPattern(e.target.value)} style={field} />
        <input required aria-label="Blacklist reason" placeholder="Reason for blacklisting" value={blacklistReason} onChange={e => setBlacklistReason(e.target.value)} style={field} />
        <button disabled={blacklistBusy} style={{ ...button, border: 0, cursor: 'pointer', opacity: blacklistBusy ? .5 : 1 }}>Add blacklist rule</button>
      </form>
      <div style={{ overflowX: 'auto' }}><table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
        <thead><tr>{['Pattern','Reason','Matched leads','Status','Actions'].map(h => <th key={h} style={th}>{h}</th>)}</tr></thead>
        <tbody>{(blacklistKind === 'prefix' ? prefixRules : domainRules).map(rule => <tr key={rule.id}>
          <td style={td}>{rule.pattern}</td><td style={td}>{rule.reason}</td><td style={td}>{Number(rule.matched_count).toLocaleString()}</td><td style={td}>{rule.active ? 'Active' : 'Disabled'}</td>
          <td style={td}><button type="button" onClick={() => void toggleBlacklist(blacklistKind, rule)} style={button}>{rule.active ? 'Disable' : 'Enable'}</button>{' '}<button type="button" onClick={() => void deleteBlacklist(blacklistKind, rule)} style={{ ...button, background: '#991b1b' }}>Delete</button></td>
        </tr>)}{!(blacklistKind === 'prefix' ? prefixRules : domainRules).length && <tr><td style={td} colSpan={5}>No blacklist rules.</td></tr>}</tbody>
      </table></div>
      <p style={helpText}>Domain shortcut: <code>.gov</code> matches .gov, .gov.uk and .gov.ca. Use * for any sequence and ? for one character.</p>
    </section> : <p>Administrator access is required to manage blacklists.</p>)}
    {activeView === 'suppression' && <section style={panel}>
      <h2 style={sectionTitle}>Suppression management</h2>
      <p style={helpText}>Suppress an email address or an entire domain. Suppression is separate from junk classification and takes precedence over campaign eligibility.</p>
      {(role === 'admin' || role === 'operator') ? <form onSubmit={suppress} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 10, maxWidth: 900 }}>
        <input required aria-label="Suppression email or domain" placeholder="Email address or domain" value={target} onChange={e => setTarget(e.target.value)} style={field} />
        <input aria-label="Suppression reason" placeholder="Reason" value={reason} onChange={e => setReason(e.target.value)} style={field} />
        <button style={{ ...button, background: '#991b1b', border: 0, cursor: 'pointer' }}>Apply suppression</button>
      </form> : <p>Operator or administrator access is required.</p>}
    </section>}
    {activeView === 'sync' && <section style={panel}>
      <h2 style={sectionTitle}>Campaign synchronisation</h2>
      <p style={helpText}>Send selected valid and enriched leads to a Listmonk destination. Junk and suppressed leads are not eligible.</p>
      <div style={{ border: '1px solid #334155', borderRadius: 9, padding: 16, maxWidth: 760 }}>
        <div style={{ color: '#94a3b8', fontSize: 12, marginBottom: 6 }}>SELECTED LEADS</div><strong style={{ fontSize: 24 }}>{selected.length}</strong>
        <p style={helpText}>Select leads in the Leads section first, then return here to choose a destination.</p>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <select aria-label="Listmonk destination list" value={listId} onChange={e => setListId(e.target.value)} style={field}><option value="">Select Listmonk list</option>{lists.map(list => <option key={list.id} value={list.id}>{list.name} ({list.subscriber_count ?? 0})</option>)}</select>
          <button disabled={!listId || !selected.length || syncing} onClick={() => void sync()} style={{ ...button, opacity: !listId || !selected.length || syncing ? .5 : 1, border: 0, cursor: 'pointer' }}>{syncing ? 'Syncing…' : 'Push selected to Listmonk'}</button>
          <button onClick={() => void loadLists()} style={{ ...button, background: '#334155' }}>Refresh lists</button>
        </div>
        {listError && <p role="status" style={{ color: '#fbbf24', fontSize: 12 }}>{listError}</p>}
      </div>
    </section>}
  </main>;
}

const field: React.CSSProperties = { background: '#0f172a', border: '1px solid #475569', color: '#e5e7eb', borderRadius: 7, padding: '10px 12px', minWidth: 190 };
const button: React.CSSProperties = { display: 'inline-block', background: '#047857', color: 'white', borderRadius: 7, padding: '10px 14px', textDecoration: 'none', fontWeight: 600, cursor: 'pointer' };
const secondaryButton: React.CSSProperties = { display: 'inline-block', background: '#1e293b', color: '#e2e8f0', border: '1px solid #475569', borderRadius: 7, padding: '10px 14px', textDecoration: 'none', fontWeight: 600, cursor: 'pointer' };
const smallAction: React.CSSProperties = { background: '#1e293b', color: '#e2e8f0', border: '1px solid #475569', borderRadius: 5, padding: '6px 8px', cursor: 'pointer', textAlign: 'left' };
const sectionTitle: React.CSSProperties = { fontSize: 21, fontWeight: 700, margin: '0 0 5px' };
const subtle: React.CSSProperties = { color: '#94a3b8', fontSize: 12, margin: 0 };
const label: React.CSSProperties = { color: '#cbd5e1', fontSize: 12, fontWeight: 600 };
const panel: React.CSSProperties = { background: '#111c2e', border: '1px solid #334155', borderRadius: 10, padding: 16 };
const th: React.CSSProperties = { textAlign: 'left', padding: 12, color: '#94a3b8', borderBottom: '1px solid #334155', whiteSpace: 'nowrap' };
const td: React.CSSProperties = { padding: 12, borderBottom: '1px solid #1e293b', verticalAlign: 'top' };
const panel: React.CSSProperties = { border: '1px solid #334155', background: '#111c2e', borderRadius: 12, padding: '20px clamp(14px, 2vw, 24px)' };
const sectionTitle: React.CSSProperties = { fontSize: 19, fontWeight: 700, margin: '0 0 8px' };
const helpText: React.CSSProperties = { color: '#94a3b8', fontSize: 13, lineHeight: 1.6, margin: '8px 0 16px' };
const menuButton: React.CSSProperties = { textAlign: 'left', background: '#1e293b', border: '1px solid #475569', color: '#e5e7eb', borderRadius: 6, padding: '7px 9px', cursor: 'pointer' };
