import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AuthModule } from '../auth/auth.module';
import { FeatureFlag, FeatureFlagSchema } from '../database/schemas/feature-flag.schema';
import { FeatureFlagAdminController, FeatureFlagsController } from './feature-flags.controller';
import { FeatureFlagGuard } from './feature-flags.guard';
import { FeatureFlagsService } from './feature-flags.service';

@Module({
  imports: [AuthModule, MongooseModule.forFeature([{ name: FeatureFlag.name, schema: FeatureFlagSchema }])],
  controllers: [FeatureFlagsController, FeatureFlagAdminController],
  providers: [FeatureFlagsService, FeatureFlagGuard],
  exports: [FeatureFlagsService, FeatureFlagGuard],
})
export class FeatureFlagsModule {}
