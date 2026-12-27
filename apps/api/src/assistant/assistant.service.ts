import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { AssistantCitation, AssistantConversationDto, AssistantMessageDto } from '@atp/types';
import {
  AssistantConversation,
  AssistantConversationDocument,
} from '../database/schemas/assistant-conversation.schema';
import { MarketOverviewService } from '../market-overview/market-overview.service';
import { SetupsService } from '../setups/setups.service';

@Injectable()
export class AssistantService {
  constructor(
    @InjectModel(AssistantConversation.name)
    private readonly convModel: Model<AssistantConversationDocument>,
    private readonly marketService: MarketOverviewService,
    private readonly setupsService: SetupsService,
  ) {}

  private toDto(doc: AssistantConversationDocument): AssistantConversationDto {
    return {
      id: doc._id.toString(),
      title: doc.title,
      messages: (doc.messages ?? []).map((m) => ({
        id: (m as unknown as { _id: Types.ObjectId })._id.toString(),
        role: m.role,
        content: m.content,
        citations: m.citations ?? [],
        createdAt: m.createdAt?.toISOString() ?? new Date().toISOString(),
      })),
      updatedAt: (doc as unknown as { updatedAt: Date }).updatedAt?.toISOString() ?? new Date().toISOString(),
    };
  }

  async generateGroundedReply(prompt: string): Promise<{ content: string; citations: AssistantCitation[] }> {
    const q = prompt.toLowerCase();
    const overview = await this.marketService.getOverview();
    const setups = await this.setupsService.list({});
    const citations: AssistantCitation[] = [];

    const matchedSetup = setups.find((s) => q.includes(s.symbol.toLowerCase().split(' ')[0]));
    if (matchedSetup) {
      citations.push({
        source: `Setup:${matchedSetup.symbol} (${matchedSetup.source}, ${matchedSetup.freshness})`,
        refId: matchedSetup.id,
        timestamp: matchedSetup.createdAt,
      });
      return {
        content:
          `${matchedSetup.symbol} (${matchedSetup.direction}, ${matchedSetup.strategyType}) has a score of ${matchedSetup.score}/100. ` +
          `Entry zone: ${matchedSetup.entryZone.min}-${matchedSetup.entryZone.max}, Stop: ${matchedSetup.stopLoss}, Targets: ${matchedSetup.targets.join('/')}. ` +
          `Rationale: ${matchedSetup.rationale.join('; ')}. Invalidation: ${matchedSetup.invalidationCondition}.`,
        citations,
      };
    }

    if (q.includes('nifty') || q.includes('market') || q.includes('index') || q.includes('vix')) {
      citations.push({
        source: `MarketOverview (${overview.source}, ${overview.freshness})`,
        timestamp: overview.timestamp,
      });
      const summary = overview.indices
        .map((i) => `${i.name}: ${i.lastPrice} (${i.changePercent >= 0 ? '+' : ''}${i.changePercent}%)`)
        .join(' | ');
      return {
        content: `Current market snapshot (${overview.freshness}): ${summary}. Breadth: ${overview.breadth.advances} advances vs ${overview.breadth.declines} declines.`,
        citations,
      };
    }

    if (q.includes('accuracy') || q.includes('win rate') || q.includes('result') || q.includes('intraday')) {
      const perf = await this.setupsService.getPerformanceReport();
      citations.push({
        source: `SetupPerformance (${perf.intradayBacktest.timeframe}, ${perf.intradayBacktest.symbolsTested} stocks)`,
        timestamp: perf.evaluatedAt,
      });
      return {
        content:
          `Portal Intraday (${perf.intradayBacktest.timeframe}, ${perf.intradayBacktest.lookbackDays}d) verified accuracy: ` +
          `${perf.intradayBacktest.winRatePercent}% win rate across ${perf.intradayBacktest.totalSignals} signals ` +
          `(${perf.intradayBacktest.wins} wins, ${perf.intradayBacktest.losses} losses, ${perf.intradayBacktest.open} open; avg return ${perf.intradayBacktest.avgReturnPercent}%). ` +
          `Published setups tracked: ${perf.overall.totalSignals} (${perf.overall.wins} target hit, ${perf.overall.losses} stop hit, ${perf.overall.pending} in progress).`,
        citations,
      };
    }

    if (q.includes('gainer') || q.includes('top buy') || q.includes('bullish stock')) {
      citations.push({
        source: `MarketOverview:TopGainers (${overview.freshness})`,
        timestamp: overview.timestamp,
      });
      const list = overview.gainers.map((g) => `${g.symbol} ₹${g.lastPrice} (+${g.changePercent}%)`).join(', ');
      return {
        content: `Top gainers right now (${overview.freshness}): ${list}.`,
        citations,
      };
    }

    if (q.includes('loser') || q.includes('top loss') || q.includes('bearish stock')) {
      citations.push({
        source: `MarketOverview:TopLosers (${overview.freshness})`,
        timestamp: overview.timestamp,
      });
      const list = overview.losers.map((l) => `${l.symbol} ₹${l.lastPrice} (${l.changePercent}%)`).join(', ');
      return {
        content: `Top losers right now (${overview.freshness}): ${list}.`,
        citations,
      };
    }

    if (q.includes('sector') || q.includes('volume') || q.includes('active')) {
      citations.push({
        source: `MarketOverview:SectorsAndVolume (${overview.freshness})`,
        timestamp: overview.timestamp,
      });
      const secs = (overview.topSectors ?? []).slice(0, 5).map((s) => `${s.sector} (${s.avgChangePercent >= 0 ? '+' : ''}${s.avgChangePercent}%)`).join(', ');
      const vols = (overview.topVolume ?? []).slice(0, 5).map((v) => `${v.symbol} (${(v.volume / 1_000_000).toFixed(2)}M)`).join(', ');
      return {
        content: `Sector performance: ${secs || 'N/A'}. Most active by volume: ${vols || 'N/A'}.`,
        citations,
      };
    }

    if (q.includes('swing') || q.includes('positional') || q.includes('option') || q.includes('best') || q.includes('buy') || q.includes('sell') || q.includes('setup') || q.includes('trade desk')) {
      const filtered = setups
        .filter((s) => {
          if (q.includes('swing')) return s.category === 'SWING';
          if (q.includes('positional')) return s.category === 'POSITIONAL';
          if (q.includes('option')) return s.category === 'INDEX_OPTIONS' || s.category === 'STOCK_OPTIONS';
          if (q.includes('buy')) return s.direction === 'BUY';
          if (q.includes('sell')) return s.direction === 'SELL';
          return true;
        })
        .sort((a, b) => b.score - a.score)
        .slice(0, 6);

      citations.push({
        source: `AITradeDesk (${filtered.length} matched of ${setups.length} setups)`,
        timestamp: new Date().toISOString(),
      });
      const list = filtered
        .map(
          (s) =>
            `${s.symbol} (${s.direction} · Score ${s.score}/100 · Entry ₹${s.entryZone.min}-${s.entryZone.max} · SL ₹${s.stopLoss} · T1 ₹${s.targets[0] ?? 'N/A'})`,
        )
        .join(' | ');
      return {
        content: filtered.length > 0
          ? `Top validated setups: ${list}. Ask about any symbol for full rationale and rule invalidation.`
          : 'No matching setups are currently active for that filter. Try scanning live F&O stocks on AI Trade Desk.',
        citations,
      };
    }

    const matchedStock = (overview.stocks ?? []).find((st) => q.includes(st.symbol.toLowerCase()));
    if (matchedStock) {
      citations.push({
        source: `LiveStockQuote:${matchedStock.symbol} (${overview.freshness})`,
        timestamp: overview.timestamp,
      });
      return {
        content:
          `${matchedStock.symbol} (${matchedStock.sector ?? 'Equity'}) is trading at ₹${matchedStock.lastPrice} ` +
          `(${matchedStock.changePercent >= 0 ? '+' : ''}${matchedStock.changePercent}%, volume ${(matchedStock.volume ?? 0).toLocaleString('en-IN')}). ` +
          `No active AI Trade Desk setup is currently published for ${matchedStock.symbol}.`,
        citations,
      };
    }

    citations.push({
      source: 'GroundedPolicy',
      timestamp: new Date().toISOString(),
    });
    return {
      content:
        'I answer strictly from validated market data, AI Trade Desk setups, and intraday accuracy metrics. ' +
        'Try asking about any F&O stock (e.g. RELIANCE, COLPAL, HDFCBANK), "top gainers", "best swing setups", "intraday accuracy", or "NIFTY".',
      citations,
    };
  }

  async sendMessage(
    userId: string,
    message: string,
    conversationId?: string,
  ): Promise<{ conversationId: string; reply: AssistantMessageDto }> {
    const uid = new Types.ObjectId(userId);
    let conv: AssistantConversationDocument | null = null;

    if (conversationId && Types.ObjectId.isValid(conversationId)) {
      conv = await this.convModel.findOne({ _id: new Types.ObjectId(conversationId), userId: uid });
    }
    if (!conv) {
      conv = await this.convModel.create({
        userId: uid,
        title: message.slice(0, 48),
        messages: [],
      });
    }

    conv.messages.push({
      role: 'user',
      content: message,
      citations: [],
      createdAt: new Date(),
    });

    const grounded = await this.generateGroundedReply(message);
    conv.messages.push({
      role: 'assistant',
      content: grounded.content,
      citations: grounded.citations,
      createdAt: new Date(),
    });

    await conv.save();
    const last = conv.messages[conv.messages.length - 1];
    return {
      conversationId: conv._id.toString(),
      reply: {
        id: (last as unknown as { _id: Types.ObjectId })._id.toString(),
        role: 'assistant',
        content: last.content,
        citations: last.citations,
        createdAt: last.createdAt.toISOString(),
      },
    };
  }

  async listConversations(userId: string): Promise<AssistantConversationDto[]> {
    const docs = await this.convModel
      .find({ userId: new Types.ObjectId(userId) })
      .sort({ updatedAt: -1 })
      .limit(20);
    return docs.map((d) => this.toDto(d));
  }

  async getConversation(userId: string, id: string): Promise<AssistantConversationDto> {
    if (!Types.ObjectId.isValid(id)) {
      throw new NotFoundException({ code: 'CONVERSATION_NOT_FOUND', message: 'Conversation not found' });
    }
    const doc = await this.convModel.findOne({ _id: new Types.ObjectId(id), userId: new Types.ObjectId(userId) });
    if (!doc) {
      throw new NotFoundException({ code: 'CONVERSATION_NOT_FOUND', message: 'Conversation not found' });
    }
    return this.toDto(doc);
  }

  async deleteConversation(userId: string, id: string): Promise<{ deleted: boolean }> {
    if (!Types.ObjectId.isValid(id)) {
      throw new NotFoundException({ code: 'CONVERSATION_NOT_FOUND', message: 'Conversation not found' });
    }
    const res = await this.convModel.deleteOne({ _id: new Types.ObjectId(id), userId: new Types.ObjectId(userId) });
    return { deleted: res.deletedCount > 0 };
  }
}
