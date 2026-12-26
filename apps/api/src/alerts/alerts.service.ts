import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { AdvancedAlertRuleItem, AlertConditionType, AlertRuleItem, NotificationItem } from '@atp/types';
import { AlertRule, AlertRuleDocument } from '../database/schemas/alert-rule.schema';
import { Notification, NotificationDocument } from '../database/schemas/notification.schema';

@Injectable()
export class AlertsService {
  constructor(
    @InjectModel(AlertRule.name) private readonly alertModel: Model<AlertRuleDocument>,
    @InjectModel(Notification.name) private readonly notificationModel: Model<NotificationDocument>,
  ) {}

  private toAlertItem(doc: AlertRuleDocument): AlertRuleItem {
    return {
      id: doc._id.toString(),
      symbol: doc.symbol,
      conditionType: doc.conditionType,
      targetValue: doc.targetValue,
      isActive: doc.isActive,
      triggeredAt: doc.triggeredAt?.toISOString(),
      createdAt: (doc as unknown as { createdAt: Date }).createdAt?.toISOString() ?? new Date().toISOString(),
    };
  }

  private toAdvancedItem(doc: AlertRuleDocument): AdvancedAlertRuleItem {
    return {
      id: doc._id.toString(),
      symbol: doc.symbol,
      logic: doc.logic,
      conditions: doc.conditions.map((c) => ({
        conditionType: c.conditionType as 'PRICE_ABOVE' | 'PRICE_BELOW',
        targetValue: c.targetValue,
      })),
      cooldownMinutes: doc.cooldownMinutes,
      isActive: doc.isActive,
      triggeredAt: doc.triggeredAt?.toISOString(),
      createdAt: (doc as unknown as { createdAt: Date }).createdAt?.toISOString() ?? new Date().toISOString(),
    };
  }

  private async getOwnedAlert(userId: string, id: string): Promise<AlertRuleDocument> {
    if (!Types.ObjectId.isValid(id)) {
      throw new NotFoundException({ code: 'ALERT_NOT_FOUND', message: 'Alert rule not found' });
    }
    const doc = await this.alertModel.findById(id);
    if (!doc) {
      throw new NotFoundException({ code: 'ALERT_NOT_FOUND', message: 'Alert rule not found' });
    }
    if (doc.userId.toString() !== userId) {
      throw new ForbiddenException({ code: 'FORBIDDEN_ALERT', message: 'Access denied' });
    }
    return doc;
  }

  async listAlerts(userId: string): Promise<AlertRuleItem[]> {
    const docs = await this.alertModel
      .find({ userId: new Types.ObjectId(userId), kind: { $ne: 'ADVANCED' } })
      .sort({ createdAt: -1 });
    return docs.map((d) => this.toAlertItem(d));
  }

  async listAdvancedAlerts(userId: string): Promise<AdvancedAlertRuleItem[]> {
    const docs = await this.alertModel
      .find({ userId: new Types.ObjectId(userId), kind: 'ADVANCED' })
      .sort({ createdAt: -1 });
    return docs.map((d) => this.toAdvancedItem(d));
  }

  async createAdvancedAlert(
    userId: string,
    payload: {
      symbol: string;
      logic: 'AND' | 'OR';
      conditions: Array<{ conditionType: 'PRICE_ABOVE' | 'PRICE_BELOW'; targetValue: number }>;
      cooldownMinutes?: number;
    },
  ): Promise<AdvancedAlertRuleItem> {
    if (!payload.conditions || payload.conditions.length < 2 || payload.conditions.length > 5) {
      throw new BadRequestException({
        code: 'INVALID_ALERT_CONDITIONS',
        message: 'Advanced alerts need between 2 and 5 conditions',
      });
    }
    const above = payload.conditions.filter((c) => c.conditionType === 'PRICE_ABOVE').map((c) => c.targetValue);
    const below = payload.conditions.filter((c) => c.conditionType === 'PRICE_BELOW').map((c) => c.targetValue);
    if (payload.logic === 'AND' && above.length && below.length && Math.max(...above) >= Math.min(...below)) {
      throw new BadRequestException({
        code: 'UNSATISFIABLE_ALERT',
        message: 'AND conditions can never be true together (price-above level is not below price-below level)',
      });
    }
    const doc = await this.alertModel.create({
      userId: new Types.ObjectId(userId),
      symbol: payload.symbol.toUpperCase().trim(),
      kind: 'ADVANCED',
      logic: payload.logic,
      conditions: payload.conditions,
      conditionType: payload.conditions[0].conditionType,
      targetValue: payload.conditions[0].targetValue,
      cooldownMinutes: payload.cooldownMinutes ?? 60,
      isActive: true,
    });
    return this.toAdvancedItem(doc);
  }


  async createAlert(
    userId: string,
    payload: { symbol: string; conditionType: AlertConditionType; targetValue: number },
  ): Promise<AlertRuleItem> {
    const uid = new Types.ObjectId(userId);
    const doc = await this.alertModel.create({
      userId: uid,
      symbol: payload.symbol.toUpperCase().trim(),
      conditionType: payload.conditionType,
      targetValue: payload.targetValue,
      isActive: true,
    });

    await this.notificationModel.create({
      userId: uid,
      title: `Alert armed: ${doc.symbol}`,
      message: `${doc.conditionType} @ ${doc.targetValue}`,
      read: false,
    });

    return this.toAlertItem(doc);
  }

  async updateAlert(
    userId: string,
    id: string,
    updates: { targetValue?: number; isActive?: boolean },
  ): Promise<AlertRuleItem> {
    const doc = await this.getOwnedAlert(userId, id);
    if (updates.targetValue !== undefined) doc.targetValue = updates.targetValue;
    if (updates.isActive !== undefined) doc.isActive = updates.isActive;
    await doc.save();
    return this.toAlertItem(doc);
  }

  async deleteAlert(userId: string, id: string): Promise<{ deleted: boolean }> {
    const doc = await this.getOwnedAlert(userId, id);
    await doc.deleteOne();
    return { deleted: true };
  }

  async listNotifications(userId: string): Promise<NotificationItem[]> {
    const docs = await this.notificationModel
      .find({ userId: new Types.ObjectId(userId) })
      .sort({ createdAt: -1 })
      .limit(50);

    return docs.map((n) => ({
      id: n._id.toString(),
      title: n.title,
      message: n.message,
      read: n.read,
      createdAt: (n as unknown as { createdAt: Date }).createdAt?.toISOString() ?? new Date().toISOString(),
    }));
  }

  async markRead(userId: string, id: string): Promise<NotificationItem> {
    if (!Types.ObjectId.isValid(id)) {
      throw new NotFoundException({ code: 'NOTIFICATION_NOT_FOUND', message: 'Notification not found' });
    }
    const doc = await this.notificationModel.findOneAndUpdate(
      { _id: new Types.ObjectId(id), userId: new Types.ObjectId(userId) },
      { $set: { read: true } },
      { new: true },
    );
    if (!doc) {
      throw new NotFoundException({ code: 'NOTIFICATION_NOT_FOUND', message: 'Notification not found' });
    }
    return {
      id: doc._id.toString(),
      title: doc.title,
      message: doc.message,
      read: doc.read,
      createdAt: (doc as unknown as { createdAt: Date }).createdAt?.toISOString() ?? new Date().toISOString(),
    };
  }

  async evaluateLivePrices(
    priceMap: Record<string, number>,
  ): Promise<Array<{ alertId: string; userId: string; symbol: string; price: number }>> {
    const symbols = Object.keys(priceMap);
    if (symbols.length === 0) return [];

    const activeAlerts = await this.alertModel.find({
      isActive: true,
      symbol: { $in: symbols },
    });

    const triggered: Array<{ alertId: string; userId: string; symbol: string; price: number }> = [];
    const now = new Date();
    for (const alert of activeAlerts) {
      const price = priceMap[alert.symbol];
      if (price === undefined) continue;

      const test = (type: string, target: number): boolean =>
        (type === AlertConditionType.PRICE_ABOVE && price >= target) ||
        (type === AlertConditionType.PRICE_BELOW && price <= target);

      const isAdvanced = alert.kind === 'ADVANCED' && alert.conditions.length > 0;
      const hit = isAdvanced
        ? alert.logic === 'OR'
          ? alert.conditions.some((c) => test(c.conditionType, c.targetValue))
          : alert.conditions.every((c) => test(c.conditionType, c.targetValue))
        : test(alert.conditionType, alert.targetValue);
      if (!hit) continue;

      // Atomic claim so concurrent ticks never double-fire; advanced alerts stay armed but honour cooldown.
      const cooldownCutoff = new Date(now.getTime() - (alert.cooldownMinutes ?? 0) * 60000);
      const claimed = await this.alertModel.findOneAndUpdate(
        {
          _id: alert._id,
          isActive: true,
          ...(isAdvanced
            ? { $or: [{ lastTriggeredAt: { $exists: false } }, { lastTriggeredAt: { $lte: cooldownCutoff } }] }
            : {}),
        },
        { $set: { triggeredAt: now, lastTriggeredAt: now, ...(isAdvanced ? {} : { isActive: false }) } },
        { new: true },
      );
      if (!claimed) continue;

      await this.notificationModel.create({
        userId: alert.userId,
        title: `Alert Triggered: ${alert.symbol}`,
        message: `${alert.symbol} reached ₹${price}${isAdvanced ? ` (custom ${alert.logic} alert)` : ` (${alert.conditionType} ${alert.targetValue})`}`,
        read: false,
      });

      triggered.push({
        alertId: alert._id.toString(),
        userId: alert.userId.toString(),
        symbol: alert.symbol,
        price,
      });
    }

    return triggered;
  }
}
