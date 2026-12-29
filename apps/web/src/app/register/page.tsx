'use client';

import React, { useState } from 'react';
import { Card, ErrorState } from '../../components/ui/Primitives';
import { apiClient } from '../../lib/api';
import { OtpPurpose } from '@atp/types';
import { colors } from '@atp/ui-tokens';

export default function RegisterPage() {
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [otp, setOtp] = useState('');
  const [step, setStep] = useState<'register' | 'verify' | 'done'>('register');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  async function onResend() {
    setError(null);
    setNotice(null);
    try {
      setNotice((await apiClient.resendOtp(email)).data.message);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function onRegister(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      await apiClient.register({ displayName, email, password });
      setStep('verify');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  async function onVerify(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await apiClient.verifyOtp({
        identifier: email,
        code: otp,
        purpose: OtpPurpose.REGISTER,
      });
      window.localStorage.setItem('atp_access_token', res.data.tokens.accessToken);
      window.localStorage.setItem('atp_refresh_token', res.data.tokens.refreshToken);
      setStep('done');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div style={{ maxWidth: 420, margin: '32px auto' }}>
      <Card title="Create Account" subtitle="Step-by-step onboarding with OTP verification">
        {step === 'register' && (
          <form onSubmit={onRegister} style={{ display: 'grid', gap: 14 }}>
            {error && <ErrorState message={error} />}
            <input
              placeholder="Display Name"
              required
              minLength={2}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              style={{
                padding: '10px 12px',
                borderRadius: 8,
                border: `1px solid ${colors.borderSubtle}`,
                backgroundColor: colors.bgElevated,
                color: colors.textPrimary,
              }}
            />
            <input
              type="email"
              placeholder="Email"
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
            <input
              type="password"
              placeholder="Password (min 8 chars)"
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
              }}
            >
              {loading ? 'Creating...' : 'Create Account'}
            </button>
          </form>
        )}

        {step === 'verify' && (
          <form onSubmit={onVerify} style={{ display: 'grid', gap: 14 }}>
            {error && <ErrorState message={error} />}
            <p style={{ margin: 0, fontSize: '0.875rem', color: colors.textSecondary }}>
              Enter the 6-digit code sent to {email}. Check the spam folder too.
            </p>
            {notice && <p style={{ margin: 0, fontSize: '0.875rem', color: colors.bullish }}>{notice}</p>}
            <input
              placeholder="6-digit OTP"
              required
              maxLength={6}
              value={otp}
              onChange={(e) => setOtp(e.target.value)}
              style={{
                padding: '10px 12px',
                borderRadius: 8,
                border: `1px solid ${colors.borderSubtle}`,
                backgroundColor: colors.bgElevated,
                color: colors.textPrimary,
              }}
            />
            <button
              type="submit"
              disabled={loading}
              style={{
                padding: '10px 16px',
                borderRadius: 8,
                border: 'none',
                backgroundColor: colors.bullish,
                color: '#fff',
                fontWeight: 600,
              }}
            >
              {loading ? 'Verifying...' : 'Verify OTP'}
            </button>
            <button type="button" onClick={() => void onResend()} style={{ background: 'transparent', border: 'none', color: colors.textSecondary, fontSize: '0.875rem' }}>
              Send a new code
            </button>
          </form>
        )}

        {step === 'done' && (
          <p style={{ color: colors.bullish, margin: 0 }}>
            Account verified and active! You are signed in.
          </p>
        )}
      </Card>
    </div>
  );
}
