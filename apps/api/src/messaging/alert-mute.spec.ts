import { Types } from 'mongoose';
import { MessagingService } from './messaging.service';

describe('notify with muted alert categories', () => {
  const userId = new Types.ObjectId().toString();
  const channels = { findOne: jest.fn(), updateOne: jest.fn() };
  const preferences = { findOne: jest.fn() };
  const service = new MessagingService(channels as never, preferences as never, {} as never);
  // The token list is only read once delivery is going ahead.
  const tokens = jest.fn(() => [] as string[]);

  beforeEach(() => {
    tokens.mockClear();
    channels.findOne.mockResolvedValue({ get pushTokens() { return tokens(); } });
    preferences.findOne.mockResolvedValue({ mutedAlerts: ['SIGNALS'] });
  });

  it('does not deliver a muted category', async () => {
    await service.notify(userId, 't', 'b', 'SIGNALS');
    expect(tokens).not.toHaveBeenCalled();
  });

  it('delivers other categories and uncategorised messages', async () => {
    await service.notify(userId, 't', 'b', 'TRADES');
    await service.notify(userId, 't', 'b');
    expect(tokens).toHaveBeenCalledTimes(2);
  });
});
