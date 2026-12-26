import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { DataFreshness, ReplayBar, ReplaySessionDto } from '@atp/types';
import { ReplaySession, ReplaySessionDocument } from '../database/schemas/replay-session.schema';

@Injectable()
export class ReplayService {
  constructor(
    @InjectModel(ReplaySession.name) private readonly replayModel: Model<ReplaySessionDocument>,
  ) {}

  private buildSampleBars(): ReplayBar[] {
    const base = 1285;
    const bars: ReplayBar[] = [];
    for (let i = 0; i < 12; i++) {
      const open = base + i * 1.5;
      const close = open + (i % 3 === 0 ? -1.2 : 2.4);
      bars.push({
        timestamp: new Date(Date.now() - (12 - i) * 15 * 60 * 1000).toISOString(),
        open: Math.round(open * 100) / 100,
        high: Math.round((Math.max(open, close) + 1.8) * 100) / 100,
        low: Math.round((Math.min(open, close) - 1.4) * 100) / 100,
        close: Math.round(close * 100) / 100,
        volume: 42000 + i * 3500,
      });
    }
    return bars;
  }

  private toDto(doc: ReplaySessionDocument): ReplaySessionDto {
    return {
      id: doc._id.toString(),
      symbol: doc.symbol,
      timeframe: doc.timeframe,
      state: doc.state,
      cursorIndex: doc.cursorIndex,
      totalBars: doc.bars.length,
      currentBar: doc.bars[doc.cursorIndex],
      freshness: DataFreshness.HISTORICAL,
    };
  }

  async createSession(userId: string, symbol: string, timeframe = '15m'): Promise<ReplaySessionDto> {
    const doc = await this.replayModel.create({
      userId: new Types.ObjectId(userId),
      symbol: symbol.toUpperCase().trim(),
      timeframe,
      state: 'PAUSED',
      cursorIndex: 0,
      bars: this.buildSampleBars(),
    });
    return this.toDto(doc);
  }

  async getSession(userId: string, id: string): Promise<ReplaySessionDto> {
    if (!Types.ObjectId.isValid(id)) {
      throw new NotFoundException({ code: 'REPLAY_NOT_FOUND', message: 'Replay session not found' });
    }
    const doc = await this.replayModel.findOne({ _id: new Types.ObjectId(id), userId: new Types.ObjectId(userId) });
    if (!doc) {
      throw new NotFoundException({ code: 'REPLAY_NOT_FOUND', message: 'Replay session not found' });
    }
    return this.toDto(doc);
  }

  async control(
    userId: string,
    id: string,
    action: 'PLAY' | 'PAUSE' | 'STEP' | 'SEEK',
    seekIndex?: number,
  ): Promise<ReplaySessionDto> {
    const doc = await this.replayModel.findOne({ _id: new Types.ObjectId(id), userId: new Types.ObjectId(userId) });
    if (!doc) {
      throw new NotFoundException({ code: 'REPLAY_NOT_FOUND', message: 'Replay session not found' });
    }

    if (action === 'PLAY') {
      doc.state = 'PLAYING';
    } else if (action === 'PAUSE') {
      doc.state = 'PAUSED';
    } else if (action === 'STEP') {
      doc.cursorIndex = Math.min(doc.bars.length - 1, doc.cursorIndex + 1);
      if (doc.cursorIndex >= doc.bars.length - 1) doc.state = 'COMPLETED';
    } else if (action === 'SEEK' && typeof seekIndex === 'number') {
      doc.cursorIndex = Math.max(0, Math.min(doc.bars.length - 1, Math.floor(seekIndex)));
    }

    await doc.save();
    return this.toDto(doc);
  }
}
