import { Controller, Get, Req, UseGuards } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Model, Types } from 'mongoose';
import { AuthenticatedUser, JwtAuthGuard } from '../common/guards/auth.guards';
import { Notification, NotificationDocument } from '../database/schemas/notification.schema';
import { PaperOrder, PaperOrderDocument } from '../database/schemas/paper-order.schema';
import { RadarRejection, RadarRejectionDocument } from '../database/schemas/radar-rejection.schema';
import { SetupsService } from '../setups/setups.service';
import { ACTIVITY_LIMIT, ActivitySources, buildActivity } from './activity';

@ApiTags('Activity')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('api/v1')
export class ActivityController {
  constructor(
    @InjectModel(PaperOrder.name) private readonly orders: Model<PaperOrderDocument>,
    @InjectModel(Notification.name) private readonly notifications: Model<NotificationDocument>,
    @InjectModel(RadarRejection.name) private readonly rejections: Model<RadarRejectionDocument>,
    private readonly setups: SetupsService,
  ) {}

  @Get('activity')
  @ApiOperation({ summary: 'Recent orders, alerts, scans and scanner rejections in one feed' })
  async list(@Req() req: { user: AuthenticatedUser }) {
    const userId = new Types.ObjectId(req.user.sub);
    const [orders, notifications, rejections] = await Promise.all([
      this.orders.find({ userId }).sort({ createdAt: -1 }).limit(ACTIVITY_LIMIT).lean(),
      this.notifications.find({ userId }).sort({ createdAt: -1 }).limit(ACTIVITY_LIMIT).lean(),
      this.rejections.find().sort({ rejectedAt: -1 }).limit(20).lean(),
    ]);
    return buildActivity({
      orders: orders as unknown as ActivitySources['orders'],
      notifications: notifications as unknown as ActivitySources['notifications'],
      rejections,
      scans: await this.setups.recentScans(),
    });
  }
}
