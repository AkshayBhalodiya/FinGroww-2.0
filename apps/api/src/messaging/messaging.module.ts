import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { UserChannel, UserChannelSchema } from '../database/schemas/user-channel.schema';
import { UserPreference, UserPreferenceSchema } from '../database/schemas/user-preference.schema';
import { MessagingService } from './messaging.service';

/** Delivery only, with no feature dependencies, so any module can send a message. */
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: UserChannel.name, schema: UserChannelSchema },
      { name: UserPreference.name, schema: UserPreferenceSchema },
    ]),
  ],
  providers: [MessagingService],
  exports: [MessagingService, MongooseModule],
})
export class MessagingModule {}
