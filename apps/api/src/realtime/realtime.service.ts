import { Injectable } from '@nestjs/common';
import type { Server } from 'socket.io';

export type RealtimeEvent =
  | 'setup.published'
  | 'setup.status.changed'
  | 'scanner.run.progress'
  | 'paper.order.updated'
  | 'paper.session'
  | 'paper.signal'
  | 'broker.order.updated'
  | 'market.quote.updated'
  | 'notification.created'
  | 'alert.triggered';

export const SETUPS_ROOM = 'setups';
export const userRoom = (userId: string): string => `user:${userId}`;
export const quoteRoom = (symbol: string): string => `quote:${symbol.toUpperCase()}`;

/** Thin wrapper so domain services can push events without depending on the socket gateway. */
@Injectable()
export class RealtimeService {
  private server: Server | null = null;

  attach(server: Server): void {
    this.server = server;
  }

  emitToUser(userId: string, event: RealtimeEvent, payload: unknown): void {
    this.server?.to(userRoom(userId)).emit(event, payload);
  }

  emitToRoom(room: string, event: RealtimeEvent, payload: unknown): void {
    this.server?.to(room).emit(event, payload);
  }
}
