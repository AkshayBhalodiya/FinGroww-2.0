import { Body, Controller, Delete, Get, Param, Post, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsOptional, IsString, MinLength } from 'class-validator';
import { AuthenticatedUser, JwtAuthGuard } from '../common/guards/auth.guards';
import { AssistantService } from './assistant.service';

class SendAssistantMessageDto {
  @IsString() @MinLength(1) message!: string;
  @IsOptional() @IsString() conversationId?: string;
}

@ApiTags('AI Assistant')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('api/v1/assistant')
export class AssistantController {
  constructor(private readonly assistantService: AssistantService) {}

  @Post('messages')
  @ApiOperation({ summary: 'Ask grounded AI Assistant with source citations and timestamps' })
  sendMessage(@Req() req: { user: AuthenticatedUser }, @Body() dto: SendAssistantMessageDto) {
    return this.assistantService.sendMessage(req.user.sub, dto.message, dto.conversationId);
  }

  @Get('conversations')
  @ApiOperation({ summary: 'List user assistant conversations' })
  list(@Req() req: { user: AuthenticatedUser }) {
    return this.assistantService.listConversations(req.user.sub);
  }

  @Get('conversations/:id')
  @ApiOperation({ summary: 'Read conversation history' })
  getOne(@Req() req: { user: AuthenticatedUser }, @Param('id') id: string) {
    return this.assistantService.getConversation(req.user.sub, id);
  }

  @Delete('conversations/:id')
  @ApiOperation({ summary: 'Delete conversation' })
  remove(@Req() req: { user: AuthenticatedUser }, @Param('id') id: string) {
    return this.assistantService.deleteConversation(req.user.sub, id);
  }
}
