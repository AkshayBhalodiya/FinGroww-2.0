import { Body, Controller, Get, Param, Put, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsArray, IsBoolean, IsEnum, IsOptional } from 'class-validator';
import { UserRole } from '@atp/types';
import { AuthenticatedUser, JwtAuthGuard, Roles, RolesGuard } from '../common/guards/auth.guards';
import { FeatureFlagsService } from './feature-flags.service';

class SetFlagDto {
  @IsBoolean()
  enabled!: boolean;

  @IsOptional()
  @IsArray()
  @IsEnum(UserRole, { each: true })
  allowRoles?: UserRole[];
}

@ApiTags('feature-flags')
@Controller('api/v1/feature-flags')
export class FeatureFlagsController {
  constructor(private readonly flags: FeatureFlagsService) {}

  @Get()
  @ApiOperation({ summary: 'Public flag state (key and enabled only)' })
  list() {
    return this.flags.listPublic();
  }
}

@ApiTags('admin-feature-flags')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('api/v1/admin/feature-flags')
export class FeatureFlagAdminController {
  constructor(private readonly flags: FeatureFlagsService) {}

  @Put(':key')
  @Roles(UserRole.SUPER_ADMIN)
  @ApiOperation({ summary: 'Turn a flag on or off, optionally for specific roles (audited)' })
  set(@Req() req: { user: AuthenticatedUser }, @Param('key') key: string, @Body() dto: SetFlagDto) {
    return this.flags.setFlag(req.user, key, dto.enabled, dto.allowRoles ?? []);
  }
}
