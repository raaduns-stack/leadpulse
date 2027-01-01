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

  return <main style={{ maxWidth: 1440, margin: '0 auto', padding: '28px 24px 48px', color: '#e5e7eb' }}>
    <header style={{ marginBottom: 22 }}>
      <p style={{ color: '#60a5fa', fontWeight: 700, letterSpacing: 2, fontSize: 11, margin: '0 0 8px' }}>LEADPULSE / LEAD MANAGEMENT</p>
      <h1 style={{ fontSize: 30, fontWeight: 750, margin: 0 }}>Leads Explorer</h1>
      <p style={{ color: '#94a3b8', margin: '8px 0 0', maxWidth: 760 }}>Manage discovered leads, quality rules, suppression and campaign destinations from separate workspaces.</p>
    </header>

    <nav aria-label="Lead management workspaces" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 10, marginBottom: 22 }}>
      {tabs.map(tab => <button key={tab.id} type="button" aria-current={workspace === tab.id ? 'page' : undefined} onClick={() => { setWorkspace(tab.id); setMessage(''); }}
        style={{ textAlign: 'left', background: workspace === tab.id ? '#123b35' : '#111c2e', color: '#e5e7eb', border: workspace === tab.id ? '1px solid #10b981' : '1px solid #334155', borderRadius: 10, padding: '14px 16px', cursor: 'pointer' }}>
        <span style={{ display: 'block', fontWeight: 700, fontSize: 14 }}>{tab.label}</span>
        <span style={{ display: 'block', color: '#94a3b8', fontSize: 11, marginTop: 5, lineHeight: 1.45 }}>{tab.description}</span>
      </button>)}
    </nav>

    {message && <div role="status" style={{ background: '#172b29', border: '1px solid #28665b', color: '#a7f3d0', padding: '11px 14px', borderRadius: 8, marginBottom: 16 }}>{message}</div>}

    {workspace === 'leads' && <section aria-labelledby="leads-heading">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'end', gap: 12, flexWrap: 'wrap', marginBottom: 14 }}>
        <div><h2 id="leads-heading" style={sectionTitle}>Lead records</h2><p style={subtle}>{busy ? 'Loading leads…' : `${total.toLocaleString()} matching unsuppressed leads`}</p></div>
        <a href={`/api/leads?format=csv&q=${encodeURIComponent(query)}`} style={button}>Export CSV</a>
      </div>
      <div style={panel}>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <input aria-label="Search leads" placeholder="Search email, domain, name or company" value={query} onChange={e => { setOffset(0); setQuery(e.target.value); }} style={{ ...field, flex: '1 1 300px' }} />
          <select aria-label="Lead status" value={status} onChange={e => { setOffset(0); setStatus(e.target.value); }} style={field}>
            {['all','pending','processing','valid','enriched','invalid','junk','catch_all'].map(s => <option key={s} value={s}>{s === 'all' ? 'All statuses' : s.replace('_', ' ')}</option>)}
          </select>
          <button type="button" onClick={() => { setQuery(''); setStatus('all'); setOffset(0); }} style={secondaryButton}>Clear filters</button>
        </div>
        <p style={{ ...subtle, margin: '10px 0 0' }}>Showing {leads.length ? offset + 1 : 0}–{Math.min(total, offset + leads.length)} of {total.toLocaleString()} records. Select valid or enriched leads for campaign synchronisation.</p>
      </div>
      <div style={{ overflowX: 'auto', border: '1px solid #334155', borderRadius: 10, marginTop: 14 }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
          <thead><tr><th style={th}><input aria-label="Select all eligible leads on this page" type="checkbox" checked={eligible.length > 0 && eligible.every(id => selected.includes(id))} onChange={e => setSelected(current => e.target.checked ? [...new Set([...current, ...eligible])] : current.filter(id => !eligible.includes(id)))} /></th>{['Email','Contact / Company','Domain','Status','MX','Discovered','Actions'].map(h => <th key={h} style={th}>{h}</th>)}</tr></thead>
          <tbody>{leads.map(l => <tr key={l.id}>
            <td style={td}><input aria-label={`Select ${l.email}`} type="checkbox" disabled={!['valid','enriched'].includes(l.status)} checked={selected.includes(l.id)} onChange={() => toggle(l.id)} /></td>
            <td style={td}><strong>{l.email}</strong></td>
            <td style={td}>{l.full_name || '—'}<br /><span style={{ color: '#94a3b8' }}>{l.company_name || '—'}</span></td>
            <td style={td}>{l.domain}</td><td style={td}>{l.status}</td><td style={td}>{l.mx_valid === null ? '—' : l.mx_valid ? 'Valid' : 'Invalid'}</td><td style={td}>{new Date(l.discovered_at).toLocaleDateString()}</td>
            <td style={td}><details><summary style={{ cursor: 'pointer', color: '#93c5fd', fontWeight: 600 }}>Actions</summary><div style={{ display: 'grid', gap: 6, minWidth: 150, paddingTop: 8 }}>
              {role === 'admin' && <><button type="button" onClick={() => void quickBlacklist('prefix', l.email)} style={smallAction}>Blacklist prefix</button><button type="button" onClick={() => void quickBlacklist('domain', l.domain)} style={smallAction}>Blacklist domain</button></>}
              {(role === 'admin' || role === 'operator') && <button type="button" onClick={() => { setTarget(l.email); setWorkspace('suppression'); }} style={smallAction}>Suppress email</button>}
            </div></details></td>
          </tr>)}{!leads.length && <tr><td style={td} colSpan={8}>{busy ? 'Loading…' : 'No matching unsuppressed leads.'}</td></tr>}</tbody>
        </table>
      </div>
      <div style={{ display: 'flex', gap: 12, alignItems: 'center', justifyContent: 'flex-end', marginTop: 14 }}>
        <button disabled={offset === 0 || busy} onClick={() => setOffset(Math.max(0, offset - 50))} style={secondaryButton}>Previous</button>
        <span style={subtle}>{total === 0 ? 0 : offset + 1}–{Math.min(total, offset + leads.length)} of {total}</span>
        <button disabled={offset + 50 >= total || busy} onClick={() => setOffset(offset + 50)} style={secondaryButton}>Next</button>
      </div>
    </section>}

    {workspace === 'blacklists' && role === 'admin' && <section aria-labelledby="blacklists-heading">
      <h2 id="blacklists-heading" style={sectionTitle}>Junk blacklist management</h2>
      <p style={subtle}>Rules apply to existing and future leads. Disabling or deleting a rule does not restore leads already marked junk.</p>
      <div style={panel}>
        <div style={{ display: 'flex', gap: 8, marginBottom: 14 }}>
          <button type="button" onClick={() => setBlacklistKind('prefix')} style={blacklistKind === 'prefix' ? button : secondaryButton}>Email prefixes ({prefixRules.length})</button>
          <button type="button" onClick={() => setBlacklistKind('domain')} style={blacklistKind === 'domain' ? button : secondaryButton}>Domains ({domainRules.length})</button>
        </div>
        <form onSubmit={addBlacklist} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 9, marginBottom: 16 }}>
          <input required aria-label="Blacklist pattern" placeholder={blacklistKind === 'prefix' ? 'Prefix, e.g. noreply or investors*' : 'Domain, e.g. .gov or *.example.com'} value={blacklistPattern} onChange={e => setBlacklistPattern(e.target.value)} style={field} />
          <input required aria-label="Blacklist reason" placeholder="Reason for blacklist rule" value={blacklistReason} onChange={e => setBlacklistReason(e.target.value)} style={field} />
          <button disabled={blacklistBusy} style={{ ...button, border: 0, cursor: 'pointer', opacity: blacklistBusy ? .5 : 1 }}>Add blacklist rule</button>
        </form>
        <p style={{ ...subtle, marginBottom: 14 }}>Use * for any sequence and ? for one character. Prefix patterns match the part before @ across all domains. The .gov shortcut includes .gov, .gov.uk and .gov.ca.</p>
        <div style={{ overflowX: 'auto' }}><table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
          <thead><tr>{['Pattern','Reason','Matched leads','Status','Created','Actions'].map(h => <th key={h} style={th}>{h}</th>)}</tr></thead>
          <tbody>{(blacklistKind === 'prefix' ? prefixRules : domainRules).map(rule => <tr key={rule.id}>
            <td style={td}><code>{rule.pattern}</code></td><td style={td}>{rule.reason}</td><td style={td}>{Number(rule.matched_count).toLocaleString()}</td><td style={td}>{rule.active ? 'Active' : 'Disabled'}</td><td style={td}>{new Date(rule.created_at).toLocaleDateString()}</td>
            <td style={td}><button type="button" onClick={() => void toggleBlacklist(blacklistKind, rule)} style={smallAction}>{rule.active ? 'Disable' : 'Enable'}</button>{' '}<button type="button" onClick={() => void deleteBlacklist(blacklistKind, rule)} style={{ ...smallAction, color: '#fca5a5' }}>Delete</button></td>
          </tr>)}{!(blacklistKind === 'prefix' ? prefixRules : domainRules).length && <tr><td style={td} colSpan={6}>No blacklist rules.</td></tr>}</tbody>
        </table></div>
      </div>
    </section>}

    {workspace === 'suppression' && (role === 'admin' || role === 'operator') && <section aria-labelledby="suppression-heading">
      <h2 id="suppression-heading" style={sectionTitle}>Suppression management</h2>
      <p style={subtle}>Suppress an email address or an entire domain. Suppression is separate from junk classification and takes precedence over campaign synchronisation.</p>
      <form onSubmit={suppress} style={{ ...panel, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 10, alignItems: 'end' }}>
        <label style={label}>Email or domain<input required aria-label="Suppression email or domain" placeholder="person@example.com or example.com" value={target} onChange={e => setTarget(e.target.value)} style={{ ...field, display: 'block', width: '100%', boxSizing: 'border-box', marginTop: 6 }} /></label>
        <label style={label}>Reason<input aria-label="Suppression reason" value={reason} onChange={e => setReason(e.target.value)} style={{ ...field, display: 'block', width: '100%', boxSizing: 'border-box', marginTop: 6 }} /></label>
        <button style={{ ...button, background: '#991b1b', border: 0, cursor: 'pointer' }}>Apply suppression</button>
      </form>
    </section>}

    {workspace === 'sync' && (role === 'admin' || role === 'operator') && <section aria-labelledby="sync-heading">
      <h2 id="sync-heading" style={sectionTitle}>Campaign synchronisation</h2>
      <p style={subtle}>Send selected valid and enriched LeadPulse records to a Listmonk destination. Automatic local and remote workers continue independently.</p>
      <div style={panel}>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
          <label style={label}>Listmonk destination<select aria-label="Listmonk destination list" value={listId} onChange={e => setListId(e.target.value)} style={{ ...field, display: 'block', marginTop: 6 }}>
            <option value="">Select Listmonk list</option>{lists.map(list => <option key={list.id} value={list.id}>{list.name} ({list.subscriber_count ?? 0})</option>)}
          </select></label>
          <button disabled={!listId || !selected.length || syncing} onClick={() => void sync()} style={{ ...button, border: 0, cursor: 'pointer', opacity: !listId || !selected.length || syncing ? .5 : 1 }}>{syncing ? 'Syncing…' : `Push selected (${selected.length}) to Listmonk`}</button>
          <button type="button" onClick={() => void loadLists()} style={secondaryButton}>Refresh lists</button>
        </div>
        {listError && <p role="status" style={{ color: '#fbbf24', fontSize: 12, marginTop: 12 }}>{listError}</p>}
        <p style={{ ...subtle, marginTop: 14 }}>Select eligible leads in the Leads workspace first. Your selection is retained when you switch workspaces.</p>
        <button type="button" onClick={() => setWorkspace('leads')} style={secondaryButton}>Return to Leads</button>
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
