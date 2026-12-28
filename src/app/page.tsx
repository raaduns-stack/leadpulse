import Link from 'next/link';

export default function HomePage() {
  return (
    <main style={{ maxWidth: 560, margin: '12vh auto', padding: 32 }}>
      <p style={{ color: '#60a5fa', fontWeight: 700, letterSpacing: 2 }}>LEADPULSE</p>
      <h1>Lead discovery. Campaign operations.</h1>
      <p style={{ color: '#9ca3af', lineHeight: 1.6 }}>Sign in to access the LeadPulse workspace.</p>
      <Link href="/login" style={{ display: 'inline-block', marginTop: 20, padding: '12px 18px', borderRadius: 8, background: '#2563eb', color: 'white', textDecoration: 'none' }}>Sign in</Link>
    </main>
  );
}
