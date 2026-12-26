'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { colors } from '@atp/ui-tokens';
import { Card, EmptyState, ErrorState, LoadingState } from '../../components/ui/Primitives';
import { apiClient } from '../../lib/api';

type Flag = { key: string; enabled: boolean };
type Ticket = { id: string; subject: string; status: string; createdAt: string; updatedAt: string };

export default function AdminPage() {
  const [flags, setFlags] = useState<Flag[] | null>(null);
  const [tickets, setTickets] = useState<Ticket[] | null>(null);
  const [replyText, setReplyText] = useState<Record<string, string>>({});
  const [approvalId, setApprovalId] = useState('');
  const [rejectReason, setRejectReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const load = useCallback(() => {
    apiClient
      .listFeatureFlags()
      .then((res) => setFlags(res.data))
      .catch((err) => setError((err as Error).message));
    apiClient
      .adminListSupportTickets()
      .then((res) => setTickets(res.data))
      .catch(() => setTickets([]));
  }, []);

  useEffect(load, [load]);

  async function toggleFlag(flag: Flag) {
    setError(null);
    setInfo(null);
    try {
      const res = await apiClient.setFeatureFlag(flag.key, !flag.enabled);
      setFlags((prev) => prev?.map((f) => (f.key === flag.key ? { ...f, enabled: res.data.enabled } : f)) ?? null);
      setInfo(`Updated flag "${flag.key}" to ${res.data.enabled ? 'ON' : 'OFF'}.`);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function replyTicket(id: string) {
    const body = replyText[id]?.trim();
    if (!body) return;
    setError(null);
    setInfo(null);
    try {
      await apiClient.adminReplySupportTicket(id, body);
      setReplyText((prev) => ({ ...prev, [id]: '' }));
      setInfo('Reply sent.');
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <div style={{ display: 'grid', gap: 20 }}>
      {error && <ErrorState message={error} />}
      {info && <div style={{ padding: 12, borderRadius: 8, backgroundColor: 'rgba(45, 212, 160, 0.14)', color: colors.bullish }}>{info}</div>}

      <Card title="Feature Flags" subtitle="Public flag states (toggling requires SUPER_ADMIN role).">
        {!flags ? (
          <LoadingState label="Loading feature flags..." />
        ) : flags.length === 0 ? (
          <EmptyState title="No feature flags" description="No flags configured yet." />
        ) : (
          <div style={{ display: 'grid', gap: 8 }}>
            {flags.map((f) => (
              <div key={f.key} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 12px', borderRadius: 8, backgroundColor: colors.bgElevated }}>
                <strong>{f.key}</strong>
                <button
                  onClick={() => void toggleFlag(f)}
                  style={{ padding: '6px 12px', borderRadius: 6, border: 'none', backgroundColor: f.enabled ? colors.bullish : colors.borderSubtle, color: '#fff', fontWeight: 600, cursor: 'pointer' }}
                >
                  {f.enabled ? 'ENABLED' : 'DISABLED'}
                </button>
              </div>
            ))}
          </div>
        )}
      </Card>

      <Card title="Support Desk (Staff)" subtitle="View and reply to user support tickets (requires SUPPORT, ADMIN, or SUPER_ADMIN).">
        {!tickets ? (
          <LoadingState label="Loading support desk..." />
        ) : tickets.length === 0 ? (
          <EmptyState title="No tickets" description="No tickets available or staff role required." />
        ) : (
          <div style={{ display: 'grid', gap: 10 }}>
            {tickets.map((t) => (
              <div key={t.id} style={{ display: 'grid', gap: 8, padding: 12, borderRadius: 8, backgroundColor: colors.bgElevated }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}>
                  <strong>{t.subject}</strong>
                  <span style={{ fontSize: '0.8rem', color: colors.textSecondary }}>{t.status}</span>
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <input
                    placeholder="Write staff reply..."
                    value={replyText[t.id] ?? ''}
                    onChange={(e) => setReplyText((prev) => ({ ...prev, [t.id]: e.target.value }))}
                    style={{ flex: 1, padding: 8, borderRadius: 6, backgroundColor: colors.bgPrimary, color: colors.textPrimary, border: `1px solid ${colors.borderSubtle}` }}
                  />
                  <button
                    onClick={() => void replyTicket(t.id)}
                    style={{ padding: '8px 14px', borderRadius: 6, border: 'none', backgroundColor: colors.brandPrimary, color: '#fff', fontWeight: 600, cursor: 'pointer' }}
                  >
                    Reply
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      <Card title="Two-Person Approvals (Super Admin)" subtitle="Approve or reject a pending approval request by ID (must be a different SUPER_ADMIN than the proposer).">
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <input
            placeholder="Approval ID"
            value={approvalId}
            onChange={(e) => setApprovalId(e.target.value)}
            style={{ padding: 8, borderRadius: 6, backgroundColor: colors.bgElevated, color: colors.textPrimary, border: `1px solid ${colors.borderSubtle}` }}
          />
          <button
            disabled={!approvalId.trim()}
            onClick={() => void (async () => {
              setError(null);
              setInfo(null);
              try {
                await apiClient.approveRequest(approvalId.trim());
                setInfo(`Approved ${approvalId.trim()}.`);
                setApprovalId('');
              } catch (err) {
                setError((err as Error).message);
              }
            })()}
            style={{ padding: '8px 14px', borderRadius: 6, border: 'none', backgroundColor: colors.bullish, color: '#fff', fontWeight: 600, cursor: 'pointer' }}
          >
            Approve
          </button>
          <input
            placeholder="Rejection reason (min 3 chars)"
            value={rejectReason}
            onChange={(e) => setRejectReason(e.target.value)}
            style={{ padding: 8, borderRadius: 6, backgroundColor: colors.bgElevated, color: colors.textPrimary, border: `1px solid ${colors.borderSubtle}` }}
          />
          <button
            disabled={!approvalId.trim() || rejectReason.trim().length < 3}
            onClick={() => void (async () => {
              setError(null);
              setInfo(null);
              try {
                await apiClient.rejectRequest(approvalId.trim(), rejectReason.trim());
                setInfo(`Rejected ${approvalId.trim()}.`);
                setApprovalId('');
                setRejectReason('');
              } catch (err) {
                setError((err as Error).message);
              }
            })()}
            style={{ padding: '8px 14px', borderRadius: 6, border: 'none', backgroundColor: colors.bearish, color: '#fff', fontWeight: 600, cursor: 'pointer' }}
          >
            Reject
          </button>
        </div>
      </Card>
    </div>
  );
}
