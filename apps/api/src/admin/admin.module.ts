import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { Setup, SetupSchema } from '../database/schemas/setup.schema';
import { SetupEvent, SetupEventSchema } from '../database/schemas/setup-event.schema';
import { AppliedSetup, AppliedSetupSchema } from '../database/schemas/applied-setup.schema';
import { AuditLog, AuditLogSchema } from '../database/schemas/audit-log.schema';
import { AdminController } from './admin.controller';
import { AuthModule } from '../auth/auth.module';
import { Approval, ApprovalSchema } from '../database/schemas/approval.schema';
import { User, UserSchema } from '../database/schemas/user.schema';
import { Subscription, SubscriptionSchema } from '../database/schemas/subscription.schema';
import { ApprovalsController } from './approvals.controller';
import { ApprovalsService } from './approvals.service';

@Module({
  imports: [
    AuthModule,
    MongooseModule.forFeature([
      { name: Setup.name, schema: SetupSchema },
      { name: SetupEvent.name, schema: SetupEventSchema },
      { name: AppliedSetup.name, schema: AppliedSetupSchema },
      { name: AuditLog.name, schema: AuditLogSchema },
      { name: Approval.name, schema: ApprovalSchema },
      { name: User.name, schema: UserSchema },
      { name: Subscription.name, schema: SubscriptionSchema },
    ]),
  ],
  controllers: [AdminController, ApprovalsController],
  providers: [ApprovalsService],
})
export class AdminModule {}
