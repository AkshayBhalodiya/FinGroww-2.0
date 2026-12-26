import React from 'react';
import './globals.css';
import { AppShell } from '../components/AppShell';

export const metadata = {
  title: 'AI Trading Intelligence Platform',
  description: 'Explainable AI trading workspace for stocks and options',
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
