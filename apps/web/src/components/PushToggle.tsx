'use client';

import React, { useEffect, useState } from 'react';
import { apiClient } from '../lib/api';
import { Card } from './ui/Primitives';

const supported = () => typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window;

function keyBytes(base64Url: string): Uint8Array<ArrayBuffer> {
  const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(base64Url.length / 4) * 4, '=');
  return Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
}

/** Turns notifications on for this browser. */
export function PushToggle() {
  const [publicKey, setPublicKey] = useState<string | null>(null);
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    if (!supported()) {
      setNote('This browser cannot show notifications. On iPhone, add the app to the home screen first.');
      return;
    }
    void (async () => {
      try {
        const res = await apiClient.getPushPublicKey();
        setPublicKey(res.data.publicKey);
        if (!res.data.publicKey) setNote('Notifications are not set up on the server yet.');
        const registration = await navigator.serviceWorker.getRegistration();
        setOn(Boolean(await registration?.pushManager.getSubscription()));
      } catch (err) {
        setNote((err as Error).message);
      }
    })();
  }, []);

  async function toggle() {
    if (!publicKey) return;
    setBusy(true);
    setNote(null);
    try {
      const registration = (await navigator.serviceWorker.getRegistration()) ?? (await navigator.serviceWorker.register('/sw.js'));
      await navigator.serviceWorker.ready;
      const current = await registration.pushManager.getSubscription();
      if (on && current) {
        await apiClient.unsubscribePush(current.endpoint);
        await current.unsubscribe();
        setOn(false);
      } else {
        if ((await Notification.requestPermission()) !== 'granted') {
          setNote('Notifications are blocked. Allow them in the browser settings for this site.');
          return;
        }
        const subscription =
          current ??
          (await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) }));
        const json = subscription.toJSON();
        await apiClient.subscribePush({
          endpoint: subscription.endpoint,
          keys: { p256dh: json.keys?.p256dh ?? '', auth: json.keys?.auth ?? '' },
        });
        setOn(true);
      }
    } catch (err) {
      setNote((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title="Notifications on this device" subtitle="Get price alerts and setup updates even when the app is closed">
      <button
        type="button"
        onClick={() => void toggle()}
        disabled={!publicKey || busy}
        style={{ padding: '8px 14px', borderRadius: 8, border: '1px solid var(--border-strong)', background: 'var(--bg-elevated)', color: 'var(--text-primary)', fontWeight: 600, cursor: 'pointer' }}
      >
        {busy ? 'Please wait…' : on ? 'Turn off' : 'Turn on'}
      </button>
      {note && <div style={{ marginTop: 8, fontSize: '0.8125rem', color: 'var(--text-secondary)' }}>{note}</div>}
    </Card>
  );
}
