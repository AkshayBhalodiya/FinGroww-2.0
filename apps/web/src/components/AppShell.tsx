'use client';

import React, { createContext, useContext, useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { io } from 'socket.io-client';
import {
  Activity,
  Award,
  BarChart3,
  Bell,
  Bookmark,
  BookOpen,
  Bot,
  Briefcase,
  CreditCard,
  FlaskConical,
  GraduationCap,
  HeartPulse,
  Layers,
  LifeBuoy,
  Link2,
  LogIn,
  LogOut,
  Menu,
  Newspaper,
  PieChart,
  PlayCircle,
  Radar,
  Rocket,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  TrendingDown,
  TrendingUp,
  UserCog,
  UserPlus,
  Wallet,
  X,
  Zap,
} from 'lucide-react';
import { InstrumentItem, MarketOverviewData, PaperAccountDto } from '@atp/types';
import { colors } from '@atp/ui-tokens';
import { apiClient } from '../lib/api';
import { playChime } from '../lib/chime';
import { PwaInstall } from './PwaInstall';
import { ActivityPanel } from './ActivityPanel';

interface LiveMarketContextValue {
  overview: MarketOverviewData | null;
  connected: boolean;
}

const LiveMarketContext = createContext<LiveMarketContextValue>({
  overview: null,
  connected: false,
});

/** A system pop-up for a hidden tab. With web push on, the service worker already shows one. */
async function popUp(items: Array<{ title: string; message: string }>): Promise<void> {
  if (!document.hidden || !('Notification' in window) || Notification.permission !== 'granted') return;
  const registration = await navigator.serviceWorker?.getRegistration();
  if (await registration?.pushManager?.getSubscription()) return;
  for (const n of items.slice(0, 3)) new Notification(n.title, { body: n.message });
}

export function useLiveMarket(): LiveMarketContextValue {
  return useContext(LiveMarketContext);
}

const navGroups = [
  {
    label: 'Market',
    items: [
      { href: '/', label: 'Market Overview', icon: Activity },
      { href: '/markets', label: 'Markets', icon: BarChart3 },
      { href: '/watchlists', label: 'Watchlists', icon: Bookmark },
      { href: '/news', label: 'News & Events', icon: Newspaper },
    ],
  },
  {
    label: 'Trade & Research',
    items: [
      { href: '/trade-desk', label: 'AI Trade Signals', icon: Zap },
      { href: '/ai-radar', label: 'AI - Radar', icon: Radar },
      { href: '/ai-zth', label: 'AI - ZTH', icon: Rocket },
      { href: '/comeback', label: 'ComeBack', icon: Radar },
      { href: '/chart/NIFTY', label: 'Charts PRO', icon: BarChart3 },
      { href: '/ai-wealth', label: 'AI - Wealth', icon: TrendingUp },
      { href: '/tips', label: 'Trading Tips', icon: Newspaper },
      { href: '/reports', label: 'AI Reports', icon: BarChart3 },
      { href: '/screeners', label: 'Stock Screeners', icon: SlidersHorizontal },
      { href: '/options', label: 'Options Chain', icon: Layers },
      { href: '/capital-guard', label: 'Position Calculator', icon: ShieldCheck },
      { href: '/assistant', label: 'AI Assistant', icon: Bot },
    ],
  },
  {
    label: 'Practice & Track',
    items: [
      { href: '/paper-trading', label: 'Paper Trading', icon: Wallet },
      { href: '/holdings', label: 'Holdings', icon: Briefcase },
      { href: '/portfolios', label: 'Portfolios', icon: PieChart },
      { href: '/orders', label: 'Orders (OCO)', icon: Briefcase },
      { href: '/performance', label: 'Performance', icon: BarChart3 },
      { href: '/my-trades', label: 'My Trades', icon: Briefcase },
      { href: '/portfolio', label: 'Portfolio Health', icon: HeartPulse },
      { href: '/backtesting', label: 'Backtesting', icon: FlaskConical },
      { href: '/strategy-lab', label: 'Strategy Lab', icon: FlaskConical },
    ],
  },
  {
    label: 'Account & Help',
    items: [
      { href: '/alerts', label: 'Alerts', icon: Bell },
      { href: '/brokers', label: 'Brokers & Tax', icon: Link2 },
      { href: '/live', label: 'Live & Safety', icon: ShieldCheck },
      { href: '/settings', label: 'Settings', icon: SlidersHorizontal },
      { href: '/account', label: 'Account & 2FA', icon: UserCog },
      { href: '/support', label: 'Support Desk', icon: LifeBuoy },
    ],
  },
];

const moreToolItems = [
  { href: '/scanners', label: 'Custom Scanners', icon: Radar },
  { href: '/replay', label: 'Trade Replay', icon: PlayCircle },
  { href: '/journal', label: 'Trade Journal', icon: BookOpen },
  { href: '/coach', label: 'AI Coach', icon: Award },
  { href: '/mutual-funds', label: 'Mutual Funds', icon: PieChart },
  { href: '/ipo', label: 'IPOs', icon: Rocket },
  { href: '/results', label: 'Quarterly Results', icon: BarChart3 },
  { href: '/academy', label: 'Academy', icon: GraduationCap },
  { href: '/subscriptions', label: 'Plans & Billing', icon: CreditCard },
  { href: '/admin', label: 'Admin & Flags', icon: ShieldCheck },
];

const accountItems: Array<[string, string]> = [
  ['/account', 'My profile & 2FA'],
  ['/settings', 'Settings'],
  ['/portfolios', 'Portfolios'],
  ['/alerts', 'Alerts'],
  ['/brokers', 'Broker account'],
];

const bottomTabs = [
  { href: '/', label: 'Home', icon: Activity },
  { href: '/trade-desk', label: 'Signals', icon: Zap },
  { href: '/paper-trading', label: 'Paper', icon: Wallet },
  { href: '/portfolio', label: 'Portfolio', icon: HeartPulse },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [overview, setOverview] = useState<MarketOverviewData | null>(null);
  const [connected, setConnected] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<InstrumentItem[]>([]);
  const [alertToast, setAlertToast] = useState<string | null>(null);
  const [showMoreTools, setShowMoreTools] = useState(() => moreToolItems.some((item) => item.href === pathname));
  const [accountsVersion, setAccountsVersion] = useState(0);
  const [paperAccounts, setPaperAccounts] = useState<PaperAccountDto[]>([]);
  const [activeAccountId, setActiveAccountId] = useState<string>('');
  const [activityOpen, setActivityOpen] = useState(false);
  const [unread, setUnread] = useState(0);
  const [accountOpen, setAccountOpen] = useState(false);

  const [menuOpen, setMenuOpen] = useState(false);

  // Chime when a notification arrives that was not there on the previous check.
  useEffect(() => {
    let seen: Set<string> | null = null;
    const check = async () => {
      if (!window.localStorage.getItem('atp_access_token')) return;
      try {
        const { data } = await apiClient.listNotifications();
        setUnread(data.filter((n) => !n.read).length);
        const fresh = seen === null ? [] : data.filter((n) => !seen!.has(n.id));
        seen = new Set(data.map((n) => n.id));
        if (!fresh.length) return;
        if ((await apiClient.getPreferences()).data.soundEnabled) playChime();
        await popUp(fresh);
      } catch {
        // Offline or signed out: try again on the next tick.
      }
    };
    const run = () => void check();
    run();
    const timer = setInterval(run, 60_000);
    window.addEventListener('atp:notifications-changed', run);
    return () => {
      clearInterval(timer);
      window.removeEventListener('atp:notifications-changed', run);
    };
  }, []);

  useEffect(() => {
    setMenuOpen(false);
    setAccountOpen(false);
    setActivityOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!accountOpen) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !(e.target as Element).closest('.account-menu')) setAccountOpen(false);
    };
    window.addEventListener('keydown', close);
    window.addEventListener('pointerdown', close);
    return () => {
      window.removeEventListener('keydown', close);
      window.removeEventListener('pointerdown', close);
    };
  }, [accountOpen]);

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setMenuOpen(false);
    window.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, [menuOpen]);

  useEffect(() => {
    setSignedIn(Boolean(window.localStorage.getItem('atp_access_token')));
    apiClient
      .listPaperAccounts()
      .then((res) => {
        setPaperAccounts(res.data);
        const saved = window.localStorage.getItem('atp_active_paper_account');
        const chosen = res.data.find((a) => a.id === saved)?.id ?? res.data[0]?.id ?? '';
        setActiveAccountId(chosen);
      })
      .catch(() => {});
  }, [pathname, accountsVersion]);

  // A page that creates, renames or switches portfolios fires this so the header follows.
  useEffect(() => {
    const bump = () => setAccountsVersion((v) => v + 1);
    window.addEventListener('atp:accounts-changed', bump);
    return () => window.removeEventListener('atp:accounts-changed', bump);
  }, []);

  useEffect(() => {
    const apiBase = (process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000').replace(/\/+$/, '');
    const socket = io(`${apiBase}/ws`, {
      transports: ['websocket', 'polling'],
      reconnectionDelay: 1000,
    });

    socket.on('connect', () => setConnected(true));
    socket.on('disconnect', () => setConnected(false));
    socket.on('market.overview.updated', (data: MarketOverviewData) => {
      setOverview(data);
    });
    socket.on('alert.triggered', (evt: { symbol: string; price: number }) => {
      setAlertToast(`Alert Triggered: ${evt.symbol} reached ₹${evt.price}`);
      setTimeout(() => setAlertToast(null), 6000);
    });

    const poll = setInterval(() => {
      if (!socket.connected) {
        apiClient
          .getMarketOverview()
          .then((res) => setOverview(res.data))
          .catch(() => undefined);
      }
    }, 1000);

    return () => {
      clearInterval(poll);
      socket.disconnect();
    };
  }, []);

  function onSignOut() {
    window.localStorage.removeItem('atp_access_token');
    window.localStorage.removeItem('atp_refresh_token');
    setSignedIn(false);
    router.push('/login');
  }

  async function onSearchChange(val: string) {
    setSearchQuery(val);
    if (!val.trim()) {
      setSearchResults([]);
      return;
    }
    try {
      const res = await apiClient.searchInstruments(val.trim());
      setSearchResults(res.data.slice(0, 5));
    } catch {
      setSearchResults([]);
    }
  }

  return (
    <LiveMarketContext.Provider value={{ overview, connected }}>
      <div className="app-shell">
        {menuOpen && <div className="nav-backdrop" onClick={() => setMenuOpen(false)} />}
        <aside id="app-menu" className={`sidebar ${menuOpen ? 'sidebar-open' : ''}`}>
          <button type="button" className="menu-close" aria-label="Close menu" onClick={() => setMenuOpen(false)}>
            <X size={18} strokeWidth={1.5} />
          </button>
          <Link
            href="/"
            style={{
              textDecoration: 'none',
              color: 'var(--text-primary)',
              fontWeight: 500,
              fontSize: '1rem',
              padding: '4px 12px',
              display: 'flex',
              alignItems: 'center',
              gap: 8,
            }}
          >
            <span
              style={{
                width: 28,
                height: 28,
                borderRadius: 8,
                backgroundColor: 'var(--bg-elevated)',
                border: '1px solid var(--border-subtle)',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: 'var(--text-primary)',
                flexShrink: 0,
              }}
            >
              <Zap size={16} strokeWidth={1.5} />
            </span>
            <span>AI Trading Desk</span>
          </Link>

          {navGroups.map((group) => (
            <div key={group.label}>
              <div className="nav-group-label">{group.label}</div>
              <div style={{ display: 'grid', gap: 4 }}>
                {group.items.map((item) => {
                  const active = pathname === item.href;
                  const Icon = item.icon;
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      className={`nav-item ${active ? 'nav-item-active' : ''}`}
                    >
                      <Icon size={16} strokeWidth={1.5} />
                      <span>{item.label}</span>
                    </Link>
                  );
                })}
              </div>
            </div>
          ))}

          <div>
            <button
              type="button"
              onClick={() => setShowMoreTools((prev) => !prev)}
              style={{
                width: '100%',
                textAlign: 'left',
                background: 'transparent',
                border: 'none',
                color: 'var(--text-muted)',
                fontSize: '0.75rem',
                fontWeight: 500,
                padding: '8px 12px',
                cursor: 'pointer',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              <span>More tools</span>
              <span>{showMoreTools ? '−' : '+'}</span>
            </button>
            {showMoreTools && (
              <div style={{ display: 'grid', gap: 4 }}>
                {moreToolItems.map((item) => {
                  const active = pathname === item.href;
                  const Icon = item.icon;
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      className={`nav-item ${active ? 'nav-item-active' : ''}`}
                    >
                      <Icon size={16} strokeWidth={1.5} />
                      <span>{item.label}</span>
                    </Link>
                  );
                })}
              </div>
            )}
          </div>

          <PwaInstall />

          <div style={{ marginTop: 'auto', paddingTop: 12, borderTop: `1px solid ${colors.borderSubtle}` }}>
            {signedIn ? (
              <div style={{ display: 'grid', gap: 8 }}>
                <div style={{ fontSize: '0.78rem', color: colors.bullish, padding: '0 6px', fontWeight: 600 }}>
                  ● Active Session
                </div>
                <button
                  onClick={onSignOut}
                  style={{
                    padding: '8px 10px',
                    borderRadius: 8,
                    border: `1px solid ${colors.borderSubtle}`,
                    backgroundColor: colors.bgElevated,
                    color: colors.textPrimary,
                    fontSize: '0.82rem',
                    fontWeight: 600,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 6,
                  }}
                >
                  <LogOut size={14} /> Sign Out
                </button>
              </div>
            ) : (
              <div style={{ display: 'grid', gap: 6 }}>
                <Link
                  href="/login"
                  style={{
                    textAlign: 'center',
                    padding: '8px 10px',
                    borderRadius: 8,
                    backgroundColor: colors.brandPrimary,
                    color: '#fff',
                    textDecoration: 'none',
                    fontSize: '0.82rem',
                    fontWeight: 600,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 6,
                  }}
                >
                  <LogIn size={14} /> Sign In
                </Link>
                <Link
                  href="/register"
                  style={{
                    textAlign: 'center',
                    padding: '8px 10px',
                    borderRadius: 8,
                    border: `1px solid ${colors.borderSubtle}`,
                    backgroundColor: colors.bgElevated,
                    color: colors.textPrimary,
                    textDecoration: 'none',
                    fontSize: '0.82rem',
                    fontWeight: 600,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 6,
                  }}
                >
                  <UserPlus size={14} /> Create Account
                </Link>
              </div>
            )}
          </div>
        </aside>

        <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
          <header className="ticker-bar">
            <div className="ticker-strip">
              {overview?.indices.map((idx) => {
                const up = idx.change >= 0;
                return (
                  <div key={idx.symbol} className="ticker-pill tabular-nums">
                    <span style={{ color: 'var(--text-secondary)', fontWeight: 400 }}>{idx.symbol}</span>
                    <span style={{ fontWeight: 500 }}>{idx.lastPrice.toLocaleString('en-IN')}</span>
                    <span
                      style={{
                        color: up ? 'var(--bullish)' : 'var(--bearish)',
                        fontWeight: 500,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 4,
                      }}
                    >
                      {up ? '+' : ''}
                      {idx.changePercent}%
                    </span>
                  </div>
                );
              })}
            </div>

            <div className="header-tools">
              <div className="header-search">
                <Search
                  size={14}
                  color={colors.textMuted}
                  style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)' }}
                />
                <input
                  className="search-input"
                  type="search"
                  name="symbol-search"
                  autoComplete="off"
                  aria-label="Search symbol"
                  value={searchQuery}
                  onChange={(e) => onSearchChange(e.target.value)}
                  placeholder="Search symbol"
                  style={{
                    height: 32,
                    padding: '0 12px 0 32px',
                    borderRadius: 8,
                    border: '1px solid var(--border-subtle)',
                    backgroundColor: 'var(--bg-surface)',
                    color: 'var(--text-primary)',
                  }}
                />
                {searchResults.length > 0 && (
                  <div
                    style={{
                      position: 'absolute',
                      top: '112%',
                      left: 0,
                      right: 0,
                      backgroundColor: colors.bgSurface,
                      border: `1px solid ${colors.borderSubtle}`,
                      borderRadius: 9,
                      zIndex: 40,
                      boxShadow: '0 10px 28px rgba(0,0,0,0.45)',
                      overflow: 'hidden',
                    }}
                  >
                    {searchResults.map((item) => (
                      <Link
                        key={item.id}
                        href={item.instrumentType.startsWith('OPT') ? '/options' : '/trade-desk'}
                        onClick={() => {
                          setSearchQuery('');
                          setSearchResults([]);
                        }}
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          padding: '8px 10px',
                          fontSize: '0.78rem',
                          color: colors.textPrimary,
                          textDecoration: 'none',
                          borderBottom: `1px solid ${colors.borderSubtle}`,
                        }}
                      >
                        <strong>{item.symbol}</strong>
                        <span style={{ color: colors.textMuted }}>{item.instrumentType}</span>
                      </Link>
                    ))}
                  </div>
                )}
              </div>

              <div style={{ display: 'inline-flex', borderRadius: 6, border: '1px solid var(--border-subtle)', overflow: 'hidden' }}>
                <Link
                  href="/live"
                  style={{
                    fontSize: '0.75rem',
                    fontWeight: 500,
                    padding: '4px 8px',
                    backgroundColor: 'var(--bg-elevated)',
                    color: 'var(--warning)',
                    textDecoration: 'none',
                    whiteSpace: 'nowrap',
                  }}
                >
                  SANDBOX
                </Link>
                <Link
                  href="/live"
                  title="Live trading is locked in Sandbox mode"
                  style={{
                    fontSize: '0.75rem',
                    fontWeight: 500,
                    padding: '4px 8px',
                    backgroundColor: 'var(--bg-surface)',
                    color: 'var(--text-muted)',
                    textDecoration: 'none',
                    whiteSpace: 'nowrap',
                    borderLeft: '1px solid var(--border-subtle)',
                  }}
                >
                  LIVE
                </Link>
              </div>

              {paperAccounts.length > 0 && (
                <select
                  aria-label="Active portfolio"
                  value={activeAccountId}
                  onChange={(e) => {
                    setActiveAccountId(e.target.value);
                    window.localStorage.setItem('atp_active_paper_account', e.target.value); window.dispatchEvent(new Event('atp:accounts-changed'));
                  }}
                  style={{
                    height: 30,
                    padding: '0 8px',
                    borderRadius: 6,
                    border: '1px solid var(--border-subtle)',
                    backgroundColor: 'var(--bg-surface)',
                    color: 'var(--text-primary)',
                    fontSize: '0.75rem',
                  }}
                >
                  {paperAccounts.map((a) => (
                    <option key={a.id} value={a.id}>{a.name}</option>
                  ))}
                </select>
              )}

              <button
                type="button"
                onClick={() => {
                  setAccountOpen(false);
                  setActivityOpen((v) => !v);
                }}
                style={{
                  height: 30,
                  padding: '0 10px',
                  borderRadius: 6,
                  border: '1px solid var(--border-subtle)',
                  backgroundColor: 'var(--bg-surface)',
                  color: 'var(--text-secondary)',
                  fontSize: '0.75rem',
                  whiteSpace: 'nowrap',
                }}
              >
                Activity
              </button>

              <Link
                href="/alerts"
                aria-label={unread ? `Alerts & notifications, ${unread} unread` : 'Alerts & notifications'}
                style={{
                  position: 'relative',
                  width: 30,
                  height: 30,
                  borderRadius: 6,
                  border: '1px solid var(--border-subtle)',
                  backgroundColor: 'var(--bg-surface)',
                  color: 'var(--text-secondary)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Bell size={14} strokeWidth={1.5} />
                {unread > 0 && <span className="bell-badge tabular-nums">{unread > 99 ? '99+' : unread}</span>}
              </Link>

              <div className="account-menu" style={{ position: 'relative' }}>
                <button
                  type="button"
                  aria-label="Account menu"
                  aria-expanded={accountOpen}
                  onClick={() => {
                    setActivityOpen(false);
                    setAccountOpen((v) => !v);
                  }}
                  style={{
                    width: 30,
                    height: 30,
                    borderRadius: 6,
                    border: '1px solid var(--border-subtle)',
                    backgroundColor: 'var(--bg-surface)',
                    color: 'var(--text-secondary)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <UserCog size={14} strokeWidth={1.5} />
                </button>
                {accountOpen && (
                  <div className="account-list">
                    {accountItems.map(([href, label]) => (
                      <Link key={href} href={href} className="nav-item" onClick={() => setAccountOpen(false)}>
                        {label}
                      </Link>
                    ))}
                    {signedIn ? (
                      <button type="button" className="nav-item" onClick={onSignOut}>Sign out</button>
                    ) : (
                      <Link href="/login" className="nav-item">Sign in</Link>
                    )}
                  </div>
                )}
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.75rem', color: 'var(--text-secondary)', whiteSpace: 'nowrap', flexShrink: 0 }}>
                <span
                  className="live-dot"
                  style={{ backgroundColor: connected ? colors.bullish : colors.warning }}
                />
                <span className="tabular-nums ws-status">
                  {connected ? 'WS 1s' : 'POLL 1s'} • {overview?.freshness ?? 'SYNCING'} •{' '}
                  {overview ? new Date(overview.timestamp).toLocaleTimeString() : '--:--:--'}
                </span>
              </div>
            </div>
          </header>

          {alertToast && (
            <div
              style={{
                margin: '12px var(--page-x) 0',
                padding: '10px 14px',
                borderRadius: 8,
                backgroundColor: 'rgba(16, 185, 129, 0.16)',
                border: `1px solid ${colors.bullish}`,
                color: colors.bullish,
                fontSize: '0.86rem',
                fontWeight: 600,
                display: 'flex',
                alignItems: 'center',
                gap: 8,
              }}
            >
              <Bell size={15} />
              <span>{alertToast}</span>
            </div>
          )}

          <main className="page-main">
            {children}
          </main>

          {activityOpen && <ActivityPanel onClose={() => setActivityOpen(false)} />}
        </div>

        <nav className="bottom-nav" aria-label="Main">
          {bottomTabs.map((tab) => {
            const Icon = tab.icon;
            const active = pathname === tab.href && !menuOpen;
            return (
              <Link key={tab.href} href={tab.href} className={active ? 'bottom-tab bottom-tab-active' : 'bottom-tab'}>
                <Icon size={20} strokeWidth={1.5} />
                <span>{tab.label}</span>
              </Link>
            );
          })}
          <button
            type="button"
            className={menuOpen ? 'bottom-tab bottom-tab-active' : 'bottom-tab'}
            aria-expanded={menuOpen}
            aria-controls="app-menu"
            onClick={() => setMenuOpen((open) => !open)}
          >
            <Menu size={20} strokeWidth={1.5} />
            <span>Menu</span>
          </button>
        </nav>
      </div>
    </LiveMarketContext.Provider>
  );
}
