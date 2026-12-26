import { Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConnectedSocket, MessageBody, SubscribeMessage, WebSocketGateway } from '@nestjs/websockets';
import type { Socket } from 'socket.io';
import { PaperAutomationService } from './paper-automation.service';

const OBJECT_ID = /^[a-f0-9]{24}$/i;

/**
 * Paper session snapshot on subscribe (P7). The snapshot goes to the calling socket only. Live updates keep
 * coming through the existing per-user room, which MarketGateway joins on connect.
 */
@WebSocketGateway({
  namespace: '/ws',
  cors: {
    origin: (process.env.CORS_ORIGINS ?? 'http://localhost:3000,http://localhost:8081')
      .split(',')
      .map((o) => o.trim())
      .filter(Boolean),
    credentials: true,
  },
})
export class PaperSessionGateway {
  private readonly logger = new Logger(PaperSessionGateway.name);

  constructor(
    private readonly automation: PaperAutomationService,
    private readonly jwt: JwtService,
  ) {}

  @SubscribeMessage('paper.subscribe')
  async onSubscribe(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { accountId?: string },
  ): Promise<{ ok: boolean; error?: string }> {
    const userId = await this.userIdFrom(client);
    if (!userId) return { ok: false, error: 'AUTH_REQUIRED' };
    if (typeof body?.accountId !== 'string' || !OBJECT_ID.test(body.accountId)) {
      return { ok: false, error: 'INVALID_ACCOUNT' };
    }
    const snapshot = await this.automation.sessionSnapshot(userId, body.accountId);
    client.emit('paper.session', snapshot);
    this.logger.debug(`paper snapshot sent to socket ${client.id}`);
    return { ok: true };
  }

  /** MarketGateway sets data.userId after its own token check; a socket that subscribes before that is checked here. */
  private async userIdFrom(client: Socket): Promise<string | null> {
    if (typeof client.data.userId === 'string') return client.data.userId;
    const auth = client.handshake.auth as { token?: string } | undefined;
    const raw = auth?.token ?? (client.handshake.headers.authorization as string | undefined)?.replace(/^Bearer\s+/i, '');
    if (!raw) return null;
    try {
      return (await this.jwt.verifyAsync<{ sub: string }>(raw)).sub;
    } catch {
      return null;
    }
  }
}
