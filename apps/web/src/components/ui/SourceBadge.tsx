import React from 'react';
import { colors } from '@atp/ui-tokens';

const REASONS: Record<string, string> = {
  FUNDAMENTALS_NOT_CONNECTED: 'Fundamentals data is not connected yet. No numbers are shown for this screener.',
};

export function reasonText(reason?: string): string {
  return (reason && REASONS[reason]) || 'This data is not available right now.';
}

const pill: React.CSSProperties = {
  padding: '2px 8px',
  borderRadius: 999,
  border: `1px solid ${colors.borderSubtle}`,
  color: colors.textSecondary,
  fontSize: '0.72rem',
};

/** Shows where a result came from and how fresh it is. Phase 2: every response carries these labels. */
export function SourceBadge({ source, freshness, label }: { source: string; freshness: string; label?: string }) {
  return (
    <span style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
      <span style={pill}>Source: {source}</span>
      <span style={{ ...pill, color: colors.textPrimary, fontWeight: 600 }}>{freshness}</span>
      {label && label !== freshness && <span style={pill}>{label}</span>}
    </span>
  );
}

/** Replaces numbers for a preset whose inputs are not connected (Phase 2 D1). */
export function UnavailableCard({ title, reason }: { title: string; reason?: string }) {
  return (
    <div role="status" style={{ padding: 14, borderRadius: 12, border: `1px solid ${colors.warning}`, backgroundColor: 'rgba(251, 191, 36, 0.08)', color: colors.textSecondary }}>
      <strong style={{ color: colors.textPrimary }}>{title} is unavailable</strong>
      <div style={{ marginTop: 4 }}>{reasonText(reason)}</div>
    </div>
  );
}
