'use client';

import { useEffect, useRef, useState } from 'react';
import { Bot, MessageSquarePlus, Send, Sparkles, User } from 'lucide-react';
import { AssistantConversationDto, AssistantMessageDto } from '@atp/types';
import { colors } from '@atp/ui-tokens';
import { Card, ErrorState } from '../../components/ui/Primitives';
import { apiClient } from '../../lib/api';

const QUICK_PROMPTS = [
  'What are the top high-conviction BUY and SELL setups right now?',
  'Explain NIFTY & BANKNIFTY market outlook from latest live prices',
  'Which Swing trades look strongest with CE/PE option strikes?',
  'How should I calculate stop-loss and position size for ₹1,00,000 capital?',
];

export default function AssistantPage() {
  const [conversations, setConversations] = useState<AssistantConversationDto[]>([]);
  const [messages, setMessages] = useState<AssistantMessageDto[]>([]);
  const [input, setInput] = useState('');
  const [conversationId, setConversationId] = useState<string | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    apiClient
      .listAssistantConversations()
      .then((res) => setConversations(res.data))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  async function sendPrompt(text: string) {
    const prompt = text.trim();
    if (!prompt || loading) return;
    setError(null);
    setLoading(true);
    const userMsg: AssistantMessageDto = {
      id: `local-${Date.now()}`,
      role: 'user',
      content: prompt,
      citations: [],
      createdAt: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    try {
      const res = await apiClient.sendAssistantMessage(prompt, conversationId);
      setConversationId(res.data.conversationId);
      setMessages((prev) => [...prev, res.data.reply]);
      apiClient
        .listAssistantConversations()
        .then((c) => setConversations(c.data))
        .catch(() => undefined);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    void sendPrompt(input);
  }

  function startNewChat() {
    setConversationId(undefined);
    setMessages([]);
    setError(null);
  }

  function openConversation(conv: AssistantConversationDto) {
    setConversationId(conv.id);
    setMessages(conv.messages ?? []);
    setError(null);
  }

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(220px, 260px) 1fr', gap: 16, alignItems: 'start' }}>
      <Card title="Chats" subtitle="Recent sessions">
        <div style={{ display: 'grid', gap: 8 }}>
          <button
            type="button"
            onClick={startNewChat}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
              padding: '9px 12px',
              borderRadius: 8,
              border: 'none',
              backgroundColor: colors.brandPrimary,
              color: '#fff',
              fontWeight: 600,
              fontSize: '0.84rem',
              cursor: 'pointer',
            }}
          >
            <MessageSquarePlus size={15} />
            New Chat
          </button>

          {conversations.length === 0 ? (
            <div style={{ fontSize: '0.8rem', color: colors.textMuted, padding: '8px 2px' }}>
              No saved chats yet. Ask a question to start.
            </div>
          ) : (
            <div style={{ display: 'grid', gap: 6, maxHeight: 440, overflowY: 'auto' }}>
              {conversations.map((c) => {
                const active = c.id === conversationId;
                const preview = c.messages?.[0]?.content ?? 'Conversation';
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => openConversation(c)}
                    style={{
                      textAlign: 'left',
                      padding: '8px 10px',
                      borderRadius: 8,
                      border: `1px solid ${active ? colors.brandPrimary : colors.borderSubtle}`,
                      backgroundColor: active ? 'rgba(59, 130, 246, 0.16)' : colors.bgElevated,
                      color: colors.textPrimary,
                      fontSize: '0.8rem',
                      cursor: 'pointer',
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                    title={preview}
                  >
                    {preview}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </Card>

      <Card
        title="AI Market Assistant"
        subtitle="Grounded in validated setups, risk rules, and live market snapshots with source citations"
      >
        {error && <ErrorState message={error} />}

        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
            minHeight: 380,
            maxHeight: 520,
            overflowY: 'auto',
            padding: 12,
            marginBottom: 14,
            borderRadius: 10,
            backgroundColor: 'rgba(15, 23, 42, 0.55)',
            border: `1px solid ${colors.borderSubtle}`,
          }}
        >
          {messages.length === 0 ? (
            <div style={{ display: 'grid', gap: 14, margin: 'auto', maxWidth: 540, textAlign: 'center', padding: 16 }}>
              <div style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 8, color: '#60a5fa', fontWeight: 700 }}>
                <Sparkles size={18} />
                <span>Ask anything about setups, F&amp;O stocks, or risk sizing</span>
              </div>
              <div style={{ display: 'grid', gap: 8 }}>
                {QUICK_PROMPTS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => void sendPrompt(q)}
                    style={{
                      textAlign: 'left',
                      padding: '10px 12px',
                      borderRadius: 8,
                      border: `1px solid ${colors.borderSubtle}`,
                      backgroundColor: colors.bgElevated,
                      color: colors.textPrimary,
                      fontSize: '0.84rem',
                      cursor: 'pointer',
                    }}
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((m) => {
              const isUser = m.role === 'user';
              return (
                <div
                  key={m.id}
                  style={{
                    alignSelf: isUser ? 'flex-end' : 'flex-start',
                    maxWidth: '82%',
                    padding: '10px 14px',
                    borderRadius: 12,
                    backgroundColor: isUser ? 'rgba(59, 130, 246, 0.18)' : colors.bgElevated,
                    border: `1px solid ${isUser ? 'rgba(59, 130, 246, 0.4)' : colors.borderSubtle}`,
                    display: 'grid',
                    gap: 6,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.72rem', fontWeight: 700, color: isUser ? '#60a5fa' : colors.bullish }}>
                    {isUser ? <User size={13} /> : <Bot size={13} />}
                    <span>{isUser ? 'You' : 'AI Assistant'}</span>
                  </div>
                  <div style={{ whiteSpace: 'pre-wrap', fontSize: '0.88rem', lineHeight: 1.5 }}>{m.content}</div>
                  {m.citations.length > 0 && (
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 2 }}>
                      {m.citations.map((c, idx) => (
                        <span
                          key={idx}
                          style={{
                            fontSize: '0.7rem',
                            padding: '2px 7px',
                            borderRadius: 999,
                            backgroundColor: 'rgba(148, 163, 184, 0.14)',
                            color: colors.info,
                          }}
                        >
                          {c.source} · {new Date(c.timestamp).toLocaleTimeString()}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              );
            })
          )}
          {loading && (
            <div style={{ alignSelf: 'flex-start', fontSize: '0.82rem', color: colors.textSecondary, padding: '6px 10px' }}>
              AI Assistant is analyzing...
            </div>
          )}
          <div ref={bottomRef} />
        </div>

        <form onSubmit={onSubmit} style={{ display: 'flex', gap: 8 }}>
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask about RELIANCE, NIFTY, Swing setups, or risk sizing..."
            style={{
              flex: 1,
              padding: '11px 14px',
              borderRadius: 10,
              backgroundColor: colors.bgElevated,
              color: colors.textPrimary,
              border: `1px solid ${colors.borderSubtle}`,
              fontSize: '0.9rem',
            }}
          />
          <button
            type="submit"
            disabled={loading || !input.trim()}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              padding: '11px 18px',
              borderRadius: 10,
              border: 'none',
              backgroundColor: colors.brandPrimary,
              color: '#fff',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            <Send size={15} />
            {loading ? 'Thinking...' : 'Send'}
          </button>
        </form>
      </Card>
    </div>
  );
}
