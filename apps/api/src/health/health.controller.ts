import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { ConfigService } from '@nestjs/config';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Connection } from 'mongoose';
import Redis from 'ioredis';
import { HealthStatus } from '@atp/types';

@ApiTags('Health')
@Controller()
export class HealthController {
  constructor(
    @InjectConnection() private readonly mongoConnection: Connection,
    private readonly configService: ConfigService,
  ) {}

  @Get('health')
  @ApiOperation({ summary: 'Liveness check' })
  getHealth(): HealthStatus {
    return {
      status: 'ok',
      timestamp: new Date().toISOString(),
      service: 'atp-api',
    };
  }

  @Get('ready')
  @ApiOperation({ summary: 'Readiness check for MongoDB and Redis dependencies' })
  async getReady(): Promise<HealthStatus> {
    const mongoUp = this.mongoConnection.readyState === 1;
    let redisUp = false;

    const redis = new Redis({
      host: this.configService.get<string>('redisHost', 'localhost'),
      port: this.configService.get<number>('redisPort', 6379),
      password: this.configService.get<string>('redisPassword'),
      lazyConnect: true,
      maxRetriesPerRequest: 1,
      connectTimeout: 1500,
    });

    try {
      await redis.connect();
      const pong = await redis.ping();
      redisUp = pong === 'PONG';
    } catch {
      redisUp = false;
    } finally {
      redis.disconnect();
    }

    const result: HealthStatus = {
      status: mongoUp && redisUp ? 'ok' : 'degraded',
      timestamp: new Date().toISOString(),
      service: 'atp-api',
      dependencies: {
        mongodb: mongoUp ? 'up' : 'down',
        redis: redisUp ? 'up' : 'down',
      },
    };

    if (!mongoUp || !redisUp) {
      throw new ServiceUnavailableException({
        code: 'DEPENDENCY_NOT_READY',
        message: 'One or more dependencies are unavailable',
        details: result,
      });
    }

    return result;
  }
}
