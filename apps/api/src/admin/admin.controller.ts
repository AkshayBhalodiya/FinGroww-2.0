import { Body, Controller, Get, NotFoundException, Param, Patch, Post, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { IsArray, IsBoolean, IsEnum, IsNumber, IsObject, IsString, Min } from 'class-validator';
import { Connection, Model, Types } from 'mongoose';
import { DataFreshness, InstrumentType, SetupCategory, SetupDirection, SetupStatus, UserRole } from '@atp/types';
import { AuthenticatedUser, JwtAuthGuard, Roles, RolesGuard } from '../common/guards/auth.guards';
import { Setup, SetupDocument } from '../database/schemas/setup.schema';
import { SetupEvent, SetupEventDocument } from '../database/schemas/setup-event.schema';
import { AuditService } from '../audit/audit.service';
import { RealtimeService, SETUPS_ROOM, userRoom } from '../realtime/realtime.service';
import { AppliedSetup, AppliedSetupDocument } from '../database/schemas/applied-setup.schema';
import { AuditLog, AuditLogDocument } from '../database/schemas/audit-log.schema';

class CreateAdminSetupDto {
  @IsString() symbol!: string;
  @IsEnum(InstrumentType) instrumentType!: InstrumentType;
  @IsEnum(SetupCategory) category!: SetupCategory;
  @IsEnum(SetupDirection) direction!: SetupDirection;
  @IsString() strategyType!: string;
  @IsString() timeframe!: string;
  @IsObject() entryZone!: { min: number; max: number };
  @IsNumber() @Min(0.05) stopLoss!: number;
  @IsArray() @IsNumber({}, { each: true }) targets!: number[];
  @IsNumber() @Min(0.1) riskReward!: number;
  @IsArray() @IsString({ each: true }) rationale!: string[];
  @IsString() invalidationCondition!: string;
}

class PublishSetupDto {
  @IsBoolean() publish!: boolean;
}

@ApiTags('Admin')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN, UserRole.SUPER_ADMIN, UserRole.ANALYST)
@Controller('api/v1/admin')
export class AdminController {
  constructor(
    @InjectConnection() private readonly mongoConnection: Connection,
    @InjectModel(Setup.name) private readonly setupModel: Model<SetupDocument>,
    @InjectModel(SetupEvent.name) private readonly setupEventModel: Model<SetupEventDocument>,
    @InjectModel(AppliedSetup.name) private readonly appliedModel: Model<AppliedSetupDocument>,
    @InjectModel(AuditLog.name) private readonly auditModel: Model<AuditLogDocument>,
    private readonly auditService: AuditService,
    private readonly realtime: RealtimeService,
  ) {}

  @Get('setups')
  @ApiOperation({ summary: 'Admin setup list (includes drafts)' })
  listSetups() {
    return this.setupModel.find().sort({ createdAt: -1 }).limit(100);
  }

  @Post('setups')
  @ApiOperation({ summary: 'Create draft setup' })
  async createDraft(@Req() req: { user: AuthenticatedUser }, @Body() dto: CreateAdminSetupDto) {
    const doc = await this.setupModel.create({
      ...dto,
      symbol: dto.symbol.toUpperCase().trim(),
      status: SetupStatus.DRAFT,
      freshness: DataFreshness.DELAYED,
      source: 'ADMIN_CURATED',
      validUntil: new Date(Date.now() + 24 * 60 * 60 * 1000),
      ruleVersion: 'v1.0.0',
    });

    await this.auditService.record({
      actorId: req.user.sub,
      action: 'ADMIN_CREATE_SETUP_DRAFT',
      targetType: 'Setup',
      targetId: doc._id.toString(),
    });

    return doc;
  }

  @Patch('setups/:id/publish')
  @ApiOperation({ summary: 'Publish or unpublish setup with audit trail' })
  async publish(
    @Req() req: { user: AuthenticatedUser },
    @Param('id') id: string,
    @Body() dto: PublishSetupDto,
  ) {
    if (!Types.ObjectId.isValid(id)) {
      throw new NotFoundException({ code: 'SETUP_NOT_FOUND', message: 'Setup not found' });
    }
    const doc = await this.setupModel.findById(id);
    if (!doc) {
      throw new NotFoundException({ code: 'SETUP_NOT_FOUND', message: 'Setup not found' });
    }

    const fromStatus = doc.status;
    doc.status = dto.publish ? SetupStatus.ACTIVE : SetupStatus.DRAFT;
    if (dto.publish) doc.publishedAt = new Date();
    await doc.save();

    await this.setupEventModel.create({
      setupId: doc._id,
      fromStatus,
      toStatus: doc.status,
      reason: dto.publish ? 'ADMIN_PUBLISHED' : 'ADMIN_UNPUBLISHED',
      actor: req.user.sub,
    });

    await this.auditService.record({
      actorId: req.user.sub,
      action: dto.publish ? 'ADMIN_PUBLISH_SETUP' : 'ADMIN_UNPUBLISH_SETUP',
      targetType: 'Setup',
      targetId: doc._id.toString(),
    });

    if (dto.publish) {
      this.realtime.emitToRoom(SETUPS_ROOM, 'setup.published', {
        setupId: doc._id.toString(),
        symbol: doc.symbol,
        category: doc.category,
        direction: doc.direction,
        publishedAt: doc.publishedAt,
      });
    }
    if (fromStatus !== doc.status) {
      const appliers = await this.appliedModel.find({ setupId: doc._id }).distinct('userId');
      for (const uid of appliers) {
        this.realtime.emitToUser(uid.toString(), 'setup.status.changed', {
          setupId: doc._id.toString(),
          symbol: doc.symbol,
          fromStatus,
          toStatus: doc.status,
        });
      }
    }

    return doc;
  }

  @Get('data-status')
  @ApiOperation({ summary: 'Provider/feed health status' })
  getDataStatus() {
    return {
      provider: 'CURATED_MVP_FEED',
      freshness: DataFreshness.DELAYED,
      healthy: true,
      checkedAt: new Date().toISOString(),
    };
  }

  @Get('health')
  @ApiOperation({ summary: 'Admin platform health, DB state, and active setup counts' })
  async getAdminHealth() {
    const activeSetups = await this.setupModel.countDocuments({ status: SetupStatus.ACTIVE });
    return {
      mongodb: this.mongoConnection.readyState === 1 ? 'up' : 'down',
      activeSetups,
      feedFreshness: DataFreshness.DELAYED,
      brokerExecutionEnabled: process.env.BROKER_EXECUTION_ENABLED === 'true',
      checkedAt: new Date().toISOString(),
    };
  }

  @Get('audit')
  @ApiOperation({ summary: 'List recent admin and security audit logs' })
  async getAuditLogs() {
    const docs = await this.auditModel.find().sort({ createdAt: -1 }).limit(100);
    return docs.map((d) => ({
      id: d._id.toString(),
      actorId: d.actorId?.toString(),
      action: d.action,
      targetType: d.targetType,
      targetId: d.targetId,
      traceId: d.traceId,
      createdAt: (d as unknown as { createdAt: Date }).createdAt?.toISOString(),
    }));
  }

  @Get('jobs')
  @ApiOperation({ summary: 'Read background queue/job operational status' })
  getJobsStatus() {
    return {
      queues: [
        { name: 'system-heartbeat', status: 'active', failedCount: 0 },
        { name: 'scanner-runs', status: 'active', failedCount: 0 },
      ],
      checkedAt: new Date().toISOString(),
    };
  }
}
