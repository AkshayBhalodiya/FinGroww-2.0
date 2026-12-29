'use client';

export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <div style={{ display: 'grid', gap: 12, justifyItems: 'start', padding: 24 }}>
      <h1 style={{ margin: 0, fontSize: '1.25rem' }}>Something went wrong</h1>
      <p style={{ margin: 0, color: 'var(--text-secondary)' }}>This page could not be shown. Your data is not affected.</p>
      <button type="button" onClick={reset} style={{ padding: '8px 14px', borderRadius: 8, border: '1px solid var(--border-strong)', background: 'var(--bg-elevated)', color: 'var(--text-primary)', fontWeight: 600, cursor: 'pointer' }}>
        Try again
      </button>
    </div>
  );
}
