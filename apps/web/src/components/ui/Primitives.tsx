import React from 'react';
import Link from 'next/link';
import { AlertTriangle, Inbox, Loader2, Lock, LogIn, UserPlus } from 'lucide-react';
import { colors, radii, spacing } from '@atp/ui-tokens';

export function Card({
  title,
  subtitle,
  children,
}: {
  title?: string;
  subtitle?: string;
  children: React.ReactNode;
}) {
  return (
    <section
      style={{
        background: 'linear-gradient(180deg, rgba(16, 24, 42, 0.95) 0%, rgba(13, 20, 36, 0.98) 100%)',
        border: '1px solid rgba(148, 163, 184, 0.14)',
        borderRadius: radii.lg,
        padding: spacing.xl,
        boxShadow: '0 10px 30px rgba(0, 0, 0, 0.28), inset 0 1px 0 rgba(255, 255, 255, 0.04)',
      }}
    >
      {title && (
        <header style={{ marginBottom: spacing.md }}>
          <h2 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 700, letterSpacing: '-0.01em', color: colors.textPrimary }}>
            {title}
          </h2>
          {subtitle && (
            <p style={{ margin: '4px 0 0', fontSize: '0.83rem', color: colors.textSecondary }}>{subtitle}</p>
          )}
        </header>
      )}
      {children}
    </section>
  );
}

export function LoadingState({ label = 'Loading workspace...' }: { label?: string }) {
  return (
    <div
      style={{
        padding: spacing.xl,
        color: colors.textSecondary,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 10,
        fontSize: '0.88rem',
      }}
    >
      <Loader2 size={24} color={colors.brandPrimary} className="spin-icon" />
      <span>{label}</span>
    </div>
  );
}

export function EmptyState({ title, description }: { title: string; description: string }) {
  return (
    <div
      style={{
        padding: spacing.xl,
        border: '1px dashed rgba(148, 163, 184, 0.22)',
        borderRadius: radii.md,
        textAlign: 'center',
        backgroundColor: 'rgba(19, 28, 49, 0.45)',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 6,
      }}
    >
      <Inbox size={24} color={colors.textMuted} />
      <div style={{ color: colors.textPrimary, fontWeight: 600 }}>{title}</div>
      <div style={{ color: colors.textSecondary, fontSize: '0.85rem' }}>{description}</div>
    </div>
  );
}

export function ErrorState({ message }: { message: string }) {
  const isAuthError =
    message.toLowerCase().includes('authorization token') ||
    message.toLowerCase().includes('invalid or expired');

  if (isAuthError) {
    return (
      <div
        role="status"
        style={{
          padding: spacing.lg,
          background: 'linear-gradient(90deg, rgba(59, 130, 246, 0.14), rgba(59, 130, 246, 0.05))',
          border: `1px solid ${colors.brandPrimary}`,
          borderRadius: radii.md,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 12,
          marginBottom: spacing.md,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <Lock size={20} color="#60A5FA" />
          <div>
            <div style={{ fontWeight: 700, color: colors.textPrimary, fontSize: '0.94rem' }}>
              Sign in required for your personal workspace
            </div>
            <div style={{ color: colors.textSecondary, fontSize: '0.83rem', marginTop: 2 }}>
              Sign in or create an account to save alerts, watchlists, trades, and journal entries.
            </div>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 10 }}>
          <Link
            href="/login"
            style={{
              padding: '8px 14px',
              borderRadius: 8,
              backgroundColor: colors.brandPrimary,
              color: '#fff',
              textDecoration: 'none',
              fontWeight: 600,
              fontSize: '0.83rem',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
            }}
          >
            <LogIn size={14} /> Sign In
          </Link>
          <Link
            href="/register"
            style={{
              padding: '8px 14px',
              borderRadius: 8,
              border: `1px solid ${colors.borderSubtle}`,
              backgroundColor: colors.bgElevated,
              color: colors.textPrimary,
              textDecoration: 'none',
              fontWeight: 600,
              fontSize: '0.83rem',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
            }}
          >
            <UserPlus size={14} /> Create Account
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div
      role="alert"
      style={{
        padding: spacing.md,
        backgroundColor: 'rgba(239, 68, 68, 0.12)',
        border: `1px solid ${colors.bearish}`,
        borderRadius: radii.md,
        color: '#FCA5A5',
        fontSize: '0.86rem',
        marginBottom: spacing.md,
        display: 'flex',
        alignItems: 'center',
        gap: 10,
      }}
    >
      <AlertTriangle size={18} color={colors.bearish} />
      <span>{message}</span>
    </div>
  );
}
