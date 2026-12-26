'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Card, ErrorState } from '../../components/ui/Primitives';
import { apiClient } from '../../lib/api';
import { colors } from '@atp/ui-tokens';

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mfaCode, setMfaCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await apiClient.login({
        email,
        password,
        deviceName: 'Web Browser',
        ...(mfaCode.trim() ? { mfaCode: mfaCode.trim() } : {}),
      });
      window.localStorage.setItem('atp_access_token', res.data.tokens.accessToken);
      window.localStorage.setItem('atp_refresh_token', res.data.tokens.refreshToken);
      router.push('/');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div style={{ maxWidth: 420, margin: '32px auto' }}>
      <Card title="Sign in" subtitle="Access your AI Trading Intelligence workspace">
        <form onSubmit={onSubmit} style={{ display: 'grid', gap: 14 }}>
          {error && <ErrorState message={error} />}
          <label style={{ display: 'grid', gap: 6, fontSize: '0.875rem' }}>
            <span>Email</span>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              style={{
                padding: '10px 12px',
                borderRadius: 8,
                border: `1px solid ${colors.borderSubtle}`,
                backgroundColor: colors.bgElevated,
                color: colors.textPrimary,
              }}
            />
          </label>
          <label style={{ display: 'grid', gap: 6, fontSize: '0.875rem' }}>
            <span>Password</span>
            <input
              type="password"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              style={{
                padding: '10px 12px',
                borderRadius: 8,
                border: `1px solid ${colors.borderSubtle}`,
                backgroundColor: colors.bgElevated,
                color: colors.textPrimary,
              }}
            />
          </label>
          <label style={{ display: 'grid', gap: 6, fontSize: '0.875rem' }}>
            <span>2FA / Recovery Code (if enabled)</span>
            <input
              type="text"
              placeholder="6-digit code or recovery code"
              value={mfaCode}
              onChange={(e) => setMfaCode(e.target.value)}
              style={{
                padding: '10px 12px',
                borderRadius: 8,
                border: `1px solid ${colors.borderSubtle}`,
                backgroundColor: colors.bgElevated,
                color: colors.textPrimary,
              }}
            />
          </label>
          <button
            type="submit"
            disabled={loading}
            style={{
              padding: '10px 16px',
              borderRadius: 8,
              border: 'none',
              backgroundColor: colors.brandPrimary,
              color: '#fff',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            {loading ? 'Signing in...' : 'Sign In'}
          </button>
          <Link href="/forgot-password" style={{ fontSize: '0.84rem', color: colors.brandPrimary }}>
            Forgot password?
          </Link>
        </form>
      </Card>
    </div>
  );
}
