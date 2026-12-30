import type { ErrorRequestHandler, RequestHandler } from 'express';
import { ZodError } from 'zod';
import { log } from './logger.js';

export class HttpError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public extra: Record<string, unknown> = {},
  ) {
    super(message);
  }
}
export const notFound = (what = 'Resource') => new HttpError(404, 'not_found', `${what} not found`);
export const forbidden = (msg = 'You do not have permission for this action') =>
  new HttpError(403, 'forbidden', msg);
export const unauthenticated = (msg = 'Authentication required', code = 'unauthenticated') =>
  new HttpError(401, code, msg);
export const badRequest = (msg: string, extra?: Record<string, unknown>) =>
  new HttpError(400, 'invalid_request', msg, extra);

/** Wrap async route handlers so rejections reach the error handler. */
export const wrap =
  (fn: (...a: Parameters<RequestHandler>) => Promise<unknown>): RequestHandler =>
  (req, res, next) => {
    fn(req, res, next).catch(next);
  };

export const notFoundHandler: RequestHandler = (_req, res) => {
  res.status(404).json({ success: false, error: { code: 'not_found', message: 'No such endpoint' } });
};

export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  if (res.headersSent) {
    log.error('reply_cut_off', { requestId: req.requestId, error: (err as Error)?.message?.slice(0, 200) });
    return void res.end(); // a reply that broke half way must not keep the visitor waiting
  }
  if (err instanceof HttpError) {
    if (typeof err.extra.retryAfterSeconds === 'number')
      res.setHeader('Retry-After', String(err.extra.retryAfterSeconds));
    return void res
      .status(err.status)
      .json({ success: false, error: { code: err.code, message: err.message, ...err.extra } });
  }
  if (err instanceof ZodError) {
    return void res.status(422).json({
      success: false,
      error: {
        code: 'validation_failed',
        message: 'Request validation failed',
        issues: err.issues.map(i => ({ path: i.path.join('.'), message: i.message })),
      },
    });
  }
  if ((err as { type?: string }).type === 'entity.too.large') {
    return void res
      .status(413)
      .json({ success: false, error: { code: 'payload_too_large', message: 'Request body too large' } });
  }
  if ((err as { type?: string }).type === 'entity.parse.failed') {
    return void res
      .status(400)
      .json({ success: false, error: { code: 'invalid_json', message: 'Malformed JSON body' } });
  }
  const code = (err as { code?: string }).code;
  if (code === '22021' || code === '22P05')
    return void res.status(400).json({
      success: false,
      error: { code: 'invalid_text', message: 'The text holds characters that cannot be stored' },
    });
  if (code === '23505')
    return void res
      .status(409)
      .json({ success: false, error: { code: 'already_exists', message: 'This was already stored' } });
  // Never leak internals (SQL text, stack traces) to clients.
  log.error('unhandled_error', { path: req.path, method: req.method, error: (err as Error)?.message });
  res
    .status(500)
    .json({ success: false, error: { code: 'internal_error', message: 'Unexpected server error' } });
};
