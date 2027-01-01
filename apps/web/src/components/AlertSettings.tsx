'use client';

import { useEffect, useState } from 'react';
import { AlertChannels } from './AlertChannels';
import { PushToggle } from './PushToggle';
import { Card } from './ui/Primitives';
import { apiClient } from '../lib/api';
import { playChime } from '../lib/chime';

/** Where alerts go and which are sent, as a set of cards. Used on Alerts and in Settings. */
export function AlertSettings({ onSent }: { onSent?: () => void }) {
  const [soundOn, setSoundOn] = useState(true);
  const [mutedAlerts, setMutedAlerts] = useState<string[] | null>(null);
  const [deviceNote, setDeviceNote] = useState<string | null>(null);

  useEffect(() => {
    apiClient
      .getPreferences()
      .then((r) => {
        setSoundOn(r.data.soundEnabled);
        setMutedAlerts(r.data.mutedAlerts);
      })
      .catch(() => {});
  }, []);

  function onCategoryChange(key: string, send: boolean) {
    const before = mutedAlerts ?? [];
    const next = send ? before.filter((k) => k !== key) : [...before, key];
    setMutedAlerts(next);
    apiClient.updatePreferences({ mutedAlerts: next }).catch(() => {
      setMutedAlerts(before);
      setDeviceNote('Could not save that switch.');
    });
  }

  function onSoundChange(on: boolean) {
    setSoundOn(on);
    apiClient.updatePreferences({ soundEnabled: on }).catch(() => {
      setSoundOn(!on);
      setDeviceNote('Could not save the sound setting.');
    });
  }

  return (
    <>
      <AlertChannels />
      <PushToggle />

      <Card title="Alert me when…" subtitle="Switches for Telegram and push. Recent alerts keeps everything.">
        <div style={{ display: 'grid', gap: 10, fontSize: '0.8125rem' }}>
          {([
            ['FILLS', 'A stop-loss, target or limit order is filled'],
            ['TRADES', 'Auto-trade buys something, or a holding needs checking'],
            ['SIGNALS', 'New ideas from setups, screeners and strategies'],
          ] as const).map(([key, label]) => (
            <label key={key} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <span>{label}</span>
              <input
                type="checkbox"
                disabled={mutedAlerts === null}
                checked={!mutedAlerts?.includes(key)}
                onChange={(e) => onCategoryChange(key, e.target.checked)}
              />
            </label>
          ))}
        </div>
      </Card>

      <Card title="On this device" subtitle="System notifications & sound">
        <div style={{ display: 'grid', gap: 10, fontSize: '0.8125rem' }}>
          <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span>Sound</span>
            <input type="checkbox" checked={soundOn} onChange={(e) => onSoundChange(e.target.checked)} />
          </label>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() => {
                if (typeof window !== 'undefined' && 'Notification' in window) {
                  void Notification.requestPermission().then((p) => setDeviceNote(`Browser notifications: ${p}`));
                } else {
                  setDeviceNote('Browser notifications not supported in this context.');
                }
              }}
              style={{ padding: '6px 12px', borderRadius: 6, border: '1px solid var(--border-subtle)', backgroundColor: 'var(--bg-elevated)', color: 'var(--text-primary)', fontSize: '0.8125rem' }}
            >
              Allow System Notifications
            </button>
            <button
              type="button"
              onClick={() => {
                if (soundOn) playChime();
                setDeviceNote(soundOn ? 'Test chime played.' : 'Sound is muted.');
              }}
              style={{ padding: '6px 12px', borderRadius: 6, border: '1px solid var(--border-subtle)', backgroundColor: 'transparent', color: 'var(--text-primary)', fontSize: '0.8125rem' }}
            >
              Test sound &amp; alert
            </button>
          </div>
          <button
            type="button"
            onClick={() =>
              void apiClient
                .sendTestAlert()
                .then(({ data }) => {
                  setDeviceNote(`Sent. It is in your recent alerts${data.telegramLinked ? ', on Telegram' : ''}${data.pushDevices ? ` and on ${data.pushDevices} phone(s)` : ''}.`);
                  onSent?.();
                })
                .catch((e) => setDeviceNote((e as Error).message))
            }
            style={{ padding: '6px 12px', borderRadius: 6, border: '1px solid var(--border-subtle)', backgroundColor: 'var(--bg-elevated)', color: 'var(--text-primary)', fontSize: '0.8125rem', justifySelf: 'start' }}
          >
            Send a test alert
          </button>
          {deviceNote && <div style={{ color: 'var(--text-secondary)', fontSize: '0.75rem' }}>{deviceNote}</div>}
        </div>
      </Card>
    </>
  );
}
