import { Body, Controller, Get, Headers, Param, Post, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsEnum, IsString } from 'class-validator';
import { AuthenticatedUser, JwtAuthGuard } from '../common/guards/auth.guards';
import { SubscriptionsService } from './subscriptions.service';

class CheckoutDto {
  @IsEnum(['PREMIUM', 'PRO']) planCode!: 'PREMIUM' | 'PRO';
  @IsEnum(['MONTHLY', 'ANNUAL']) billingPeriod!: 'MONTHLY' | 'ANNUAL';
}

@ApiTags('Subscriptions')
@Controller('api/v1')
export class SubscriptionsController {
  constructor(private readonly subscriptionsService: SubscriptionsService) {}

  @Get('subscriptions/plans')
  @ApiOperation({ summary: 'List subscription plans and entitlements' })
  getPlans() {
    return this.subscriptionsService.getPlans();
  }

  @Get('subscriptions/me')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Read current user subscription plan' })
  getMe(@Req() req: { user: AuthenticatedUser }) {
    return this.subscriptionsService.getMySubscription(req.user.sub);
  }

  @Post('subscriptions/checkout')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Create checkout session' })
  checkout(@Req() req: { user: AuthenticatedUser }, @Body() dto: CheckoutDto) {
    return this.subscriptionsService.createCheckout(req.user.sub, dto.planCode, dto.billingPeriod);
  }

  @Post('webhooks/payments/:provider')
  @ApiOperation({ summary: 'Verify signed payment webhook and reconcile subscription' })
  webhook(
    @Param('provider') provider: string,
    @Headers('x-webhook-signature') signature: string | undefined,
    @Body()
    body: {
      eventId: string;
      eventType: string;
      userId: string;
      planCode: 'PREMIUM' | 'PRO';
      billingPeriod: 'MONTHLY' | 'ANNUAL';
      paymentStatus: 'CAPTURED' | 'FAILED';
    },
  ) {
    return this.subscriptionsService.handlePaymentWebhook(provider, signature, body);
  }
}
