import { Body, Controller, Param, Post, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsIn, IsObject, IsString, MaxLength, MinLength } from 'class-validator';
import { UserRole } from '@atp/types';
import { AuthenticatedUser, JwtAuthGuard, Roles, RolesGuard } from '../common/guards/auth.guards';
import { APPROVAL_ACTIONS, ApprovalAction } from '../database/schemas/approval.schema';
import { ApprovalsService } from './approvals.service';

class ProposeApprovalDto {
  @IsIn(APPROVAL_ACTIONS as unknown as string[])
  action!: ApprovalAction;

  @IsObject()
  payload!: Record<string, unknown>;
}

class RejectApprovalDto {
  @IsString()
  @MinLength(3)
  @MaxLength(300)
  reason!: string;
}

@ApiTags('admin-approvals')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('admin/approvals')
export class ApprovalsController {
  constructor(private readonly approvals: ApprovalsService) {}

  @Post()
  @Roles(UserRole.ADMIN, UserRole.SUPER_ADMIN)
  @ApiOperation({ summary: 'Propose a role change to ADMIN/SUPER_ADMIN or a manual subscription grant' })
  propose(@Req() req: { user: AuthenticatedUser }, @Body() dto: ProposeApprovalDto) {
    return this.approvals.propose(req.user, dto.action, dto.payload);
  }

  @Post(':id/approve')
  @Roles(UserRole.SUPER_ADMIN)
  @ApiOperation({ summary: 'Approve and apply a pending request (a different super admin than the proposer)' })
  approve(@Req() req: { user: AuthenticatedUser }, @Param('id') id: string) {
    return this.approvals.approve(req.user, id);
  }

  @Post(':id/reject')
  @Roles(UserRole.SUPER_ADMIN)
  @ApiOperation({ summary: 'Reject a pending request with a reason' })
  reject(@Req() req: { user: AuthenticatedUser }, @Param('id') id: string, @Body() dto: RejectApprovalDto) {
    return this.approvals.reject(req.user, id, dto.reason);
  }
}
