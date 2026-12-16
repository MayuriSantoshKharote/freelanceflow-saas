const { ZodError } = require('zod');
const { AppError } = require('../lib/errors');

function errorHandler(err, _req, res, _next) {
  if (err instanceof ZodError) {
    return res.status(400).json({
      error: 'Validation failed',
      code: 'VALIDATION_ERROR',
      details: err.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      })),
    });
  }

  if (err instanceof AppError) {
    return res.status(err.statusCode).json({
      error: err.message,
      code: err.code,
      ...(err.details ? { details: err.details } : {}),
    });
  }

  // Catch bad JSON payloads
  if (err && err.type === 'entity.parse.failed') {
    return res.status(400).json({
      error: 'Malformed JSON request body',
      code: 'INVALID_JSON',
    });
  }

  // Map common Prisma errors to HTTP statuses without leaking DB details
  if (err && typeof err.code === 'string') {
    if (err.code === 'P2002') {
      return res.status(409).json({
        error: 'A record with these unique details already exists',
        code: 'CONFLICT',
      });
    }
    if (err.code === 'P2025') {
      return res.status(404).json({
        error: 'Resource not found',
        code: 'NOT_FOUND',
      });
    }
    if (err.code === 'P2003') {
      return res.status(409).json({
        error: 'Operation blocked by related records',
        code: 'RELATION_CONFLICT',
      });
    }
  }

  return res.status(500).json({
    error: 'Internal server error',
    code: 'INTERNAL_ERROR',
  });
}

module.exports = { errorHandler };
