'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

const links = [
  { href: '/main', label: 'Overview', group: 'Workspace' },
  { href: '/discovery', label: 'Discovery', group: 'Workspace' },
  { href: '/leads', label: 'Leads', group: 'Workspace' },
  { href: '/settings', label: 'Settings', group: 'Administration' },
  { href: '/senders', label: 'Senders', group: 'Administration' },
] as const;

export default function WorkspaceNav() {
  const pathname = usePathname();
  if (pathname === '/login' || pathname === '/setup') return null;

  return (
    <header style={{ position: 'sticky', top: 0, zIndex: 40, borderBottom: '1px solid #263449', background: 'rgba(11,18,32,.96)', backdropFilter: 'blur(12px)' }}>
      <div style={{ maxWidth: 1440, margin: '0 auto', padding: '11px 22px', display: 'flex', alignItems: 'center', gap: 22, flexWrap: 'wrap' }}>
        <Link href="/main" style={{ color: '#f8fafc', fontWeight: 800, fontSize: 16, letterSpacing: '-.3px', textDecoration: 'none', whiteSpace: 'nowrap' }}>
          LeadPulse <span style={{ color: '#34d399', fontSize: 10, letterSpacing: 1.2, marginLeft: 5 }}>OPERATIONS</span>
        </Link>
        <nav aria-label="Primary workspace navigation" style={{ display: 'flex', alignItems: 'center', gap: 5, flex: '1 1 500px', overflowX: 'auto' }}>
          {links.map(link => {
            const active = pathname === link.href || pathname.startsWith(link.href + '/');
            return (
              <Link key={link.href} href={link.href} aria-current={active ? 'page' : undefined}
                style={{ color: active ? '#a7f3d0' : '#cbd5e1', background: active ? '#123b35' : 'transparent', border: active ? '1px solid #28665b' : '1px solid transparent', borderRadius: 7, padding: '8px 11px', fontSize: 12, fontWeight: active ? 700 : 500, textDecoration: 'none', whiteSpace: 'nowrap' }}>
                {link.label}
              </Link>
            );
          })}
          <a href="https://campaign.leadspulse.uk/" style={{ color: '#bfdbfe', border: '1px solid #334155', borderRadius: 7, padding: '8px 11px', fontSize: 12, fontWeight: 600, textDecoration: 'none', whiteSpace: 'nowrap' }}>
            Campaign Centre ↗
          </a>
        </nav>
      </div>
    </header>
  );
}
