import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Response } from 'express';
import { RequestWithTrace } from '../middleware/request-id.middleware';

@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(GlobalExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<RequestWithTrace>();
    const traceId = request?.traceId ?? 'unknown';

    let statusCode = HttpStatus.INTERNAL_SERVER_ERROR;
    let code = 'INTERNAL_SERVER_ERROR';
    let message = 'An unexpected error occurred';
    let details: unknown;

    if (exception instanceof HttpException) {
      statusCode = exception.getStatus();
      const res = exception.getResponse();
      if (typeof res === 'string') {
        message = res;
        code = HttpStatus[statusCode] ?? 'HTTP_ERROR';
      } else if (res && typeof res === 'object') {
        const body = res as Record<string, unknown>;
        message = Array.isArray(body.message)
          ? body.message.join('; ')
          : ((body.message as string) ?? exception.message);
        code = (body.code as string) ?? (HttpStatus[statusCode] ?? 'HTTP_ERROR');
        if (Array.isArray(body.message)) {
          details = body.message;
        } else if (body.details !== undefined) {
          details = body.details;
        }
      }
    } else if (exception instanceof Error) {
      this.logger.error(`[${traceId}] Unhandled error: ${exception.message}`, exception.stack);
    }

    response.status(statusCode).json({
      statusCode,
      code,
      message,
      ...(details !== undefined ? { details } : {}),
      traceId,
    });
  }
}
