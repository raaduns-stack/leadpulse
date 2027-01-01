import type { ReactNode } from 'react';
import WorkspaceNav from '../components/WorkspaceNav';

export const metadata = {
  title: 'LeadPulse',
  description: 'Lead discovery and campaign operations',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body style={{ margin: 0, minHeight: '100vh', background: '#0b1220', color: '#e5e7eb', fontFamily: 'Arial, sans-serif' }}>
        <WorkspaceNav />
        {children}
      </body>
    </html>
  );
}
