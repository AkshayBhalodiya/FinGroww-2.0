import { Logger, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { GlobalExceptionFilter } from './common/filters/global-exception.filter';
import { ResponseEnvelopeInterceptor } from './common/interceptors/response-envelope.interceptor';
import { requestIdMiddleware } from './common/middleware/request-id.middleware';

async function bootstrap(): Promise<void> {
  const logger = new Logger('Bootstrap');
  const app = await NestFactory.create(AppModule);
  const configService = app.get(ConfigService);

  if (configService.get<string>('nodeEnv') === 'production') {
    const weak = ['jwtAccessSecret', 'jwtRefreshSecret'].filter((k) =>
      String(configService.get<string>(k) ?? '').startsWith('dev-'),
    );
    if (weak.length > 0) {
      throw new Error(`Refusing to start in production with default secrets: ${weak.join(', ')}`);
    }
  }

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
