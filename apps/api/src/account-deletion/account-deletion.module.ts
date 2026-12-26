import { Module } from '@nestjs/common';
import { AccountDeletionScheduler } from './account-deletion.scheduler';

@Module({
  providers: [AccountDeletionScheduler],
})
export class AccountDeletionModule {}
