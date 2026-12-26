import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { CoachWeeklyReviewDto, UserGoalDto } from '@atp/types';
import { JournalEntry, JournalEntryDocument } from '../database/schemas/journal-entry.schema';
import { UserGoal, UserGoalDocument } from '../database/schemas/user-goal.schema';

@Injectable()
export class CoachService {
  constructor(
    @InjectModel(JournalEntry.name) private readonly journalModel: Model<JournalEntryDocument>,
    @InjectModel(UserGoal.name) private readonly goalModel: Model<UserGoalDocument>,
  ) {}

  async getWeeklyReview(userId: string): Promise<CoachWeeklyReviewDto> {
    const end = new Date();
    const start = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const entries = await this.journalModel.find({
      userId: new Types.ObjectId(userId),
      createdAt: { $gte: start, $lte: end },
    });

    const closed = entries.filter((e) => typeof e.netPnl === 'number');
    const wins = closed.filter((e) => (e.netPnl ?? 0) > 0).length;
    const netPnl = Math.round((closed.reduce((acc, e) => acc + (e.netPnl ?? 0), 0) + Number.EPSILON) * 100) / 100;
    const winRatePercent = closed.length > 0 ? Math.round((wins / closed.length) * 10000) / 100 : 0;

    const observations: string[] = [];
    if (entries.length === 0) {
      observations.push('No journal entries recorded in the past 7 days.');
    } else {
      observations.push(`Recorded ${entries.length} journaled trade(s) in the last 7 days.`);
      if (entries.length > 15) {
        observations.push('Trade frequency was elevated this week; review your pre-trade checklist before entering.');
      }
      if (closed.length > 0 && winRatePercent < 45) {
        observations.push('Win rate is below 45% on closed entries; consider reviewing stop placement and setup selection.');
      }
    }

    return {
      periodStart: start.toISOString(),
      periodEnd: end.toISOString(),
      totalTrades: entries.length,
      winRatePercent,
      netPnl,
      observations,
      disclaimer: 'Process observations are based solely on your recorded journal entries and are not psychological or investment advice.',
    };
  }

  async createGoal(userId: string, title: string, targetMetric: string): Promise<UserGoalDto> {
    const doc = await this.goalModel.create({
      userId: new Types.ObjectId(userId),
      title: title.trim(),
      targetMetric: targetMetric.trim(),
      completed: false,
    });
    return {
      id: doc._id.toString(),
      title: doc.title,
      targetMetric: doc.targetMetric,
      completed: doc.completed,
      createdAt: (doc as unknown as { createdAt: Date }).createdAt?.toISOString() ?? new Date().toISOString(),
    };
  }

  async getInsights(userId: string): Promise<{ goals: UserGoalDto[]; insights: string[]; disclaimer: string }> {
    const goals = await this.goalModel.find({ userId: new Types.ObjectId(userId) }).sort({ createdAt: -1 });
    const review = await this.getWeeklyReview(userId);
    return {
      goals: goals.map((g) => ({
        id: g._id.toString(),
        title: g.title,
        targetMetric: g.targetMetric,
        completed: g.completed,
        createdAt: (g as unknown as { createdAt: Date }).createdAt?.toISOString() ?? new Date().toISOString(),
      })),
      insights: review.observations,
      disclaimer: review.disclaimer,
    };
  }
}
