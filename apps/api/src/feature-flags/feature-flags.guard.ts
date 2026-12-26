import { CanActivate, ExecutionContext, ForbiddenException, Injectable, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { FeatureFlagsService } from './feature-flags.service';

export const REQUIRE_FLAG_KEY = 'requireFlag';

/** Marks a route as available only while the named flag is on for the caller's role. */
export const RequireFlag = (key: string) => SetMetadata(REQUIRE_FLAG_KEY, key);

@Injectable()
export class FeatureFlagGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly flags: FeatureFlagsService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const key = this.reflector.getAllAndOverride<string | undefined>(REQUIRE_FLAG_KEY, [context.getHandler(), context.getClass()]);
    if (!key) return true;
    const request = context.switchToHttp().getRequest<{ user?: { role?: never } }>();
    const role = request.user?.role;
    if (!(await this.flags.isEnabled(key, role))) {
      throw new ForbiddenException({ code: 'FEATURE_DISABLED', message: 'This feature is not available for your plan' });
    }
    return true;
  }
}
