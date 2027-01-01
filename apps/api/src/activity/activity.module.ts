import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AuthModule } from '../auth/auth.module';
import { Notification, NotificationSchema } from '../database/schemas/notification.schema';
import { PaperOrder, PaperOrderSchema } from '../database/schemas/paper-order.schema';
import { RadarRejection, RadarRejectionSchema } from '../database/schemas/radar-rejection.schema';
import { SetupsModule } from '../setups/setups.module';
import { ActivityController } from './activity.controller';

@Module({
  imports: [
    AuthModule,
    SetupsModule,
    MongooseModule.forFeature([
      { name: PaperOrder.name, schema: PaperOrderSchema },
      { name: Notification.name, schema: NotificationSchema },
      { name: RadarRejection.name, schema: RadarRejectionSchema },
    ]),
  ],
  controllers: [ActivityController],
})
export class ActivityModule {}
