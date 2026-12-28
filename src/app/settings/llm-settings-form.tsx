'use client';

import { FormEvent, useEffect, useState } from 'react';

type Settings = { enabled: boolean; baseUrl: string | null; modelId: string | null; hasApiKey: boolean };

export default function LlmSettingsForm() {
  const [settings, setSettings] = useState<Settings>({ enabled: false, baseUrl: '', modelId: '', hasApiKey: false });
  const [apiKey, setApiKey] = useState('');
  const [clearApiKey, setClearApiKey] = useState(false);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [models, setModels] = useState<string[]>([]);

  useEffect(() => {
    let active = true;
    void fetch('/api/settings/llm', { cache: 'no-store' }).then(async response => {
      if (!response.ok) throw new Error('Unable to load settings');
      const data = await response.json() as Settings;
      if (active) setSettings(data);
    }).catch(error => { if (active) setMessage(error instanceof Error ? error.message : 'Unable to load settings'); });
    return () => { active = false; };
  }, []);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage('');
    try {
      const response = await fetch('/api/settings/llm', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          enabled: settings.enabled,
          baseUrl: settings.baseUrl || null,
          modelId: settings.modelId || null,
          ...(apiKey ? { apiKey } : {}),
          ...(clearApiKey ? { clearApiKey: true } : {}),
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Save failed');
      setSettings(data as Settings);
      setApiKey('');
      setClearApiKey(false);
      setMessage('Settings saved.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Save failed');
    } finally {
      setBusy(false);
    }
  }


  async function discoverModels() {
    setBusy(true);
    setMessage('');
    try {
      const response = await fetch('/api/settings/llm/models', { cache: 'no-store' });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Model discovery failed');
      setModels(data.models as string[]);
      if (!settings.modelId && data.models.length) setSettings(previous => ({ ...previous, modelId: data.models[0] }));
      setMessage('Discovered ' + data.models.length + ' model(s).');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Model discovery failed');
    } finally { setBusy(false); }
  }

  async function testConnection() {
    setBusy(true);
    setMessage('');
    try {
      const response = await fetch('/api/settings/llm/test', { method: 'POST' });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Connection test failed');
      setMessage(data.message || 'LLM connection successful.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Connection test failed');
    } finally { setBusy(false); }
  }

  const fieldStyle = { display: 'block', width: '100%', boxSizing: 'border-box' as const, padding: 11, marginTop: 6, borderRadius: 6, border: '1px solid #374151', background: '#111827', color: '#f9fafb' };
  return (
    <section style={{ border: '1px solid #263244', borderRadius: 10, padding: 22, background: '#111827' }}>
      <h2 style={{ marginTop: 0 }}>OpenAI-compatible LLM endpoint</h2>
      <p style={{ color: '#9ca3af' }}>Configure an API-compatible endpoint. No vendor, endpoint, or model is preselected.</p>
      <form onSubmit={save}>
        <label style={{ display: 'flex', gap: 10, alignItems: 'center', margin: '18px 0' }}>
          <input type="checkbox" checked={settings.enabled} onChange={event => setSettings({ ...settings, enabled: event.target.checked })} />
          Enable LLM integration
        </label>
        <label>API base URL<input style={fieldStyle} type="url" placeholder="https://provider.example/v1" value={settings.baseUrl || ''} onChange={event => setSettings({ ...settings, baseUrl: event.target.value })} /></label>
        <label style={{ display: 'block', marginTop: 16 }}>Model ID<input style={fieldStyle} value={settings.modelId || ''} onChange={event => setSettings({ ...settings, modelId: event.target.value })} placeholder="Enter model identifier" /></label>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 12 }}>
          <button type="button" disabled={busy} onClick={() => void discoverModels()} style={{ padding: '9px 14px' }}>Discover models</button>
          {models.length > 0 && <select aria-label="Discovered models" value={settings.modelId || ''} onChange={event => setSettings(previous => ({ ...previous, modelId: event.target.value }))} style={fieldStyle}>{models.map(model => <option key={model} value={model}>{model}</option>)}</select>}
        </div>
        <label style={{ display: 'block', marginTop: 16 }}>API key {settings.hasApiKey && <span style={{ color: '#86efac' }}>· key configured</span>}<input style={fieldStyle} type="password" autoComplete="new-password" value={apiKey} onChange={event => { setApiKey(event.target.value); setClearApiKey(false); }} placeholder={settings.hasApiKey ? 'Leave blank to keep current key' : 'Enter API key'} /></label>
        {settings.hasApiKey && <label style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 12 }}><input type="checkbox" checked={clearApiKey} onChange={event => { setClearApiKey(event.target.checked); if (event.target.checked) setApiKey(''); }} /> Clear stored API key</label>}
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 22 }}>
          <button disabled={busy} style={{ padding: '10px 18px', border: 0, borderRadius: 6, background: '#2563eb', color: 'white', cursor: busy ? 'wait' : 'pointer' }}>{busy ? 'Working…' : 'Save settings'}</button>
          <button type="button" disabled={busy || !settings.modelId} onClick={() => void testConnection()} style={{ padding: '10px 18px' }}>Test endpoint and model</button>
        </div>
      </form>
      {message && <p role="status" style={{ color: message === 'Settings saved.' ? '#86efac' : '#fca5a5' }}>{message}</p>}
    </section>
  );
}
