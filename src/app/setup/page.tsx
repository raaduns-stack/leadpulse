'use client';

import { FormEvent, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';

export default function SetupPage() {
  const router = useRouter();
  const [initialized, setInitialized] = useState<boolean | null>(null);
  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetch('/api/setup/status', { cache: 'no-store' })
      .then(async response => {
        if (!response.ok) throw new Error('Setup status unavailable');
        return response.json();
      })
      .then(data => setInitialized(Boolean(data.initialized)))
      .catch(() => setError('Setup service unavailable. Check database configuration.'));
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/setup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, fullName, password }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Unable to initialize LeadPulse');
      router.replace('/login');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Setup failed');
    } finally {
      setBusy(false);
    }
  }

  if (initialized === null) return <main style={{ maxWidth: 480, margin: '10vh auto', padding: 28 }}><h1>Initial setup</h1><p>{error || 'Checking setup status…'}</p></main>;
  if (initialized) return <main style={{ maxWidth: 480, margin: '10vh auto', padding: 28 }}><h1>Setup is locked</h1><p>An administrator already exists.</p><a href="/login">Sign in</a></main>;

  return (
    <main style={{ maxWidth: 480, margin: '10vh auto', padding: 28 }}>
      <h1>Initialize LeadPulse</h1>
      <p style={{ color: '#9ca3af' }}>Create the first administrator account. This setup endpoint locks permanently after the first account is created.</p>
      <form onSubmit={submit}>
        <label style={{ display: 'block', margin: '18px 0 6px' }}>Full name</label>
        <input value={fullName} onChange={event => setFullName(event.target.value)} maxLength={255} style={fieldStyle} />
        <label style={{ display: 'block', margin: '18px 0 6px' }}>Administrator email</label>
        <input type="email" required maxLength={255} value={email} onChange={event => setEmail(event.target.value)} style={fieldStyle} />
        <label style={{ display: 'block', margin: '18px 0 6px' }}>Password (minimum 12 characters)</label>
        <input type="password" required minLength={12} maxLength={1024} autoComplete="new-password" value={password} onChange={event => setPassword(event.target.value)} style={fieldStyle} />
        {error && <p role="alert" style={{ color: '#fca5a5' }}>{error}</p>}
        <button disabled={busy} style={buttonStyle}>{busy ? 'Creating…' : 'Create administrator'}</button>
      </form>
    </main>
  );
}

const fieldStyle = { boxSizing: 'border-box' as const, width: '100%', padding: 12, borderRadius: 6, border: '1px solid #374151', background: '#111827', color: '#f9fafb' };
const buttonStyle = { marginTop: 22, padding: '12px 18px', border: 0, borderRadius: 6, background: '#2563eb', color: 'white', cursor: 'pointer' };
