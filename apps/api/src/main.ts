import { Logger, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { GlobalExceptionFilter } from './common/filters/global-exception.filter';
import { ResponseEnvelopeInterceptor } from './common/interceptors/response-envelope.interceptor';
import { requestIdMiddleware } from './common/middleware/request-id.middleware';
import { findInsecureSecrets } from './config/secrets.guard';

async function bootstrap(): Promise<void> {
  const logger = new Logger('Bootstrap');
  // Phase 3 D1: refuse to start in production with a missing or dev-default secret (exit 1, before Nest is created).
  const insecure = findInsecureSecrets(process.env);
  if (insecure.length > 0) {
    logger.error(`Refusing to start in production: missing or default secrets: ${insecure.join(', ')}`);
    process.exit(1);
  }

  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  const configService = app.get(ConfigService);

  app.set('trust proxy', 1);
  app.use(helmet());
  app.use(requestIdMiddleware);

  app.enableCors({
    origin: configService.get<string[]>('corsOrigins', ['http://localhost:3000']),
    credentials: true,
  });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  app.useGlobalFilters(new GlobalExceptionFilter());
  app.useGlobalInterceptors(new ResponseEnvelopeInterceptor());

  const swaggerConfig = new DocumentBuilder()
    .setTitle('AI Trading Intelligence Platform API')
    .setDescription('AI Trading Intelligence Platform REST API (v1)')
    .setVersion('1.0')
    .addBearerAuth()
    .build();
  const document = SwaggerModule.createDocument(app, swaggerConfig);
  SwaggerModule.setup('docs', app, document);

  const port = configService.get<number>('port', 4000);
  await app.listen(port);
  logger.log(`API running on http://localhost:${port} (Swagger at /docs)`);
}

bootstrap();
