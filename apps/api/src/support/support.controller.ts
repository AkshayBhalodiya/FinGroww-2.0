import { Body, Controller, Get, Param, Post, Query, Req, UseGuards, BadRequestException } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { UserRole } from '@atp/types';
import { AuthenticatedUser, JwtAuthGuard, Roles, RolesGuard } from '../common/guards/auth.guards';
import { TICKET_STATUSES, TicketStatus } from '../database/schemas/support-ticket.schema';
import { CreateTicketDto, ReplyTicketDto } from './dto/support.dto';
import { SupportService } from './support.service';

@ApiTags('support')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('api/v1/support/tickets')
export class SupportController {
  constructor(private readonly support: SupportService) {}

  @Post()
  @ApiOperation({ summary: 'Open a support ticket' })
  create(@Req() req: { user: AuthenticatedUser }, @Body() dto: CreateTicketDto) {
    return this.support.createTicket(req.user.sub, dto);
  }

  @Get()
  @ApiOperation({ summary: 'List my support tickets' })
  list(@Req() req: { user: AuthenticatedUser }) {
    return this.support.listOwnTickets(req.user.sub);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Read one of my support tickets' })
  get(@Req() req: { user: AuthenticatedUser }, @Param('id') id: string) {
    return this.support.getOwnTicket(req.user.sub, id);
  }
}

@ApiTags('admin-support')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.SUPPORT, UserRole.ADMIN, UserRole.SUPER_ADMIN)
@Controller('api/v1/admin/support/tickets')
export class AdminSupportController {
  constructor(private readonly support: SupportService) {}

  @Get()
  @ApiOperation({ summary: 'Support desk: all tickets, optionally by status' })
  list(@Query('status') status?: string) {
    if (status !== undefined && !(TICKET_STATUSES as readonly string[]).includes(status)) {
      throw new BadRequestException({ code: 'INVALID_STATUS', message: 'Unknown ticket status' });
    }
    return this.support.listAllTickets(status as TicketStatus | undefined);
  }

  @Post(':id/reply')
  @ApiOperation({ summary: 'Support desk: reply to a ticket (sets ANSWERED)' })
  reply(@Req() req: { user: AuthenticatedUser }, @Param('id') id: string, @Body() dto: ReplyTicketDto) {
    return this.support.replyAsStaff(req.user.sub, id, dto.body);
  }
}
