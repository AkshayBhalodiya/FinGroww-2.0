'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { colors } from '@atp/ui-tokens';
import { Card, EmptyState, ErrorState, LoadingState } from '../../components/ui/Primitives';
import { apiClient } from '../../lib/api';

type TicketSummary = { id: string; subject: string; status: string; createdAt: string; updatedAt: string };
type TicketDetail = { id: string; subject: string; status: string; messages: Array<{ senderRole: string; body: string; createdAt: string }>; createdAt: string };

export default function SupportPage() {
  const [tickets, setTickets] = useState<TicketSummary[] | null>(null);
  const [selected, setSelected] = useState<TicketDetail | null>(null);
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    apiClient
      .listSupportTickets()
      .then((res) => setTickets(res.data))
      .catch((err) => setError((err as Error).message));
  }, []);

  useEffect(load, [load]);

  async function onCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!subject.trim() || !body.trim()) return;
    setWorking(true);
    setError(null);
    try {
      await apiClient.createSupportTicket(subject.trim(), body.trim());
      setSubject('');
      setBody('');
      load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setWorking(false);
    }
  }

  async function onSelect(id: string) {
    setError(null);
    try {
      const res = await apiClient.getSupportTicket(id);
      setSelected(res.data);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <div style={{ display: 'grid', gap: 20 }}>
      {error && <ErrorState message={error} />}

      <Card title="Support Desk" subtitle="Open a ticket for account, billing, or platform issues.">
        <form onSubmit={onCreate} style={{ display: 'grid', gap: 10, maxWidth: 560 }}>
          <input
            placeholder="Subject (min 3 chars)"
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            style={{ padding: 10, borderRadius: 8, backgroundColor: colors.bgElevated, color: colors.textPrimary, border: `1px solid ${colors.borderSubtle}` }}
          />
          <textarea
            rows={4}
            placeholder="Describe your issue..."
            value={body}
            onChange={(e) => setBody(e.target.value)}
            style={{ padding: 10, borderRadius: 8, backgroundColor: colors.bgElevated, color: colors.textPrimary, border: `1px solid ${colors.borderSubtle}` }}
          />
          <button
            type="submit"
            disabled={working || subject.trim().length < 3 || !body.trim()}
            style={{ padding: '9px 16px', borderRadius: 8, border: 'none', backgroundColor: colors.brandPrimary, color: '#fff', fontWeight: 500, justifySelf: 'start', cursor: 'pointer' }}
          >
            {working ? 'Submitting...' : 'Submit ticket'}
          </button>
        </form>
      </Card>

      <Card title="My tickets" subtitle="Click a ticket to view staff replies.">
        {!tickets ? (
          <LoadingState label="Loading tickets..." />
        ) : tickets.length === 0 ? (
          <EmptyState title="No tickets yet" description="Submit a ticket above if you need help." />
        ) : (
          <div style={{ display: 'grid', gap: 8 }}>
            {tickets.map((t) => (
              <button
                key={t.id}
                onClick={() => void onSelect(t.id)}
                style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 12px', borderRadius: 8, backgroundColor: colors.bgElevated, color: colors.textPrimary, border: `1px solid ${colors.borderSubtle}`, cursor: 'pointer', textAlign: 'left' }}
              >
                <strong>{t.subject}</strong>
                <span style={{ fontSize: '0.8rem', color: colors.textSecondary }}>{t.status} · {new Date(t.updatedAt).toLocaleString()}</span>
              </button>
            ))}
          </div>
        )}
      </Card>

      {selected && (
        <Card title={selected.subject} subtitle={`Status: ${selected.status}`}>
          <div style={{ display: 'grid', gap: 10 }}>
            {selected.messages.map((m, idx) => (
              <div key={idx} style={{ padding: 10, borderRadius: 8, backgroundColor: colors.bgElevated }}>
                <div style={{ fontSize: '0.76rem', color: colors.textMuted, marginBottom: 4 }}>
                  {m.senderRole} · {new Date(m.createdAt).toLocaleString()}
                </div>
                <div style={{ whiteSpace: 'pre-wrap', fontSize: '0.9rem' }}>{m.body}</div>
              </div>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}
