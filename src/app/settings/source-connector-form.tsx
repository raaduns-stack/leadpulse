'use client';

import { FormEvent, useEffect, useState } from 'react';

type Config = {
  engine: 'mysql' | 'postgres'; host: string; port: number; database: string;
  schema: string; table: string; username: string; hasPassword: boolean; ssl: boolean;
  fieldMapping: Record<string, string>;
};

const defaults: Config = {
  engine: 'mysql', host: '', port: 3306, database: 'trustedg_alpha-marketing-saas',
  schema: '', table: 'clients', username: '', hasPassword: false, ssl: true, fieldMapping: {},
};

export default function SourceConnectorForm() {
  const [config, setConfig] = useState<Config>(defaults);
  const [password, setPassword] = useState('');
  const [clearPassword, setClearPassword] = useState(false);
  const [mappingText, setMappingText] = useState('{}');
  const [columns, setColumns] = useState<string[]>([]);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    void fetch('/api/settings/source', { cache: 'no-store' }).then(async response => {
      if (!response.ok) throw new Error('Unable to load source connector settings');
      const data = await response.json() as Config;
      if (active) {
        setConfig(data);
        setMappingText(JSON.stringify(data.fieldMapping || {}, null, 2));
      }
    }).catch(error => { if (active) setMessage(error instanceof Error ? error.message : 'Unable to load settings'); });
    return () => { active = false; };
  }, []);

  function update<K extends keyof Config>(key: K, value: Config[K]) {
    setConfig(previous => ({ ...previous, [key]: value }));
  }

  async function save(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    let fieldMapping: Record<string, string>;
    try {
      const parsed: unknown = JSON.parse(mappingText);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error();
      fieldMapping = parsed as Record<string, string>;
    } catch {
      setMessage('Field mapping must be valid JSON object.');
      return false;
    }
    setBusy(true);
    setMessage('');
    try {
      const response = await fetch('/api/settings/source', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          engine: config.engine, host: config.host, port: Number(config.port),
          database: config.database, schema: config.schema || null, table: config.table,
          username: config.username, ssl: config.ssl, fieldMapping,
          ...(password ? { password } : {}),
          ...(clearPassword ? { clearPassword: true } : {}),
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Save failed');
      setConfig(data as Config);
      setMappingText(JSON.stringify(data.fieldMapping || {}, null, 2));
      setPassword('');
      setClearPassword(false);
      setMessage('Source connector settings saved.');
      return true;
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Save failed');
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function testConnection() {
    const saved = await save();
    if (!saved) return;
    setBusy(true);
    setMessage('Testing read-only connection…');
    try {
      const response = await fetch('/api/settings/source/test', { method: 'POST' });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Connection test failed');
      const discovered = data.columns as string[];
      setColumns(discovered);
      const tokens = ['id', 'company', 'website', 'email', 'firstname', 'lastname', 'title', 'industry', 'city', 'company_city', 'country', 'linkedin', 'employees'];
      const byLowerName = new Map(discovered.map(column => [column.toLowerCase(), column]));
      const suggested = { ...config.fieldMapping };
      for (const token of tokens) {
        const exactColumn = byLowerName.get(token);
        if (exactColumn) suggested[token] = exactColumn;
      }
      update('fieldMapping', suggested);
      setMappingText(JSON.stringify(suggested, null, 2));
      const validation = data.mappingValidation as { valid: boolean; idMapped: boolean; missing: Array<{field:string;column:string}> };
      setMessage(`Connected to ${data.engine}; ${discovered.length} columns found. Mapping ${validation.valid ? 'valid' : 'incomplete'}${validation.missing.length ? `; missing: ${validation.missing.map(item => `${item.field}→${item.column}`).join(', ')}` : ''}.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Connection test failed');
    } finally {
      setBusy(false);
    }
  }

  const inputStyle = { display: 'block', width: '100%', boxSizing: 'border-box' as const, padding: 10, marginTop: 5, borderRadius: 6, border: '1px solid #374151', background: '#111827', color: '#f9fafb' };
  return (
    <section style={{ border: '1px solid #263244', borderRadius: 10, padding: 22, background: '#111827', marginTop: 24 }}>
      <h2 style={{ marginTop: 0 }}>Read-only source database</h2>
      <p style={{ color: '#9ca3af' }}>Supports MySQL and PostgreSQL. Use a database account granted SELECT-only access on the source dataset. Connection tests run inside a read-only transaction.</p>
      <form onSubmit={save}>
        <label>Database engine
          <select style={inputStyle} value={config.engine} onChange={event => {
            const engine = event.target.value as Config['engine'];
            setConfig(previous => ({ ...previous, engine, port: engine === 'mysql' ? 3306 : 5432 }));
          }}>
            <option value="mysql">MySQL</option><option value="postgres">PostgreSQL</option>
          </select>
        </label>
        <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 12, marginTop: 14 }}>
          <label>Host<input style={inputStyle} value={config.host} onChange={event => update('host', event.target.value)} required /></label>
          <label>Port<input style={inputStyle} type="number" min="1" max="65535" value={config.port} onChange={event => update('port', Number(event.target.value))} required /></label>
        </div>
        <label style={{ display: 'block', marginTop: 14 }}>Database name<input style={inputStyle} value={config.database} onChange={event => update('database', event.target.value)} required /></label>
        {config.engine === 'postgres' && <label style={{ display: 'block', marginTop: 14 }}>Schema (optional)<input style={inputStyle} value={config.schema} onChange={event => update('schema', event.target.value)} placeholder="public" /></label>}
        <label style={{ display: 'block', marginTop: 14 }}>Table<input style={inputStyle} value={config.table} onChange={event => update('table', event.target.value)} required /></label>
        <label style={{ display: 'block', marginTop: 14 }}>Read-only username<input style={inputStyle} value={config.username} onChange={event => update('username', event.target.value)} required /></label>
        <label style={{ display: 'block', marginTop: 14 }}>Database password {config.hasPassword && <span style={{ color: '#86efac' }}>· credential configured</span>}
          <input style={inputStyle} type="password" autoComplete="new-password" value={password} onChange={event => { setPassword(event.target.value); setClearPassword(false); }} placeholder={config.hasPassword ? 'Leave blank to keep current password' : 'Enter password'} />
        </label>
        {config.hasPassword && <label style={{ display: 'flex', gap: 8, marginTop: 12 }}><input type="checkbox" checked={clearPassword} onChange={event => { setClearPassword(event.target.checked); if (event.target.checked) setPassword(''); }} /> Clear stored password</label>}
        <label style={{ display: 'flex', gap: 8, marginTop: 14 }}><input type="checkbox" checked={config.ssl} onChange={event => update('ssl', event.target.checked)} /> Require verified TLS</label>
        <label style={{ display: 'block', marginTop: 18 }}>LeadPulse field mapping (JSON)<textarea style={{ ...inputStyle, minHeight: 150, fontFamily: 'monospace' }} value={mappingText} onChange={event => setMappingText(event.target.value)} /></label>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 20 }}>
          <button disabled={busy} style={{ padding: '10px 16px' }}>{busy ? 'Saving…' : 'Save connector'}</button>
          <button type="button" disabled={busy} onClick={() => void testConnection()} style={{ padding: '10px 16px' }}>{busy ? 'Working…' : 'Save & test read-only connection'}</button>
        </div>
      </form>
      {message && <p role="status" style={{ color: message.includes('saved') || message.includes('Connected') && message.includes('valid') ? '#86efac' : '#fca5a5' }}>{message}</p>}
      {columns.length > 0 && <div style={{ marginTop: 12 }}><strong>Discovered columns</strong><p style={{ color: '#9ca3af', overflowWrap: 'anywhere' }}>{columns.join(', ')}</p></div>}
    </section>
  );
}
