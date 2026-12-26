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

    if (q.includes('setup') || q.includes('trade desk')) {
      citations.push({
        source: `AITradeDesk (${setups.length} active setups)`,
        timestamp: new Date().toISOString(),
      });
      const list = setups.map((s) => `${s.symbol} (${s.direction}, score ${s.score})`).join(', ');
      return {
        content: setups.length > 0
          ? `Active validated setups on AI Trade Desk: ${list}. Ask about any symbol for full rationale and invalidation.`
          : 'No active setups are currently available in the feed.',
        citations,
      };
    }

    citations.push({
      source: 'GroundedPolicy',
      timestamp: new Date().toISOString(),
    });
    return {
      content:
        'I can only answer using validated internal market overview, setup rationale, and portfolio records. ' +
        'I cannot verify live external prices or unverified news beyond the connected feeds. Try asking about NIFTY, RELIANCE, ICICIBANK, or active setups.',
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
