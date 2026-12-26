import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { Setup, SetupSchema } from '../database/schemas/setup.schema';
import { SetupEvent, SetupEventSchema } from '../database/schemas/setup-event.schema';
import { AppliedSetup, AppliedSetupSchema } from '../database/schemas/applied-setup.schema';
import { AuditLog, AuditLogSchema } from '../database/schemas/audit-log.schema';
import { AdminController } from './admin.controller';
import { AuthModule } from '../auth/auth.module';

@Module({
  imports: [
    AuthModule,
    MongooseModule.forFeature([
      { name: Setup.name, schema: SetupSchema },
      { name: SetupEvent.name, schema: SetupEventSchema },
      { name: AppliedSetup.name, schema: AppliedSetupSchema },
      { name: AuditLog.name, schema: AuditLogSchema },
    ]),
  ],
  controllers: [AdminController],
})
export class AdminModule {}
