import type { Socket } from 'socket.io';
import { PaperSessionGateway } from './paper-session.gateway';

const ACCOUNT = '65a000000000000000000001';
const snapshot = { accountId: ACCOUNT, label: 'SIMULATED', snapshotAt: 'now', enabled: true, symbols: ['TEST'], openPositions: [] };

describe('PaperSessionGateway (Phase 5 Task 5)', () => {
  const automation = { sessionSnapshot: jest.fn() };
  const jwt = { verifyAsync: jest.fn() };
  const gateway = new PaperSessionGateway(automation as never, jwt as never);
  const socket = (data: Record<string, unknown> = {}, auth?: { token?: string }) =>
    ({ id: 's1', data, handshake: { auth, headers: {} }, emit: jest.fn() }) as unknown as Socket & { emit: jest.Mock };

  beforeEach(() => jest.clearAllMocks());

  it('sends one paper.session snapshot to this socket only, for the caller\'s own account', async () => {
    automation.sessionSnapshot.mockResolvedValue(snapshot);
    const client = socket({ userId: 'u1' });

    const res = await gateway.onSubscribe(client, { accountId: ACCOUNT });

    expect(res).toEqual({ ok: true });
    expect(automation.sessionSnapshot).toHaveBeenCalledWith('u1', ACCOUNT);
    expect(client.emit).toHaveBeenCalledTimes(1);
    expect(client.emit).toHaveBeenCalledWith('paper.session', snapshot);
  });

  it('uses the token on the handshake when the socket has no userId yet', async () => {
    automation.sessionSnapshot.mockResolvedValue(snapshot);
    jwt.verifyAsync.mockResolvedValue({ sub: 'u1' });

    await gateway.onSubscribe(socket({}, { token: 'access-token' }), { accountId: ACCOUNT });

    expect(jwt.verifyAsync).toHaveBeenCalledWith('access-token');
    expect(automation.sessionSnapshot).toHaveBeenCalledWith('u1', ACCOUNT);
  });

  it('refuses an unauthenticated socket with AUTH_REQUIRED and sends nothing', async () => {
    const client = socket({});

    await expect(gateway.onSubscribe(client, { accountId: ACCOUNT })).resolves.toEqual({ ok: false, error: 'AUTH_REQUIRED' });
    expect(automation.sessionSnapshot).not.toHaveBeenCalled();
    expect(client.emit).not.toHaveBeenCalled();
  });

  it('refuses a bad token with AUTH_REQUIRED', async () => {
    jwt.verifyAsync.mockRejectedValue(new Error('expired'));
    const client = socket({}, { token: 'bad' });

    await expect(gateway.onSubscribe(client, { accountId: ACCOUNT })).resolves.toEqual({ ok: false, error: 'AUTH_REQUIRED' });
    expect(client.emit).not.toHaveBeenCalled();
  });

  it('rejects an account id that is not a 24-character hex string', async () => {
    const client = socket({ userId: 'u1' });

    await expect(gateway.onSubscribe(client, { accountId: '../etc' })).resolves.toEqual({ ok: false, error: 'INVALID_ACCOUNT' });
    expect(automation.sessionSnapshot).not.toHaveBeenCalled();
    expect(client.emit).not.toHaveBeenCalled();
  });
});
