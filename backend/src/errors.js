export class HttpError extends Error {
  constructor(status, code, message, details) {
    super(message)
    this.status = status
    this.code = code
    this.details = details
  }
}

export function errorHandler(error, request, response, next) {
  if (response.headersSent) return next(error)

  if (error.code === '23505') {
    error = new HttpError(
      409,
      'ALREADY_EXISTS',
      'A record with this identifier or name already exists.',
    )
  } else if (error.code === '23503') {
    error = new HttpError(
      409,
      'REFERENCE_CONFLICT',
      'A referenced record is missing, or this record is still in use.',
    )
  } else if (error.type === 'entity.parse.failed') {
    error = new HttpError(
      400,
      'INVALID_JSON',
      'The request body must contain valid JSON.',
    )
  } else if (error.type === 'entity.too.large') {
    error = new HttpError(
      413,
      'PAYLOAD_TOO_LARGE',
      'The request body is too large.',
    )
  }

  const status = error instanceof HttpError ? error.status : 500
  if (status === 500) console.error(error)
  const message =
    status === 500 ? 'An unexpected server error occurred.' : error.message
  response.status(status).json({
    message,
    error: {
      code: status === 500 ? 'INTERNAL_ERROR' : error.code,
      message,
      details: error.details,
    },
  })
}
