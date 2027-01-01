'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useLiveMarket } from '../../components/AppShell';
import { Card, ErrorState, LoadingState } from '../../components/ui/Primitives';
import { apiClient } from '../../lib/api';
import { Book, loadBook } from '../../lib/book';
import { dayPnl } from '../../lib/day-pnl';

const ACTIVE_KEY = 'atp_active_paper_account';
const PRESETS: Array<[string, number]> = [['₹1L', 100_000], ['₹5L', 500_000], ['₹10L', 1_000_000], ['₹25L', 2_500_000]];

const fmt2 = (n: number) => n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const money = (n: number) => `${n < 0 ? '-' : ''}₹${fmt2(Math.abs(n))}`;
const signed = (n: number) => `${n > 0 ? '+' : ''}${money(n)}`;
const tone = (n: number) => (n > 0 ? 'var(--bullish)' : n < 0 ? 'var(--bearish)' : 'var(--text-primary)');

const button = { height: 32, padding: '0 12px', borderRadius: 8, border: '1px solid var(--border-subtle)', backgroundColor: 'var(--bg-elevated)', color: 'var(--text-primary)', fontSize: '0.8125rem', display: 'inline-flex', alignItems: 'center', textDecoration: 'none' } as const;
const field = { height: 36, padding: '0 10px', borderRadius: 8, border: '1px solid var(--border-subtle)', backgroundColor: 'var(--bg-elevated)', color: 'var(--text-primary)', fontSize: '0.8125rem', width: '100%' } as const;
const badge = { padding: '2px 8px', borderRadius: 6, border: '1px solid var(--border-strong)', fontSize: '0.75rem' } as const;
const row = { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' } as const;

function Line({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '8px 0', borderBottom: '1px solid var(--border-subtle)' }}>
      <span style={{ color: 'var(--text-secondary)' }}>{label}</span>
      <span style={{ fontWeight: 500, color, textAlign: 'right' }}>{value}</span>
    </div>
  );
}

export default function PortfoliosPage() {
  const { overview } = useLiveMarket();
  const [books, setBooks] = useState<Book[]>([]);
  const [savedId, setSavedId] = useState('');
  const [name, setName] = useState('');
  const [cash, setCash] = useState(1_000_000);
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // The amount saved in Settings, when there is one, is what the form starts with.
  useEffect(() => {
    apiClient
      .getPreferences()
      .then((r) => {
        const saved = r.data.startingCash;
        if (saved) setCash((current) => (current === 1_000_000 ? Math.min(saved, 100_000_000) : current));
      })
      .catch(() => {});
  }, []);

  const load = useCallback(async () => {
    try {
      const accounts = (await apiClient.listPaperAccounts()).data;
      setBooks(await Promise.all(accounts.map(loadBook)));
      setSavedId(window.localStorage.getItem(ACTIVE_KEY) ?? '');
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), 30_000);
    // The header switcher changes the active portfolio too.
    const sync = () => setSavedId(window.localStorage.getItem(ACTIVE_KEY) ?? '');
    window.addEventListener('atp:accounts-changed', sync);
    return () => {
      clearInterval(timer);
      window.removeEventListener('atp:accounts-changed', sync);
    };
  }, [load]);

  function activate(id: string) {
    window.localStorage.setItem(ACTIVE_KEY, id);
    setSavedId(id);
    window.dispatchEvent(new Event('atp:accounts-changed'));
  }

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await action();
      await load();
      window.dispatchEvent(new Event('atp:accounts-changed'));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const previousClose = (symbol: string) => {
    const quote = overview?.stocks?.find((s) => s.symbol.toUpperCase() === symbol);
    return quote ? quote.lastPrice / (1 + quote.changePercent / 100) : undefined;
  };
  // The list arrives newest first, so the last one is the first ever made.
  const mainId = books[books.length - 1]?.account.id;
  // Same rule as the header: the saved choice if it still exists, else the newest.
  const activeId = books.some((b) => b.account.id === savedId) ? savedId : books[0]?.account.id;

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 20 }}>
      <div>
        <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginBottom: 4 }}>Home &rsaquo; Portfolios</div>
        <h1 style={{ margin: 0, fontSize: '1.75rem', fontWeight: 500 }}>Portfolios</h1>
        <div style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)', marginTop: 4 }}>
          Each portfolio has its own virtual cash, holdings and orders, so you can try different strategies side by side. No real money.
        </div>
      </div>

      {error && <ErrorState message={error} />}

      {loading ? (
        <LoadingState label="Loading portfolios" />
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(300px, 100%), 1fr))', gap: 16, alignItems: 'start' }} className="tabular-nums">
          {books.map(({ account, rows, orders }) => {
            const invested = rows.reduce((total, r) => total + r.invested, 0);
            const holdings = invested + rows.reduce((total, r) => total + r.pnl, 0);
            const value = account.cashBalance + holdings;
            // Against the cash put in, so every charge is counted.
            const total = value - account.initialBalance;
            const percent = account.initialBalance > 0 ? (total / account.initialBalance) * 100 : 0;
            const today = dayPnl(orders, (s) => rows.find((r) => r.symbol === s)?.price, previousClose);
            const active = account.id === activeId;
            return (
              <Card key={account.id} title={account.name} subtitle={`Created ${new Date(account.createdAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}`}>
                <div style={{ fontSize: '0.8125rem' }}>
                  <div style={{ ...row, marginBottom: 8 }}>
                    {account.id === mainId && <span style={badge}>Main</span>}
                    {active && <span style={{ ...badge, color: 'var(--bullish)' }}>Active</span>}
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12 }}>
                    <span style={{ fontSize: '1.375rem', fontWeight: 500 }}>{money(value)}</span>
                    <span style={{ color: tone(total), fontWeight: 500 }}>{total > 0 ? '+' : ''}{percent.toFixed(2)}%</span>
                  </div>
                  <div style={{ color: tone(total), marginBottom: 8 }}>{signed(total)} total P&amp;L</div>
                  <Line label="Available balance" value={money(account.cashBalance)} />
                  <Line label={`Currently invested (${rows.length})`} value={money(invested)} />
                  <Line label={today.approximate ? "Today's P&L (includes earlier days)" : "Today's P&L"} value={signed(today.amount)} color={tone(today.amount)} />
                  <Line label="Holdings · Deposit" value={`${money(holdings)} · ${money(account.initialBalance)}`} />

                  {editing?.id === account.id ? (
                    <form
                      style={{ ...row, marginTop: 12 }}
                      onSubmit={(e) => {
                        e.preventDefault();
                        void run(async () => {
                          await apiClient.renamePaperAccount(account.id, editing.name);
                          setEditing(null);
                        });
                      }}
                    >
                      <input aria-label="Portfolio name" required autoFocus maxLength={60} value={editing.name} onChange={(e) => setEditing({ id: account.id, name: e.target.value })} style={{ ...field, flex: 1, width: 'auto' }} />
                      <button type="submit" disabled={busy} style={button}>Save</button>
                      <button type="button" style={button} onClick={() => setEditing(null)}>Cancel</button>
                    </form>
                  ) : deleting === account.id ? (
                    <div style={{ ...row, marginTop: 12 }}>
                      <span>Delete {account.name}? It leaves your lists and cannot be brought back.</span>
                      <button
                        type="button"
                        disabled={busy}
                        style={{ ...button, color: 'var(--bearish)' }}
                        onClick={() => void run(async () => { await apiClient.deletePaperAccount(account.id); }).then(() => setDeleting(null))}
                      >
                        Delete
                      </button>
                      <button type="button" style={button} onClick={() => setDeleting(null)}>Keep</button>
                    </div>
                  ) : (
                    <div style={{ ...row, marginTop: 12 }}>
                      <Link href="/holdings" style={button} onClick={() => activate(account.id)}>Open holdings</Link>
                      {!active && <button type="button" style={button} onClick={() => activate(account.id)}>Set active</button>}
                      <button type="button" style={button} onClick={() => setEditing({ id: account.id, name: account.name })}>Rename</button>
                      {books.length > 1 && <button type="button" style={button} onClick={() => setDeleting(account.id)}>Delete</button>}
                    </div>
                  )}
                </div>
              </Card>
            );
          })}

          <Card title="New portfolio">
            <form
              style={{ display: 'grid', gap: 12, fontSize: '0.8125rem' }}
              onSubmit={(e) => {
                e.preventDefault();
                void run(async () => {
                  await apiClient.createPaperAccount(name.trim(), cash);
                  setName('');
                });
              }}
            >
              <label style={{ display: 'grid', gap: 4 }}>
                Name
                <input required maxLength={60} placeholder="e.g. Swing trades" value={name} onChange={(e) => setName(e.target.value)} style={field} />
              </label>
              <div style={{ display: 'grid', gap: 4 }}>
                Starting cash
                <div style={row}>
                  {PRESETS.map(([label, amount]) => (
                    <button key={label} type="button" aria-pressed={cash === amount} onClick={() => setCash(amount)} style={{ ...button, borderColor: cash === amount ? 'var(--border-strong)' : 'var(--border-subtle)', backgroundColor: cash === amount ? 'var(--bg-elevated)' : 'transparent' }}>
                      {label}
                    </button>
                  ))}
                </div>
                <input aria-label="Starting cash amount" type="number" required min={1000} max={100000000} value={cash || ''} onChange={(e) => setCash(Number(e.target.value))} style={field} />
              </div>
              <button type="submit" disabled={busy || !name.trim()} style={{ ...button, height: 36, justifyContent: 'center', fontWeight: 500 }}>
                Create with {money(cash)}
              </button>
            </form>
          </Card>
        </div>
      )}
    </div>
  );
}
