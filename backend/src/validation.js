import { z } from 'zod'
import { HttpError } from './errors.js'

export const idSchema = z
  .union([z.string(), z.number().int().positive().safe()])
  .transform(String)
  .pipe(
    z
      .string()
      .refine(
        (value) =>
          /^[1-9]\d{0,18}$/.test(value) &&
          BigInt(value) <= 9223372036854775807n,
        'Use a positive database ID.',
      ),
  )

export const passwordSchema = z
  .string()
  .min(8)
  .refine(
    (value) => Buffer.byteLength(value, 'utf8') <= 72,
    'A password must not exceed 72 UTF-8 bytes.',
  )

export const paginationShape = {
  page: z.coerce.number().int().min(1).max(1000000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
}

export function parse(schema, input) {
  const result = schema.safeParse(input)
  if (!result.success) {
    throw new HttpError(
      400,
      'VALIDATION_ERROR',
      'Check the supplied fields.',
      result.error.issues.map((issue) => ({
        field: issue.path.join('.'),
        message: issue.message,
      })),
    )
  }
  return result.data
}

export function pageResponse(response, rows, total, { page, limit }) {
  response.json({
    data: rows,
    pagination: {
      page,
      limit,
      total: Number(total),
      pages: Math.ceil(Number(total) / limit),
    },
  })
}

export function requireRow(result) {
  if (!result.rows[0])
    throw new HttpError(404, 'NOT_FOUND', 'The requested record was not found.')
  return result.rows[0]
}
