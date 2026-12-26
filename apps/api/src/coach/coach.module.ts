import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { JournalEntry, JournalEntrySchema } from '../database/schemas/journal-entry.schema';
import { UserGoal, UserGoalSchema } from '../database/schemas/user-goal.schema';
import { CoachController } from './coach.controller';
import { CoachService } from './coach.service';
import { AuthModule } from '../auth/auth.module';

@Module({
  imports: [
    AuthModule,
    MongooseModule.forFeature([
      { name: JournalEntry.name, schema: JournalEntrySchema },
      { name: UserGoal.name, schema: UserGoalSchema },
    ]),
  ],
  controllers: [CoachController],
  providers: [CoachService],
})
export class CoachModule {}
