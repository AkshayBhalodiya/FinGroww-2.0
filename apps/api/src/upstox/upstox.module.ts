import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AuthModule } from '../auth/auth.module';
import { UpstoxSession, UpstoxSessionSchema } from '../database/schemas/upstox-session.schema';
import { UpstoxController } from './upstox.controller';
import { UpstoxService } from './upstox.service';

@Module({
  imports: [AuthModule, MongooseModule.forFeature([{ name: UpstoxSession.name, schema: UpstoxSessionSchema }])],
  controllers: [UpstoxController],
  providers: [UpstoxService],
  exports: [UpstoxService],
})
export class UpstoxModule {}
