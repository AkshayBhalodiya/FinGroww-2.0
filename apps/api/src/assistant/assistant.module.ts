import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import {
  AssistantConversation,
  AssistantConversationSchema,
} from '../database/schemas/assistant-conversation.schema';
import { AssistantController } from './assistant.controller';
import { AssistantService } from './assistant.service';
import { AuthModule } from '../auth/auth.module';
import { MarketOverviewModule } from '../market-overview/market-overview.module';
import { SetupsModule } from '../setups/setups.module';

@Module({
  imports: [
    AuthModule,
    MarketOverviewModule,
    SetupsModule,
    MongooseModule.forFeature([
      { name: AssistantConversation.name, schema: AssistantConversationSchema },
    ]),
  ],
  controllers: [AssistantController],
  providers: [AssistantService],
})
export class AssistantModule {}
