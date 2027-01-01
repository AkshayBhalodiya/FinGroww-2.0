'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Card } from '../../components/ui/Primitives';
import { AlertSettings } from '../../components/AlertSettings';
import { LiveControls } from '../../components/LiveControls';
import { apiClient } from '../../lib/api';

type SettingsTab = 'CONNECTIONS' | 'TRADING' | 'TIPS' | 'ALERTS' | 'LIVE' | 'ACCOUNT';

export default function SettingsPage() {
  const [tab, setTab] = useState<SettingsTab>('CONNECTIONS');
  const [defaultProduct, setDefaultProduct] = useState<'NRML' | 'MIS'>('NRML');
  const [confirmBeforePlace, setConfirmBeforePlace] = useState(true);
  const [afterHours, setAfterHours] = useState(false);
  const [maxOrder, setMaxOrder] = useState('');
  const [chargesModel, setChargesModel] = useState<'FLAT' | 'ITEMISED'>('FLAT');
  const [optionSlippage, setOptionSlippage] = useState('');
  const [futureMargin, setFutureMargin] = useState('');
  const [closeOnShortfall, setCloseOnShortfall] = useState(false);
  const [squareOff, setSquareOff] = useState('');
  // Empty string means "use the built-in rate".
  const [brokerage, setBrokerage] = useState('');
  const [slippage, setSlippage] = useState('');
  const [dpCharge, setDpCharge] = useState('');
  const [startingCash, setStartingCash] = useState('');
  const [intradayBrokerage, setIntradayBrokerage] = useState('');
  const [volumeShare, setVolumeShare] = useState('');
  const [deliveryPct, setDeliveryPct] = useState('');
  const [intradayPct, setIntradayPct] = useState('');
  const [savedNote, setSavedNote] = useState<string | null>(null);

  const [prefsLoaded, setPrefsLoaded] = useState(false);
  const [prefsError, setPrefsError] = useState<string | null>(null);

  // An earlier version kept a Telegram API ID here that nothing read.
  useEffect(() => window.localStorage.removeItem('atp_tg_api_id'), []);

  useEffect(() => {
    apiClient
      .getPreferences()
      .then(({ data }) => {
        setDefaultProduct(data.defaultProduct);
        setConfirmBeforePlace(data.confirmBeforeOrder);
        setAfterHours(data.afterHoursOrders);
        setCloseOnShortfall(Boolean(data.closeOnShortfall));
        setMaxOrder(data.maxOrderValue?.toString() ?? '');
        setFutureMargin(data.futureMarginPct?.toString() ?? '');
        setSquareOff(data.intradaySquareOff ?? '');
        setBrokerage(data.brokeragePerOrder?.toString() ?? '');
        setSlippage(data.slippagePct?.toString() ?? '');
        setChargesModel(data.chargesModel ?? 'FLAT');
        setOptionSlippage(data.optionSlippagePct?.toString() ?? '');
        setDpCharge(data.dpCharge?.toString() ?? '');
        setVolumeShare(data.volumeSharePct?.toString() ?? '');
        setIntradayBrokerage(data.intradayBrokerage?.toString() ?? '');
        setStartingCash(data.startingCash?.toString() ?? '');
        setDeliveryPct(data.deliveryBrokeragePct?.toString() ?? '');
        setIntradayPct(data.intradayBrokeragePct?.toString() ?? '');
        setPrefsLoaded(true);
      })
      .catch(() => setPrefsError('Could not load your preferences. Sign in and reload the page.'));
  }, []);

  /** Puts the charges, limits and margin fields back to the built-in values. Nothing is saved until Save. */
  function resetToDefaults() {
    setAfterHours(false);
    setCloseOnShortfall(false);
    setChargesModel('FLAT');
    setSquareOff('');
    for (const set of [setBrokerage, setIntradayBrokerage, setDeliveryPct, setIntradayPct, setSlippage, setOptionSlippage, setVolumeShare, setDpCharge, setMaxOrder, setFutureMargin, setStartingCash]) set('');
    setSavedNote('Defaults filled in. Press Save Preferences to keep them.');
  }

  async function onSavePrefs() {
    setSavedNote(null);
    setPrefsError(null);
    try {
      await apiClient.updatePreferences({
        defaultProduct,
        confirmBeforeOrder: confirmBeforePlace,
        afterHoursOrders: afterHours,
        closeOnShortfall,
        maxOrderValue: maxOrder.trim() === '' ? null : Number(maxOrder),
        futureMarginPct: futureMargin.trim() === '' ? null : Number(futureMargin),
        intradaySquareOff: squareOff === '' ? null : squareOff,
        brokeragePerOrder: brokerage.trim() === '' ? null : Number(brokerage),
        slippagePct: slippage.trim() === '' ? null : Number(slippage),
        chargesModel,
        optionSlippagePct: optionSlippage.trim() === '' ? null : Number(optionSlippage),
        dpCharge: dpCharge.trim() === '' ? null : Number(dpCharge),
        volumeSharePct: volumeShare.trim() === '' ? null : Number(volumeShare),
        intradayBrokerage: intradayBrokerage.trim() === '' ? null : Number(intradayBrokerage),
        startingCash: startingCash.trim() === '' ? null : Number(startingCash),
        deliveryBrokeragePct: deliveryPct.trim() === '' ? null : Number(deliveryPct),
        intradayBrokeragePct: intradayPct.trim() === '' ? null : Number(intradayPct),
      });
      setSavedNote('Preferences saved to your account.');
    } catch {
      setPrefsError('Could not save your preferences. Please try again.');
    }
  }

  return (
    <div style={{ display: 'grid', gap: 20 }}>
      <div>
        <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginBottom: 4 }}>Home &rsaquo; Settings</div>
        <h1 style={{ margin: 0, fontSize: '1.75rem', fontWeight: 500 }}>Settings</h1>
        <div style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)', marginTop: 4 }}>
          Everything here is yours alone: connections, trading defaults, tips, alerts, live safety, and account
        </div>
      </div>

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {(['CONNECTIONS', 'TRADING', 'TIPS', 'ALERTS', 'LIVE', 'ACCOUNT'] as const).map((t) => (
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

      {prefsError && <div role="alert" style={{ fontSize: '0.8125rem', color: 'var(--bearish)' }}>{prefsError}</div>}

      {tab === 'CONNECTIONS' && (
        <div style={{ display: 'grid', gap: 16 }}>
          <Card title="Market prices" subtitle="Where the numbers in this app come from">
            <div style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)' }}>
              Public NSE and Yahoo Finance feeds, which can be delayed. The owner can also log in to Upstox on Brokers &amp; Tax for live NIFTY and BANKNIFTY option chains.
            </div>
          </Card>

          <Card title="Broker account" subtitle="Upstox, Angel One and others">
            <div style={{ display: 'grid', gap: 8, fontSize: '0.8125rem', color: 'var(--text-secondary)' }}>
              <div>Only Upstox market data has a login, and it reads prices only. No order is sent to any broker.</div>
              <Link href="/brokers" style={{ color: 'var(--text-primary)', textDecoration: 'underline' }}>Open Brokers &amp; Tax</Link>
            </div>
          </Card>
        </div>
      )}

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
            <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <span>
                Paper orders while the market is closed
                <span style={{ display: 'block', color: 'var(--text-muted)', fontSize: '0.75rem' }}>Your own market orders fill at the last price. Limit orders and automatic trades still wait for market hours.</span>
              </span>
              <input type="checkbox" checked={afterHours} onChange={(e) => setAfterHours(e.target.checked)} />
            </label>
            <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <span>
                Sell futures on a margin shortfall
                <span style={{ display: 'block', color: 'var(--text-muted)', fontSize: '0.75rem' }}>When your free cash and the blocked margin, less the open loss, no longer cover the margin at the current price.</span>
              </span>
              <input type="checkbox" checked={closeOnShortfall} onChange={(e) => setCloseOnShortfall(e.target.checked)} />
            </label>
            <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <span>
                Charges on paper orders
                <span style={{ display: 'block', color: 'var(--text-muted)', fontSize: '0.75rem' }}>Itemised adds STT, exchange and SEBI fees, stamp duty and GST to your brokerage.</span>
              </span>
              <select value={chargesModel} onChange={(e) => setChargesModel(e.target.value as 'FLAT' | 'ITEMISED')} style={{ height: 32, padding: '0 10px', borderRadius: 6, backgroundColor: 'var(--bg-elevated)', color: 'var(--text-primary)', border: '1px solid var(--border-subtle)' }}>
                <option value="FLAT">Simple estimate</option>
                <option value="ITEMISED">Itemised (NSE rates)</option>
              </select>
            </label>
            {([
              ['Brokerage per paper order (₹)', brokerage, setBrokerage, '20', 500, 1],
              ['Intraday (MIS) brokerage (₹)', intradayBrokerage, setIntradayBrokerage, 'same as above', 500, 1],
              ['Delivery brokerage (% of value, up to the ₹ above)', deliveryPct, setDeliveryPct, 'flat ₹', 5, 0.01],
              ['Intraday and futures brokerage (%, up to the ₹ above)', intradayPct, setIntradayPct, 'flat ₹', 0.5, 0.01],
              ['Slippage (% of price)', slippage, setSlippage, 'by instrument', 5, 0.01],
              ['Slippage for options (%)', optionSlippage, setOptionSlippage, 'same as above', 5, 0.01],
              ["Max share of today's volume per order (%)", volumeShare, setVolumeShare, 'no limit', 100, 0.01],
              ['Depository charge per share sale (₹)', dpCharge, setDpCharge, '0', 100, 0.01],
              ['Largest paper buy order (₹, at least 1,000)', maxOrder, setMaxOrder, 'no limit', 1000000000, 1],
              ['Margin for index futures (%, 10 to 100)', futureMargin, setFutureMargin, '15', 100, 1],
              ['Cash for a new paper portfolio (₹)', startingCash, setStartingCash, '100000', 1000000000, 1000],
            ] as const).map(([label, value, set, placeholder, max, step]) => (
              <label key={label} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <span>{label}</span>
                <input type="number" min={0} max={max} step={step} value={value} placeholder={placeholder} onChange={(e) => set(e.target.value)} style={{ width: 130, height: 32, padding: '0 10px', borderRadius: 6, backgroundColor: 'var(--bg-elevated)', color: 'var(--text-primary)', border: '1px solid var(--border-subtle)' }} />
              </label>
            ))}
            <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <span>
                Intraday (MIS) square-off time, IST
                <span style={{ display: 'block', color: 'var(--text-muted)', fontSize: '0.75rem' }}>09:30 to 15:20. Empty means 15:20.</span>
              </span>
              <input type="time" min="09:30" max="15:20" value={squareOff} onChange={(e) => setSquareOff(e.target.value)} style={{ width: 130, height: 32, padding: '0 10px', borderRadius: 6, backgroundColor: 'var(--bg-elevated)', color: 'var(--text-primary)', border: '1px solid var(--border-subtle)' }} />
            </label>
            <button type="button" onClick={onSavePrefs} disabled={!prefsLoaded} style={{ height: 34, padding: '0 14px', borderRadius: 8, border: 'none', backgroundColor: '#ededed', color: '#141415', fontWeight: 500, justifySelf: 'start' }}>
              Save Preferences
            </button>
            <button type="button" onClick={resetToDefaults} disabled={!prefsLoaded} style={{ height: 34, padding: '0 14px', borderRadius: 8, border: '1px solid var(--border-subtle)', backgroundColor: 'transparent', color: 'var(--text-primary)', justifySelf: 'start' }}>
              Reset to defaults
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
        <div style={{ display: 'grid', gap: 16 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(300px, 100%), 1fr))', gap: 16 }}>
            <AlertSettings />
          </div>
          <Link href="/alerts" style={{ color: 'var(--text-primary)', textDecoration: 'underline', fontSize: '0.875rem' }}>
            Open price alerts and recent alerts
          </Link>
        </div>
      )}

      {tab === 'LIVE' && (
        <div style={{ display: 'grid', gap: 16 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(320px, 100%), 1fr))', gap: 16, alignItems: 'start' }}>
            <LiveControls />
          </div>
          <div style={{ display: 'flex', gap: 16 }}>
            <Link href="/live" style={{ color: 'var(--text-primary)', fontSize: '0.875rem', textDecoration: 'underline' }}>Open Live &amp; Safety</Link>
            <Link href="/brokers" style={{ color: 'var(--text-primary)', fontSize: '0.875rem', textDecoration: 'underline' }}>Open Brokers &amp; Tax</Link>
          </div>
        </div>
      )}

      {tab === 'ACCOUNT' && <ProfileName />}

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

function ProfileName() {
  const [name, setName] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    apiClient.getMe().then((r) => setName(r.data.displayName ?? ''), () => setNote('Could not load your profile.'));
  }, []);

  return (
    <Card title="Your name" subtitle="Shown in the app">
      <form
        style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', fontSize: '0.8125rem' }}
        onSubmit={(e) => {
          e.preventDefault();
          setNote(null);
          apiClient.updateMe({ displayName: (name ?? '').trim() }).then(() => setNote('Saved.'), () => setNote('Could not save your name.'));
        }}
      >
        <input aria-label="Your name" required maxLength={60} disabled={name === null} value={name ?? ''} onChange={(e) => setName(e.target.value)} style={{ height: 34, padding: '0 10px', borderRadius: 6, backgroundColor: 'var(--bg-elevated)', color: 'var(--text-primary)', border: '1px solid var(--border-subtle)' }} />
        <button type="submit" disabled={name === null} style={{ height: 34, padding: '0 14px', borderRadius: 8, border: '1px solid var(--border-subtle)', backgroundColor: 'var(--bg-elevated)', color: 'var(--text-primary)' }}>Save name</button>
        {note && <span style={{ color: 'var(--text-secondary)' }}>{note}</span>}
      </form>
    </Card>
  );
}
