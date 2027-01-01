import { Types } from 'mongoose';
import { MessagingService } from './messaging.service';
import { briefingDue, formatBriefing, inQuietHours } from './messaging.rules';
import { sendExpoPush } from './expo-push';

/** 2026-12-28 is a Monday; IST is UTC+05:30. */
const ist = (time: string, date = '2026-12-28') => new Date(`${date}T${time}:00+05:30`);

describe('quiet hours', () => {
  it('handles ranges that cross midnight', () => {
    expect(inQuietHours(ist('23:00'), '22:00', '07:00')).toBe(true);
    expect(inQuietHours(ist('06:59'), '22:00', '07:00')).toBe(true);
    expect(inQuietHours(ist('12:00'), '22:00', '07:00')).toBe(false);
    expect(inQuietHours(ist('12:00'))).toBe(false);
  });
});

describe('morning briefing timing', () => {
  it('is due once, from 9:00 IST until the close, on trading days only', () => {
    expect(briefingDue(ist('08:59'))).toBe(false);
    expect(briefingDue(ist('09:00'))).toBe(true);
    expect(briefingDue(ist('09:00'), '2026-12-28')).toBe(false);
    expect(briefingDue(ist('16:00'))).toBe(false);
    expect(briefingDue(ist('09:30', '2026-12-27'))).toBe(false); // Sunday
    expect(briefingDue(ist('09:30', '2026-12-25'))).toBe(false); // Christmas
  });
});

describe('formatBriefing', () => {
  it('says plainly when there is nothing to report', () => {
    const text = formatBriefing({ date: '2026-12-28', mood: 'UNKNOWN', moodReason: 'Waiting for market data', setups: [], positions: [], activeAlerts: 0 });
    expect(text).toContain('No live scanner setups yet');
    expect(text).toContain('No open paper positions');
  });
});

describe('sendExpoPush', () => {
  it('returns the tokens Expo reports as gone', async () => {
    const post = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ data: [{ status: 'ok' }, { status: 'error', details: { error: 'DeviceNotRegistered' } }] }),
    });
    await expect(sendExpoPush(['a', 'b'], 'Title', 'Body', post as unknown as typeof fetch)).resolves.toEqual(['b']);
    expect(JSON.parse(post.mock.calls[0][1].body)).toEqual([
      { to: 'a', title: 'Title', body: 'Body', sound: 'default' },
      { to: 'b', title: 'Title', body: 'Body', sound: 'default' },
    ]);
  });
});

describe('test alert', () => {
  it('stores it in the alert list and sends it to the linked devices', async () => {
    const userId = new Types.ObjectId();
    const channel = { telegramChatId: undefined, pushTokens: [], morningBriefing: false };
    const channels = { findOne: jest.fn().mockResolvedValue(channel), findOneAndUpdate: jest.fn().mockResolvedValue(channel) };
    const notifications = { create: jest.fn().mockResolvedValue({}) };
    const service = new MessagingService(channels as never, { findOne: jest.fn().mockResolvedValue(null) } as never, notifications as never);

    const status = await service.testAlert(userId.toString());

    expect(notifications.create).toHaveBeenCalledWith(expect.objectContaining({ userId, title: 'Test alert', read: false }));
    expect(channels.findOne).toHaveBeenCalledWith({ userId });
    expect(status.pushDevices).toBe(0);
  });
});
