import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { DeveloperApiKey, DeveloperApiKeySchema } from '../database/schemas/developer-api-key.schema';
import { JournalEntry, JournalEntrySchema } from '../database/schemas/journal-entry.schema';
import { DeveloperController } from './developer.controller';
import { DeveloperService } from './developer.service';
import { AuthModule } from '../auth/auth.module';

@Module({
  imports: [
    AuthModule,
    MongooseModule.forFeature([
      { name: DeveloperApiKey.name, schema: DeveloperApiKeySchema },
      { name: JournalEntry.name, schema: JournalEntrySchema },
    ]),
  ],
  controllers: [DeveloperController],
  providers: [DeveloperService],
})
export class DeveloperModule {}
