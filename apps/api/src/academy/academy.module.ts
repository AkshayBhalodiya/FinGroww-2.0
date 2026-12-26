import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AuthModule } from '../auth/auth.module';
import { AcademyProgress, AcademyProgressSchema } from '../database/schemas/academy-progress.schema';
import { AcademyController } from './academy.controller';
import { AcademyService } from './academy.service';

@Module({
  imports: [AuthModule, MongooseModule.forFeature([{ name: AcademyProgress.name, schema: AcademyProgressSchema }])],
  controllers: [AcademyController],
  providers: [AcademyService],
  exports: [AcademyService],
})
export class AcademyModule {}
