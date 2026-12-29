import { useCallback, useState } from 'react';
import { Linking } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { ChannelStatusDto } from '@atp/types';
import { enablePush } from '../lib/push';
import { mobileApiClient } from '../lib/secure-api';
import { Button, Card, Muted, Notice, Toggle, useAction } from './ui';

export function AlertChannels() {
  const { busy, error, message, run, setError } = useAction();
  const [status, setStatus] = useState<ChannelStatusDto | null>(null);

  const load = useCallback(async () => {
    try {
      setStatus((await mobileApiClient.getChannelStatus()).data);
    } catch (err) {
      setError((err as Error).message);
    }
  }, [setError]);

  // Reloaded on focus, so returning from Telegram shows the linked state.
  useFocusEffect(useCallback(() => void load(), [load]));

  const act = (action: () => Promise<string | void>) =>
    void run(async () => {
      const done = await action();
      await load();
      return done;
    });

  return (
    <Card title="Alerts on your phone" subtitle="Price alerts, paper trade entries and exits, and the daily summaries.">
      {error && <Notice tone="error">{error}</Notice>}
      {message && <Notice tone="success">{message}</Notice>}
      <Button label="Enable push on this phone" disabled={busy} onPress={() => act(enablePush)} />
      {status && (
        <>
          {!status.telegramAvailable ? (
            <Muted>Telegram alerts are not set up on this server yet.</Muted>
          ) : status.telegramLinked ? (
            <Button variant="secondary" label="Disconnect Telegram" disabled={busy} onPress={() => act(async () => { await mobileApiClient.unlinkTelegram(); })} />
          ) : (
            <Button
              variant="secondary" label="Connect Telegram" disabled={busy}
              onPress={() => act(async () => {
                await Linking.openURL((await mobileApiClient.createTelegramLink()).data.url);
                return 'Press Start in Telegram, then come back here.';
              })}
            />
          )}
          <Toggle label="Daily summaries" hint="9:00 and 3:45 PM IST on trading days" value={status.morningBriefing} onChange={(v) => act(async () => { await mobileApiClient.setMorningBriefing(v); })} />
          <Muted>Phones registered for push: {status.pushDevices}</Muted>
        </>
      )}
    </Card>
  );
}
