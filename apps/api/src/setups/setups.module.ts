import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { Setup, SetupSchema } from '../database/schemas/setup.schema';
import { SetupEvent, SetupEventSchema } from '../database/schemas/setup-event.schema';
import { AppliedSetup, AppliedSetupSchema } from '../database/schemas/applied-setup.schema';
import { UserSetupPreference, UserSetupPreferenceSchema } from '../database/schemas/user-setup-preference.schema';
import { SetupsController } from './setups.controller';
import { SetupsService } from './setups.service';
import { TradesModule } from '../trades/trades.module';
import { AuthModule } from '../auth/auth.module';

@Module({
  imports: [
    AuthModule,
    TradesModule,
    MongooseModule.forFeature([
      { name: Setup.name, schema: SetupSchema },
      { name: SetupEvent.name, schema: SetupEventSchema },
      { name: AppliedSetup.name, schema: AppliedSetupSchema },
      { name: UserSetupPreference.name, schema: UserSetupPreferenceSchema },
    ]),
  ],
  controllers: [SetupsController],
  providers: [SetupsService],
  exports: [SetupsService],
})
export class SetupsModule {}
