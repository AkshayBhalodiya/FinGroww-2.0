import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { ReplaySession, ReplaySessionSchema } from '../database/schemas/replay-session.schema';
import { ReplayController } from './replay.controller';
import { ReplayService } from './replay.service';
import { AuthModule } from '../auth/auth.module';

@Module({
  imports: [
    AuthModule,
    MongooseModule.forFeature([{ name: ReplaySession.name, schema: ReplaySessionSchema }]),
  ],
  controllers: [ReplayController],
  providers: [ReplayService],
})
export class ReplayModule {}
