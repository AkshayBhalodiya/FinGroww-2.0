import { NextFunction, Request, Response } from 'express';
import { randomUUID } from 'crypto';

export interface RequestWithTrace extends Request {
  traceId?: string;
}

export function requestIdMiddleware(req: RequestWithTrace, res: Response, next: NextFunction): void {
  const incoming = req.header('x-request-id');
  const traceId = incoming && incoming.trim().length > 0 ? incoming.trim() : randomUUID();
  req.traceId = traceId;
  res.setHeader('x-request-id', traceId);
  next();
}
