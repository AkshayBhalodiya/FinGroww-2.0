import { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { mobileApiClient } from '../src/lib/secure-api';
import { MobileErrorBanner } from '../src/components/MobilePrimitives';
import { Button, Card, Field, Muted, Notice, Row2, Screen, SignInGate, Toggle, useAction, useSession } from '../src/components/ui';

type Flag = { key: string; enabled: boolean };
type Ticket = { id: string; subject: string; status: string };

export default function AdminScreen() {
  const signedIn = useSession();
  const { busy, error, message, run, setError } = useAction();
  const [flags, setFlags] = useState<Flag[]>([]);
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [replies, setReplies] = useState<Record<string, string>>({});
  const [approvalId, setApprovalId] = useState('');
  const [reason, setReason] = useState('');

  const load = useCallback(async () => {
    await mobileApiClient.listFeatureFlags().then((r) => setFlags(r.data)).catch((err) => setError((err as Error).message));
    await mobileApiClient.adminListSupportTickets().then((r) => setTickets(r.data)).catch(() => setTickets([]));
  }, [setError]);

  useFocusEffect(
    useCallback(() => {
      if (signedIn) void load();
    }, [signedIn, load]),
  );

  return (
    <Screen onRefresh={signedIn ? load : undefined}>
      <SignInGate signedIn={signedIn} what="admin tools">
        {error && <MobileErrorBanner message={error} />}
        {message && <Notice tone="success">{message}</Notice>}
        <Card title="Feature flags" subtitle="Changing a flag needs the SUPER_ADMIN role.">
          {flags.length === 0 && <Muted>No flags configured.</Muted>}
          {flags.map((f) => (
            <Toggle
              key={f.key}
              label={f.key}
              value={f.enabled}
              onChange={(on) => void run(async () => {
                const r = (await mobileApiClient.setFeatureFlag(f.key, on)).data;
                setFlags((all) => all.map((x) => (x.key === f.key ? { ...x, enabled: r.enabled } : x)));
                return `${f.key} is now ${r.enabled ? 'ON' : 'OFF'}.`;
              })}
            />
          ))}
        </Card>
        <Card title="Support desk (staff)">
          {tickets.length === 0 && <Muted>No tickets, or your role cannot see them.</Muted>}
          {tickets.map((t) => (
            <Card key={t.id} title={t.subject} subtitle={t.status}>
              <Field placeholder="Write staff reply..." value={replies[t.id] ?? ''} onChangeText={(v) => setReplies((all) => ({ ...all, [t.id]: v }))} multiline />
              <Button
                small label="Reply" disabled={busy || !replies[t.id]?.trim()}
                onPress={() => void run(async () => {
                  await mobileApiClient.adminReplySupportTicket(t.id, replies[t.id].trim());
                  setReplies((all) => ({ ...all, [t.id]: '' }));
                  await load();
                  return 'Reply sent.';
                })}
              />
            </Card>
          ))}
        </Card>
        <Card title="Two-person approvals" subtitle="Must be a different SUPER_ADMIN than the proposer.">
          <Field label="Approval ID" value={approvalId} onChangeText={setApprovalId} autoCapitalize="none" />
          <Field label="Rejection reason (min 3)" value={reason} onChangeText={setReason} />
          <Row2>
            <Button flex label="Approve" disabled={busy || !approvalId.trim()} onPress={() => void run(async () => {
              await mobileApiClient.approveRequest(approvalId.trim());
              setApprovalId('');
              return 'Approved.';
            })} />
            <Button flex variant="sell" label="Reject" disabled={busy || !approvalId.trim() || reason.trim().length < 3} onPress={() => void run(async () => {
              await mobileApiClient.rejectRequest(approvalId.trim(), reason.trim());
              setApprovalId('');
              setReason('');
              return 'Rejected.';
            })} />
          </Row2>
        </Card>
      </SignInGate>
    </Screen>
  );
}
