import { Global, Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AuditLog, AuditLogSchema } from '../database/schemas/audit-log.schema';
import { OutboxEvent, OutboxEventSchema } from '../database/schemas/outbox-event.schema';
import { AuditService } from './audit.service';
import { OutboxService } from './outbox.service';

@Global()
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: AuditLog.name, schema: AuditLogSchema },
      { name: OutboxEvent.name, schema: OutboxEventSchema },
    ]),
  ],
  providers: [AuditService, OutboxService],
  exports: [AuditService, OutboxService],
})
export class AuditModule {}
