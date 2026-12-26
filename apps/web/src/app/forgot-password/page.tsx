'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Card, ErrorState } from '../../components/ui/Primitives';
import { apiClient } from '../../lib/api';
import { colors } from '@atp/ui-tokens';

const field = {
  padding: '10px 12px',
  borderRadius: 8,
  border: `1px solid ${colors.borderSubtle}`,
  backgroundColor: colors.bgElevated,
  color: colors.textPrimary,
} as const;

export default function ForgotPasswordPage() {
  const router = useRouter();
  const [step, setStep] = useState<'request' | 'reset'>('request');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [info, setInfo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function onRequest(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const res = await apiClient.forgotPassword(email);
      setInfo(res.data.message);
      setStep('reset');
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function onReset(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await apiClient.resetPassword({ email, code, newPassword });
      window.localStorage.removeItem('atp_access_token');
      window.localStorage.removeItem('atp_refresh_token');
      router.push('/login');
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <div style={{ maxWidth: 420, margin: '32px auto' }}>
      <Card title="Reset password" subtitle="We email a 6-digit code. Resetting signs you out on every device.">
        {error && <ErrorState message={error} />}
        {info && <div style={{ color: colors.textSecondary, marginBottom: 10, fontSize: '0.85rem' }}>{info}</div>}
        {step === 'request' ? (
          <form onSubmit={onRequest} style={{ display: 'grid', gap: 12 }}>
            <input type="email" required placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} style={field} />
            <button type="submit" style={{ ...field, border: 'none', backgroundColor: colors.brandPrimary, color: '#fff', fontWeight: 600, cursor: 'pointer' }}>
              Send reset code
            </button>
          </form>
        ) : (
          <form onSubmit={onReset} style={{ display: 'grid', gap: 12 }}>
            <input required inputMode="numeric" pattern="\d{6}" placeholder="6-digit code" value={code} onChange={(e) => setCode(e.target.value)} style={field} />
            <input type="password" required minLength={8} maxLength={72} placeholder="New password (min 8)" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} style={field} />
            <button type="submit" style={{ ...field, border: 'none', backgroundColor: colors.brandPrimary, color: '#fff', fontWeight: 600, cursor: 'pointer' }}>
              Set new password
            </button>
          </form>
        )}
        <div style={{ marginTop: 12, fontSize: '0.84rem' }}>
          <Link href="/login" style={{ color: colors.brandPrimary }}>Back to sign in</Link>
        </div>
      </Card>
    </div>
  );
}
