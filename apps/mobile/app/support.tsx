import { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { mobileApiClient } from '../src/lib/secure-api';
import { MobileEmptyState, MobileErrorBanner, MobileLoader } from '../src/components/MobilePrimitives';
import { Button, Card, Field, ListRow, Muted, Notice, Screen, Sheet, SignInGate, Strong, dateTime, useAction, useSession } from '../src/components/ui';

type Summary = { id: string; subject: string; status: string; updatedAt: string };
type Detail = { subject: string; status: string; messages: Array<{ senderRole: string; body: string; createdAt: string }> };

export default function SupportScreen() {
  const signedIn = useSession();
  const { busy, error, message, run, setError } = useAction();
  const [tickets, setTickets] = useState<Summary[] | null>(null);
  const [selected, setSelected] = useState<Detail | null>(null);
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');

  const load = useCallback(async () => {
    try {
      setTickets((await mobileApiClient.listSupportTickets()).data);
    } catch (err) {
      setTickets([]);
      setError((err as Error).message);
    }
  }, [setError]);

  useFocusEffect(
    useCallback(() => {
      if (signedIn) void load();
    }, [signedIn, load]),
  );

  return (
    <Screen onRefresh={signedIn ? load : undefined}>
      <SignInGate signedIn={signedIn} what="support">
        {error && <MobileErrorBanner message={error} />}
        {message && <Notice tone="success">{message}</Notice>}
        <Card title="Open a ticket" subtitle="Account, billing or platform issues.">
          <Field label="Subject (min 3 characters)" value={subject} onChangeText={setSubject} />
          <Field label="Describe your issue" value={body} onChangeText={setBody} multiline />
          <Button
            label="Submit ticket"
            disabled={busy || subject.trim().length < 3 || !body.trim()}
            onPress={() => void run(async () => {
              await mobileApiClient.createSupportTicket(subject.trim(), body.trim());
              setSubject('');
              setBody('');
              await load();
              return 'Ticket submitted.';
            })}
          />
        </Card>
        {tickets === null ? (
          <MobileLoader label="Loading tickets..." />
        ) : tickets.length === 0 ? (
          <MobileEmptyState title="No tickets yet" description="Submit a ticket above if you need help." />
        ) : (
          <Card title="My tickets" subtitle="Tap a ticket to see staff replies.">
            {tickets.map((t) => (
              <ListRow
                key={t.id}
                title={t.subject}
                subtitle={`${t.status} · ${dateTime(t.updatedAt)}`}
                onPress={() => void run(async () => { setSelected((await mobileApiClient.getSupportTicket(t.id)).data); })}
              />
            ))}
          </Card>
        )}
      </SignInGate>
      <Sheet visible={selected !== null} title={selected?.subject ?? ''} onClose={() => setSelected(null)}>
        <Muted>Status: {selected?.status}</Muted>
        {selected?.messages.map((m, i) => (
          <Card key={i}>
            <Muted>{m.senderRole} · {dateTime(m.createdAt)}</Muted>
            <Strong>{m.body}</Strong>
          </Card>
        ))}
        <Button variant="secondary" label="Close" onPress={() => setSelected(null)} />
      </Sheet>
    </Screen>
  );
}
