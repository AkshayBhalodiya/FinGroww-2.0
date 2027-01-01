import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AuthModule } from '../auth/auth.module';
import { PushSubscription, PushSubscriptionSchema } from '../database/schemas/push-subscription.schema';
import { UserPreference, UserPreferenceSchema } from '../database/schemas/user-preference.schema';
import { PushController } from './push.controller';
import { PushService } from './push.service';

@Module({
  imports: [AuthModule, MongooseModule.forFeature([{ name: PushSubscription.name, schema: PushSubscriptionSchema }, { name: UserPreference.name, schema: UserPreferenceSchema }])],
  controllers: [PushController],
  providers: [PushService],
})
export class PushModule {}
