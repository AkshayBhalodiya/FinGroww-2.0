'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Card } from '../../components/ui/Primitives';

type SettingsTab = 'TRADING' | 'TIPS' | 'ALERTS' | 'LIVE' | 'ACCOUNT';

export default function SettingsPage() {
  const [tab, setTab] = useState<SettingsTab>('TRADING');
  const [defaultProduct, setDefaultProduct] = useState<'NRML' | 'MIS'>('NRML');
  const [confirmBeforePlace, setConfirmBeforePlace] = useState(true);
  const [soundChime, setSoundChime] = useState(true);
  const [savedNote, setSavedNote] = useState<string | null>(null);

  function onSavePrefs() {
    window.localStorage.setItem('atp_pref_product', defaultProduct);
    window.localStorage.setItem('atp_pref_confirm', confirmBeforePlace ? '1' : '0');
    window.localStorage.setItem('atp_pref_sound', soundChime ? '1' : '0');
    setSavedNote('Preferences saved locally.');
  }

  return (
    <div style={{ display: 'grid', gap: 20 }}>
      <div>
        <h1 style={{ margin: 0, fontSize: '1.75rem', fontWeight: 500 }}>Settings</h1>
        <div style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)', marginTop: 4 }}>
          Platform trading, tips, alerts, live safety, and account preferences
        </div>
      </div>

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {(['TRADING', 'TIPS', 'ALERTS', 'LIVE', 'ACCOUNT'] as const).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            style={{
              height: 32,
              padding: '0 12px',
              borderRadius: 8,
              border: `1px solid ${tab === t ? 'var(--border-strong)' : 'var(--border-subtle)'}`,
              backgroundColor: tab === t ? 'var(--bg-elevated)' : 'transparent',
              color: tab === t ? 'var(--text-primary)' : 'var(--text-secondary)',
              fontSize: '0.8125rem',
            }}
          >
            {t}
          </button>
        ))}
      </div>

      {savedNote && <div style={{ fontSize: '0.8125rem', color: 'var(--bullish)' }}>{savedNote}</div>}

      {tab === 'TRADING' && (
        <Card title="Trading Preferences" subtitle="Order ticket & execution defaults">
          <div style={{ display: 'grid', gap: 12, maxWidth: 420, fontSize: '0.8125rem' }}>
            <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span>Default Product</span>
              <select value={defaultProduct} onChange={(e) => setDefaultProduct(e.target.value as 'NRML' | 'MIS')} style={{ height: 32, padding: '0 10px', borderRadius: 6, backgroundColor: 'var(--bg-elevated)', color: 'var(--text-primary)', border: '1px solid var(--border-subtle)' }}>
                <option value="NRML">Carry Forward (NRML)</option>
                <option value="MIS">Intraday (MIS)</option>
              </select>
            </label>
            <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span>Confirm before placing paper order</span>
              <input type="checkbox" checked={confirmBeforePlace} onChange={(e) => setConfirmBeforePlace(e.target.checked)} />
            </label>
            <button type="button" onClick={onSavePrefs} style={{ height: 34, padding: '0 14px', borderRadius: 8, border: 'none', backgroundColor: '#ededed', color: '#141415', fontWeight: 500, justifySelf: 'start' }}>
              Save Preferences
            </button>
          </div>
        </Card>
      )}

      {tab === 'TIPS' && (
        <Card title="Trading Tips Automation" subtitle="Manage Telegram/pasted tip parsing and trailing rules">
          <Link href="/tips" style={{ color: 'var(--text-primary)', fontSize: '0.875rem', textDecoration: 'underline' }}>
            Open Trading Tips &amp; Follow Settings
          </Link>
        </Card>
      )}

      {tab === 'ALERTS' && (
        <Card title="Alert Channels & Sound" subtitle="Telegram, Email, Web Push & Chime">
          <div style={{ display: 'grid', gap: 12, maxWidth: 420, fontSize: '0.8125rem' }}>
            <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span>Notification Sound Chime</span>
              <input type="checkbox" checked={soundChime} onChange={(e) => setSoundChime(e.target.checked)} />
            </label>
            <Link href="/alerts" style={{ color: 'var(--text-primary)', textDecoration: 'underline' }}>
              Open Price Alerts &amp; Channels
            </Link>
          </div>
        </Card>
      )}

      {tab === 'LIVE' && (
        <Card title="Live Safety & Kill Switch" subtitle="Daily limits, kill switch, and broker connections">
          <div style={{ display: 'flex', gap: 16 }}>
            <Link href="/live" style={{ color: 'var(--text-primary)', fontSize: '0.875rem', textDecoration: 'underline' }}>Open Live &amp; Safety</Link>
            <Link href="/brokers" style={{ color: 'var(--text-primary)', fontSize: '0.875rem', textDecoration: 'underline' }}>Open Brokers &amp; Tax</Link>
          </div>
        </Card>
      )}

      {tab === 'ACCOUNT' && (
        <Card title="Account & 2FA" subtitle="Security, 2FA TOTP, and multi-portfolio management">
          <div style={{ display: 'flex', gap: 16 }}>
            <Link href="/account" style={{ color: 'var(--text-primary)', fontSize: '0.875rem', textDecoration: 'underline' }}>Open Account &amp; 2FA</Link>
            <Link href="/portfolios" style={{ color: 'var(--text-primary)', fontSize: '0.875rem', textDecoration: 'underline' }}>Open Portfolios Manager</Link>
          </div>
        </Card>
      )}
    </div>
  );
}
