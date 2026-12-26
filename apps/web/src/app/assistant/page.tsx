'use client';

import { useState } from 'react';
import { AssistantMessageDto } from '@atp/types';
import { colors } from '@atp/ui-tokens';
import { Card, ErrorState } from '../../components/ui/Primitives';
import { apiClient } from '../../lib/api';

export default function AssistantPage() {
  const [messages, setMessages] = useState<AssistantMessageDto[]>([]);
  const [input, setInput] = useState('');
  const [conversationId, setConversationId] = useState<string | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function onSend(e: React.FormEvent) {
    e.preventDefault();
    if (!input.trim()) return;
    setError(null);
    setLoading(true);
    const userMsg: AssistantMessageDto = {
      id: `local-${Date.now()}`,
      role: 'user',
      content: input,
      citations: [],
      createdAt: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, userMsg]);
    const prompt = input;
    setInput('');
    try {
      const res = await apiClient.sendAssistantMessage(prompt, conversationId);
      setConversationId(res.data.conversationId);
      setMessages((prev) => [...prev, res.data.reply]);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <Card
      title="AI Market Assistant"
      subtitle="Grounded strictly in validated internal setups and market snapshots with source citations"
    >
      {error && <ErrorState message={error} />}
      <div style={{ display: 'grid', gap: 12, marginBottom: 16 }}>
        {messages.map((m) => (
          <div
            key={m.id}
            style={{
              padding: 12,
              borderRadius: 10,
              backgroundColor: m.role === 'user' ? colors.bgElevated : colors.bgPrimary,
              border: `1px solid ${colors.borderSubtle}`,
            }}
          >
            <div style={{ fontSize: '0.75rem', color: colors.textSecondary, marginBottom: 4 }}>
              {m.role === 'user' ? 'You' : 'AI Assistant'}
            </div>
            <div>{m.content}</div>
            {m.citations.length > 0 && (
              <div style={{ marginTop: 8, fontSize: '0.75rem', color: colors.info }}>
                Sources: {m.citations.map((c) => `${c.source} (${new Date(c.timestamp).toLocaleTimeString()})`).join(' • ')}
              </div>
            )}
          </div>
        ))}
      </div>

      <form onSubmit={onSend} style={{ display: 'flex', gap: 8 }}>
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask about RELIANCE, NIFTY, or active setups..."
          style={{ flex: 1, padding: 10, borderRadius: 8, backgroundColor: colors.bgElevated, color: colors.textPrimary, border: `1px solid ${colors.borderSubtle}` }}
        />
        <button type="submit" disabled={loading} style={{ padding: '10px 16px', borderRadius: 8, border: 'none', backgroundColor: colors.brandPrimary, color: '#fff', fontWeight: 600 }}>
          {loading ? 'Thinking...' : 'Ask'}
        </button>
      </form>
    </Card>
  );
}
