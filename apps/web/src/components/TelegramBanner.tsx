'use client';

import { useEffect, useState } from 'react';
import { Send, X } from 'lucide-react';
import { safeTelegramUrl } from '@atp/types';

const DISMISS_KEY = 'atp_telegram_banner_dismissed';
const url = safeTelegramUrl(process.env.NEXT_PUBLIC_TELEGRAM_URL);

export function TelegramBanner() {
  const [hidden, setHidden] = useState(true);
  useEffect(() => {
    setHidden(window.localStorage.getItem(DISMISS_KEY) === '1');
  }, []);
  if (hidden) return null;

  return (
    <section
      aria-label="Telegram announcement"
      style={{
        position: 'relative',
        padding: '16px 20px',
        borderRadius: 14,
        border: '1px solid rgba(245, 158, 11, 0.35)',
        background: 'linear-gradient(120deg, rgba(245, 158, 11, 0.08), rgba(13, 20, 36, 0.9))',
        backdropFilter: 'blur(10px)',
        display: 'flex',
        gap: 14,
        alignItems: 'center',
        flexWrap: 'wrap',
      }}
    >
      <div
        style={{
          width: 38,
          height: 38,
          borderRadius: 10,
          backgroundColor: 'rgba(245, 158, 11, 0.16)',
          color: 'var(--warning)',
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          flexShrink: 0,
        }}
      >
        <Send size={18} />
      </div>
      <div style={{ flex: 1, minWidth: 220 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ fontSize: '1rem', fontWeight: 700, color: 'var(--text-primary)' }}>
            Get signals on Telegram
          </span>
          <span
            style={{
              padding: '2px 8px',
              borderRadius: 999,
              backgroundColor: 'rgba(245, 158, 11, 0.16)',
              color: 'var(--warning)',
              fontSize: '0.66rem',
              fontWeight: 700,
              letterSpacing: '0.06em',
            }}
          >
            LIVE ALERTS
          </span>
        </div>
        <div style={{ color: 'var(--text-secondary)', fontSize: '0.84rem', marginTop: 2 }}>
          Trade signals and market updates are shared on our Telegram channel.
        </div>
      </div>
      {url ? (
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          style={{
            padding: '8px 16px',
            borderRadius: 9,
            backgroundColor: 'var(--warning)',
            color: '#04141A',
            fontWeight: 700,
            fontSize: '0.84rem',
            textDecoration: 'none',
          }}
        >
          Join now
        </a>
      ) : (
        <span
          title="Set NEXT_PUBLIC_TELEGRAM_URL to enable"
          style={{
            padding: '8px 14px',
            borderRadius: 9,
            border: '1px solid var(--border-subtle)',
            backgroundColor: 'var(--bg-elevated)',
            color: 'var(--text-muted)',
            fontWeight: 600,
            fontSize: '0.8rem',
          }}
        >
          Link coming soon
        </span>
      )}
      <button
        aria-label="Dismiss Telegram banner"
        onClick={() => {
          window.localStorage.setItem(DISMISS_KEY, '1');
          setHidden(true);
        }}
        style={{
          background: 'none',
          border: 'none',
          color: 'var(--text-secondary)',
          padding: 4,
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <X size={16} />
      </button>
    </section>
  );
}
