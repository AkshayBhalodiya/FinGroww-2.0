'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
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
        borderRadius: 12,
        border: '1px solid var(--border-subtle)',
        backgroundColor: 'var(--bg-surface)',
        display: 'flex',
        gap: 16,
        alignItems: 'center',
        flexWrap: 'wrap',
      }}
    >
      <div
        style={{
          width: 36,
          height: 36,
          borderRadius: 8,
          backgroundColor: 'var(--bg-elevated)',
          border: '1px solid var(--border-subtle)',
          color: 'var(--text-secondary)',
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          flexShrink: 0,
        }}
      >
        <Send size={16} strokeWidth={1.5} />
      </div>
      <div style={{ flex: 1, minWidth: 220 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ fontSize: '0.9375rem', fontWeight: 500, color: 'var(--text-primary)' }}>
            Get signals on Telegram
          </span>
          <span
            style={{
              padding: '2px 8px',
              borderRadius: 4,
              backgroundColor: 'var(--bg-elevated)',
              color: 'var(--text-secondary)',
              fontSize: '0.75rem',
              fontWeight: 400,
            }}
          >
            Telegram channel
          </span>
        </div>
        <div style={{ color: 'var(--text-secondary)', fontSize: '0.8125rem', marginTop: 4 }}>
          Trade signals and market updates are shared on our Telegram channel
        </div>
      </div>
      {url ? (
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          style={{
            padding: '8px 16px',
            borderRadius: 8,
            backgroundColor: 'var(--bg-elevated)',
            border: '1px solid var(--border-subtle)',
            color: 'var(--text-primary)',
            fontWeight: 500,
            fontSize: '0.8125rem',
            textDecoration: 'none',
          }}
        >
          Join now
        </a>
      ) : (
        <Link
          href="/tips"
          style={{
            padding: '8px 14px',
            borderRadius: 8,
            border: '1px solid var(--border-strong)',
            backgroundColor: 'var(--bg-elevated)',
            color: 'var(--text-primary)',
            fontWeight: 500,
            fontSize: '0.8125rem',
            textDecoration: 'none',
          }}
        >
          Open Tip Parser
        </Link>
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
        <X size={16} strokeWidth={1.5} />
      </button>
    </section>
  );
}
