import { getNseMarketSession } from '../market-data/nse-market-hours';
import { Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import {
  ConnectedSocket,
  MessageBody,
  SubscribeMessage,
  OnGatewayConnection,
  OnGatewayDisconnect,
  OnGatewayInit,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { JwtService } from '@nestjs/jwt';
import { Server, Socket } from 'socket.io';
import { MarketOverviewService } from './market-overview.service';
import { AlertsService } from '../alerts/alerts.service';
import { MessagingService } from '../messaging/messaging.service';
import { quoteRoom, RealtimeService, SETUPS_ROOM, userRoom } from '../realtime/realtime.service';

/** With nobody connected, alerts are checked every 30 one-second ticks. */
const IDLE_ALERT_TICKS = 30;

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
export class MarketGateway
  implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect, OnModuleInit, OnModuleDestroy
{
  @WebSocketServer()
  server!: Server;

  private readonly logger = new Logger(MarketGateway.name);
  private intervalHandle: NodeJS.Timeout | null = null;
  private connectedClients = 0;

  constructor(
    private readonly marketOverviewService: MarketOverviewService,
    private readonly alertsService: AlertsService,
    private readonly jwtService: JwtService,
    private readonly realtime: RealtimeService,
    private readonly messaging: MessagingService,
  ) {}

  afterInit(server: Server): void {
    this.realtime.attach(server);
  }

  /** Authenticated clients subscribe to live quotes for specific instruments (max 50). */
  @SubscribeMessage('quotes.subscribe')
  async onSubscribe(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { symbols?: string[] },
  ): Promise<{ ok: boolean; subscribed?: string[]; error?: string }> {
    if (!client.data.userId) return { ok: false, error: 'AUTH_REQUIRED' };
    const symbols = (body?.symbols ?? [])
      .filter((s) => typeof s === 'string' && /^[A-Za-z0-9&._ -]{1,30}$/.test(s))
      .slice(0, 50)
      .map((s) => s.toUpperCase());
    for (const s of symbols) await client.join(quoteRoom(s));
    return { ok: true, subscribed: symbols };
  }

  @SubscribeMessage('quotes.unsubscribe')
  async onUnsubscribe(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { symbols?: string[] },
  ): Promise<{ ok: boolean }> {
    for (const s of body?.symbols ?? []) await client.leave(quoteRoom(String(s)));
    return { ok: true };
  }

  private idleTicks = 0;

  onModuleInit(): void {
    this.intervalHandle = setInterval(() => {
      if (this.connectedClients > 0) {
        void this.broadcastTick();
        return;
      }
      // Alerts must fire with every app closed too, so keep checking them while the market is open.
      this.idleTicks += 1;
      if (this.idleTicks >= IDLE_ALERT_TICKS) {
        this.idleTicks = 0;
        if (getNseMarketSession().open) void this.broadcastTick();
      }
    }, 1000);
    this.intervalHandle.unref();
  }

  onModuleDestroy(): void {
    if (this.intervalHandle) {
      clearInterval(this.intervalHandle);
      this.intervalHandle = null;
    }
  }

  async handleConnection(client: Socket): Promise<void> {
    this.connectedClients += 1;
    // Public market stream for everyone; private events go only to the authenticated user's own room.
    const auth = client.handshake.auth as { token?: string } | undefined;
    const raw = auth?.token ?? (client.handshake.headers.authorization as string | undefined)?.replace(/^Bearer\s+/i, '');
    if (raw) {
      try {
        const payload = await this.jwtService.verifyAsync<{ sub: string }>(raw);
        await client.join(userRoom(payload.sub));
        await client.join(SETUPS_ROOM);
        client.data.userId = payload.sub;
      } catch {
        client.emit('auth.error', { code: 'INVALID_TOKEN', message: 'Invalid or expired access token' });
      }
    }
    this.logger.debug(`WS client connected (${client.id}); total=${this.connectedClients}`);
    const overview = await this.marketOverviewService.getOverview();
    client.emit('market.overview.updated', overview);
    client.emit('market.index.updated', overview.indices);
  }

  handleDisconnect(client: Socket): void {
    this.connectedClients = Math.max(0, this.connectedClients - 1);
    this.logger.debug(`WS client disconnected (${client.id}); total=${this.connectedClients}`);
  }

  private async broadcastTick(): Promise<void> {
    try {
      const overview = await this.marketOverviewService.getOverview();
      this.server.emit('market.overview.updated', overview);
      this.server.emit('market.index.updated', overview.indices);

      const priceMap: Record<string, number> = {};
      for (const idx of overview.indices) priceMap[idx.symbol] = idx.lastPrice;
      for (const g of overview.gainers) priceMap[g.symbol] = g.lastPrice;
      for (const l of overview.losers) priceMap[l.symbol] = l.lastPrice;
      // Without this, an alert on any stock outside the gainers and losers could never fire.
      for (const s of overview.stocks ?? []) priceMap[s.symbol] = s.lastPrice;

      for (const [symbol, price] of Object.entries(priceMap)) {
        this.realtime.emitToRoom(quoteRoom(symbol), 'market.quote.updated', {
          symbol,
          lastPrice: price,
          freshness: overview.freshness,
          source: overview.source,
          timestamp: overview.timestamp,
        });
      }

      const triggered = await this.alertsService.evaluateLivePrices(priceMap);
      for (const item of triggered) {
        const room = `user:${item.userId}`;
        void this.messaging.notify(item.userId, `Alert Triggered: ${item.symbol}`, `${item.symbol} reached ₹${item.price}`);
        this.server.to(room).emit('alert.triggered', { alertId: item.alertId, symbol: item.symbol, price: item.price });
        this.server.to(room).emit('notification.created', {
          title: `Alert Triggered: ${item.symbol}`,
          message: `${item.symbol} reached ₹${item.price}`,
        });
      }
    } catch (err) {
      this.logger.warn(`WS broadcast error: ${(err as Error).message}`);
    }
  }
}
