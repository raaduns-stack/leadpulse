'use client';

import { FormEvent, useState } from 'react';
import { useRouter } from 'next/navigation';

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      if (!response.ok) throw new Error(response.status === 401 ? 'Invalid email or password' : 'Authentication service unavailable');
      const requested = new URLSearchParams(window.location.search).get('next') || '/main';
      const destination = requested.startsWith('/oidc/authorize?') ? requested : '/main';
      router.replace(destination);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to sign in');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main style={{ maxWidth: 420, margin: '10vh auto', padding: 28 }}>
      <a href="/" style={{ color: '#60a5fa', textDecoration: 'none' }}>← LeadPulse</a>
      <h1>Sign in</h1>
      <form onSubmit={submit}>
        <label style={{ display: 'block', margin: '18px 0 6px' }}>Email</label>
        <input type="email" autoComplete="username" required maxLength={255} value={email} onChange={event => setEmail(event.target.value)} style={fieldStyle} />
        <label style={{ display: 'block', margin: '18px 0 6px' }}>Password</label>
        <input type="password" autoComplete="current-password" required value={password} onChange={event => setPassword(event.target.value)} style={fieldStyle} />
        {error && <p role="alert" style={{ color: '#fca5a5' }}>{error}</p>}
        <button disabled={busy} style={buttonStyle}>{busy ? 'Signing in…' : 'Sign in'}</button>
      </form>
    </main>
  );
}

const fieldStyle = { boxSizing: 'border-box' as const, width: '100%', padding: 12, borderRadius: 6, border: '1px solid #374151', background: '#111827', color: '#f9fafb' };
const buttonStyle = { marginTop: 22, padding: '12px 18px', border: 0, borderRadius: 6, background: '#2563eb', color: 'white', cursor: 'pointer' };
