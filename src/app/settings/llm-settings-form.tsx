'use client';

import { FormEvent, useEffect, useState } from 'react';

type Settings = { enabled: boolean; baseUrl: string | null; modelId: string | null; hasApiKey: boolean };

export default function LlmSettingsForm() {
  const [settings, setSettings] = useState<Settings>({ enabled: false, baseUrl: '', modelId: '', hasApiKey: false });
  const [apiKey, setApiKey] = useState('');
  const [clearApiKey, setClearApiKey] = useState(false);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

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
        <label style={{ display: 'block', marginTop: 16 }}>API key {settings.hasApiKey && <span style={{ color: '#86efac' }}>· key configured</span>}<input style={fieldStyle} type="password" autoComplete="new-password" value={apiKey} onChange={event => { setApiKey(event.target.value); setClearApiKey(false); }} placeholder={settings.hasApiKey ? 'Leave blank to keep current key' : 'Enter API key'} /></label>
        {settings.hasApiKey && <label style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 12 }}><input type="checkbox" checked={clearApiKey} onChange={event => { setClearApiKey(event.target.checked); if (event.target.checked) setApiKey(''); }} /> Clear stored API key</label>}
        <button disabled={busy} style={{ marginTop: 22, padding: '10px 18px', border: 0, borderRadius: 6, background: '#2563eb', color: 'white', cursor: busy ? 'wait' : 'pointer' }}>{busy ? 'Saving…' : 'Save settings'}</button>
      </form>
      {message && <p role="status" style={{ color: message === 'Settings saved.' ? '#86efac' : '#fca5a5' }}>{message}</p>}
    </section>
  );
}
