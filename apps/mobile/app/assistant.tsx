import React, { useCallback, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { AssistantConversationDto, AssistantMessageDto } from '@atp/types';
import { colors, radii, spacing, tints } from '@atp/ui-tokens';
import { mobileApiClient } from '../src/lib/secure-api';
import { MobileErrorBanner } from '../src/components/MobilePrimitives';
import { Button, Field, ListRow, Muted, Screen, Sheet, SignInGate, dateTime, useSession } from '../src/components/ui';

const QUICK_PROMPTS = [
  'What are the top high-conviction BUY and SELL setups right now?',
  'Explain NIFTY & BANKNIFTY market outlook from latest live prices',
  'Which Swing trades look strongest with CE/PE option strikes?',
  'How should I calculate stop-loss and position size for ₹1,00,000 capital?',
];

export default function AssistantScreen() {
  const signedIn = useSession();
  const [conversations, setConversations] = useState<AssistantConversationDto[]>([]);
  const [conversationId, setConversationId] = useState<string | undefined>(undefined);
  const [messages, setMessages] = useState<AssistantMessageDto[]>([]);
  const [input, setInput] = useState('');
  const [thinking, setThinking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showChats, setShowChats] = useState(false);
  const scroller = useRef<React.ElementRef<typeof ScrollView>>(null);

  const loadChats = useCallback(() => {
    mobileApiClient.listAssistantConversations().then((r) => setConversations(r.data)).catch(() => undefined);
  }, []);

  useFocusEffect(
    useCallback(() => {
      if (signedIn) loadChats();
    }, [signedIn, loadChats]),
  );

  async function send(text: string) {
    const prompt = text.trim();
    if (!prompt || thinking) return;
    setError(null);
    setThinking(true);
    setInput('');
    setMessages((all) => [...all, { id: `local-${Date.now()}`, role: 'user', content: prompt, citations: [], createdAt: new Date().toISOString() }]);
    try {
      const res = await mobileApiClient.sendAssistantMessage(prompt, conversationId);
      setConversationId(res.data.conversationId);
      setMessages((all) => [...all, res.data.reply]);
      loadChats();
    } catch (err) {
      setError((err as Error).message);
      setInput(prompt);
    } finally {
      setThinking(false);
    }
  }

  function newChat() {
    setConversationId(undefined);
    setMessages([]);
    setError(null);
    setShowChats(false);
  }

  if (!signedIn) {
    return (
      <Screen>
        <SignInGate signedIn={signedIn} what="the AI assistant">{null}</SignInGate>
      </Screen>
    );
  }

  return (
    <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={90}>
      <View style={styles.toolbar}>
        <Button small variant="secondary" icon="time-outline" label={`Chats (${conversations.length})`} onPress={() => setShowChats(true)} />
        <Button small variant="secondary" icon="add" label="New chat" onPress={newChat} />
      </View>
      <ScrollView
        ref={scroller}
        style={styles.flex}
        contentContainerStyle={styles.thread}
        onContentSizeChange={() => scroller.current?.scrollToEnd({ animated: true })}
        keyboardShouldPersistTaps="handled"
      >
        {messages.length === 0 && (
          <>
            <Muted>Ask about setups, F&O stocks or risk sizing. Answers are grounded in the app's setups and market snapshot.</Muted>
            {QUICK_PROMPTS.map((p) => (
              <Button key={p} small variant="secondary" label={p.length > 44 ? `${p.slice(0, 44)}…` : p} onPress={() => void send(p)} />
            ))}
          </>
        )}
        {messages.map((m) => (
          <View key={m.id} style={[styles.bubble, m.role === 'user' ? styles.mine : styles.theirs]}>
            <Text style={styles.who}>{m.role === 'user' ? 'You' : 'AI Assistant'}</Text>
            <Text style={styles.text} selectable>{m.content}</Text>
            {m.citations.map((c, i) => (
              <Muted key={i}>{c.source} · {new Date(c.timestamp).toLocaleTimeString()}</Muted>
            ))}
          </View>
        ))}
        {thinking && <Muted>AI Assistant is analysing...</Muted>}
        {error && <MobileErrorBanner message={error} />}
      </ScrollView>
      <View style={styles.composer}>
        <Field placeholder="Ask about RELIANCE, NIFTY, risk..." value={input} onChangeText={setInput} onSubmitEditing={() => void send(input)} returnKeyType="send" />
        <Button icon="send" label="Send" disabled={thinking || !input.trim()} onPress={() => void send(input)} />
      </View>
      <Sheet visible={showChats} title="Recent chats" onClose={() => setShowChats(false)}>
        {conversations.length === 0 && <Muted>No saved chats yet.</Muted>}
        {conversations.map((c) => (
          <ListRow
            key={c.id}
            title={c.title || c.messages?.[0]?.content || 'Conversation'}
            subtitle={dateTime(c.updatedAt)}
            onPress={() => {
              setConversationId(c.id);
              setMessages(c.messages ?? []);
              setError(null);
              setShowChats(false);
            }}
          />
        ))}
      </Sheet>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bgPrimary },
  flex: { flex: 1 },
  toolbar: { flexDirection: 'row', gap: spacing.sm, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm },
  thread: { padding: spacing.lg, gap: spacing.md },
  bubble: { maxWidth: '90%', padding: spacing.md, borderRadius: radii.lg, gap: 4 },
  mine: { alignSelf: 'flex-end', backgroundColor: tints.brand },
  theirs: { alignSelf: 'flex-start', backgroundColor: colors.bgSurface, borderWidth: 1, borderColor: colors.borderSubtle },
  who: { color: colors.textMuted, fontSize: 11, fontWeight: '800' },
  text: { color: colors.textPrimary, fontSize: 14, lineHeight: 20 },
  composer: { flexDirection: 'row', gap: spacing.sm, padding: spacing.md, alignItems: 'center', borderTopWidth: 1, borderTopColor: colors.borderSubtle },
});
