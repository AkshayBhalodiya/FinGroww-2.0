'use client';

import { useEffect, useState } from 'react';
import { AdvancedAlertRuleItem, AlertConditionType, AlertRuleItem, NotificationItem } from '@atp/types';
import { colors } from '@atp/ui-tokens';
import { Card, ErrorState, LoadingState } from '../../components/ui/Primitives';
import { AlertChannels } from '../../components/AlertChannels';
import { PushToggle } from '../../components/PushToggle';
import { apiClient } from '../../lib/api';
import { playChime } from '../../lib/chime';

const describe = (condition: string) => (condition === 'PRICE_ABOVE' ? 'above' : condition === 'PRICE_BELOW' ? 'below' : condition);

export default function AlertsPage() {
  const [alerts, setAlerts] = useState<AlertRuleItem[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [symbol, setSymbol] = useState('RELIANCE');
  const [targetValue, setTargetValue] = useState(1320);
  const [conditionType, setConditionType] = useState<AlertConditionType>(AlertConditionType.PRICE_ABOVE);
  const [advanced, setAdvanced] = useState<AdvancedAlertRuleItem[]>([]);
  const [advSymbol, setAdvSymbol] = useState('NIFTY');
  const [advLogic, setAdvLogic] = useState<'AND' | 'OR'>('OR');
  const [advAbove, setAdvAbove] = useState(25000);
  const [advBelow, setAdvBelow] = useState(24000);
  const [advCooldown, setAdvCooldown] = useState(60);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [soundOn, setSoundOn] = useState(true);
  const [mutedAlerts, setMutedAlerts] = useState<string[] | null>(null);
  const [deviceNote, setDeviceNote] = useState<string | null>(null);

  function load() {
    setLoading(true);
    Promise.all([apiClient.listAlerts(), apiClient.listNotifications(), apiClient.listAdvancedAlerts()])
      .then(([a, n, adv]) => {
        setAlerts(a.data);
        setAdvanced(adv.data);
        setNotifications(n.data);
      })
      .catch((err) => setError((err as Error).message))
      .finally(() => setLoading(false));
  }

  useEffect(() => {
    load();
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

  async function onCreate(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await apiClient.createAlert({ symbol, conditionType, targetValue });
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function onCreateAdvanced(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await apiClient.createAdvancedAlert({
        symbol: advSymbol,
        logic: advLogic,
        cooldownMinutes: advCooldown,
        conditions: [
          { conditionType: 'PRICE_ABOVE', targetValue: advAbove },
          { conditionType: 'PRICE_BELOW', targetValue: advBelow },
        ],
      });
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  const fieldStyle = { padding: 8, borderRadius: 6, backgroundColor: colors.bgElevated, color: colors.textPrimary, border: `1px solid ${colors.borderSubtle}` };

  return (
    <div style={{ display: 'grid', gap: 20 }}>
      <div>
        <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginBottom: 4 }}>Home &rsaquo; Alerts</div>
        <h1 style={{ margin: 0, fontSize: '1.75rem', fontWeight: 500 }}>Alerts</h1>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 16 }}>
        <AlertChannels />
        <PushToggle />

        <Card title="Alert me when…" subtitle="Switches for Telegram and push. The list below keeps everything.">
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
                    setDeviceNote(`Sent. It is in the list below${data.telegramLinked ? ', on Telegram' : ''}${data.pushDevices ? ` and on ${data.pushDevices} phone(s)` : ''}.`);
                    load();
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
      </div>

      <Card title="Price Alerts" subtitle="Create price-cross alerts and manage active rules">
        {error && <ErrorState message={error} />}
        <form onSubmit={onCreate} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 16 }}>
          <input value={symbol} onChange={(e) => setSymbol(e.target.value)} placeholder="Symbol" style={{ padding: 8, borderRadius: 6, backgroundColor: colors.bgElevated, color: colors.textPrimary, border: `1px solid ${colors.borderSubtle}` }} />
          <select value={conditionType} onChange={(e) => setConditionType(e.target.value as AlertConditionType)} style={{ padding: 8, borderRadius: 6, backgroundColor: colors.bgElevated, color: colors.textPrimary, border: `1px solid ${colors.borderSubtle}` }}>
            <option value={AlertConditionType.PRICE_ABOVE}>Price goes above</option>
            <option value={AlertConditionType.PRICE_BELOW}>Price goes below</option>
          </select>
          <input type="number" value={targetValue} onChange={(e) => setTargetValue(Number(e.target.value))} style={{ padding: 8, borderRadius: 6, backgroundColor: colors.bgElevated, color: colors.textPrimary, border: `1px solid ${colors.borderSubtle}` }} />
          <button type="submit" style={{ padding: '8px 14px', borderRadius: 6, border: 'none', backgroundColor: colors.brandPrimary, color: '#fff', fontWeight: 600 }}>
            Arm Alert
          </button>
        </form>
        {loading && <LoadingState label="Loading alerts..." />}
        <div style={{ display: 'grid', gap: 8 }}>
          {alerts.map((a) => (
            <div key={a.id} style={{ padding: 10, borderRadius: 8, backgroundColor: colors.bgElevated, display: 'flex', justifyContent: 'space-between' }}>
              <span>{a.symbol} • {describe(a.conditionType)} ₹{a.targetValue}</span>
              <button onClick={() => apiClient.deleteAlert(a.id).then(load)} style={{ background: 'none', border: 'none', color: colors.bearish, cursor: 'pointer' }}>
                Delete
              </button>
            </div>
          ))}
        </div>
      </Card>

      <Card title="Advanced Alerts" subtitle="Combine a price-above and price-below level with AND / OR logic and a cooldown so you are not spammed">
        <form onSubmit={onCreateAdvanced} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 16, alignItems: 'center' }}>
          <input value={advSymbol} onChange={(e) => setAdvSymbol(e.target.value)} placeholder="Symbol" style={fieldStyle} />
          <span>Above</span>
          <input type="number" value={advAbove} onChange={(e) => setAdvAbove(Number(e.target.value))} style={fieldStyle} />
          <select value={advLogic} onChange={(e) => setAdvLogic(e.target.value as 'AND' | 'OR')} style={fieldStyle}>
            <option value="OR">OR</option>
            <option value="AND">AND</option>
          </select>
          <span>Below</span>
          <input type="number" value={advBelow} onChange={(e) => setAdvBelow(Number(e.target.value))} style={fieldStyle} />
          <span>Cooldown (min)</span>
          <input type="number" min={0} max={1440} value={advCooldown} onChange={(e) => setAdvCooldown(Number(e.target.value))} style={{ ...fieldStyle, width: 90 }} />
          <button type="submit" style={{ padding: '8px 14px', borderRadius: 6, border: 'none', backgroundColor: colors.brandPrimary, color: '#fff', fontWeight: 600 }}>
            Arm Advanced Alert
          </button>
        </form>
        <div style={{ display: 'grid', gap: 8 }}>
          {advanced.map((a) => (
            <div key={a.id} style={{ padding: 10, borderRadius: 8, backgroundColor: colors.bgElevated, display: 'flex', justifyContent: 'space-between' }}>
              <span>
                {a.symbol} • {a.conditions.map((c) => `${describe(c.conditionType)} ₹${c.targetValue}`).join(` ${a.logic} `)} • cooldown {a.cooldownMinutes}m
              </span>
              <button onClick={() => apiClient.deleteAlert(a.id).then(load)} style={{ background: 'none', border: 'none', color: colors.bearish, cursor: 'pointer' }}>
                Delete
              </button>
            </div>
          ))}
        </div>
      </Card>

      <Card title="Recent alerts" subtitle="Newest first">
        {!loading && notifications.length === 0 && <div style={{ color: colors.textSecondary, fontSize: '0.8125rem' }}>No alerts yet.</div>}
        {notifications.map((n) => (
          <div key={n.id} style={{ padding: 10, borderBottom: `1px solid ${colors.borderSubtle}`, display: 'flex', justifyContent: 'space-between' }}>
            <div>
              <strong>{n.title}</strong> — <span style={{ color: colors.textSecondary }}>{n.message}</span>
              <div style={{ color: 'var(--text-muted)', fontSize: '0.75rem' }}>
                {new Date(n.createdAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}
              </div>
            </div>
            {!n.read && (
              <button onClick={() => apiClient.markNotificationRead(n.id).then(() => { window.dispatchEvent(new Event('atp:notifications-changed')); return load(); })} style={{ background: 'none', border: 'none', color: colors.brandPrimary, cursor: 'pointer' }}>
                Mark Read
              </button>
            )}
          </div>
        ))}
      </Card>
    </div>
  );
}
