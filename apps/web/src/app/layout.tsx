import React from 'react';
import './globals.css';
import { AppShell } from '../components/AppShell';

export const metadata = {
  title: 'AI Trading Intelligence Platform',
  description: 'Explainable AI trading workspace for stocks and options',
  applicationName: 'AI Trading Desk',
  appleWebApp: { capable: true, title: 'AI Trading', statusBarStyle: 'black' as const },
};

export const viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover' as const,
  themeColor: '#141415',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
