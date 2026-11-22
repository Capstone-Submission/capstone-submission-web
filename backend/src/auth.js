import { Router } from 'express'
import { rateLimit } from 'express-rate-limit'
import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import { z } from 'zod'
import { HttpError } from './errors.js'
import { parse } from './validation.js'

const missingAccountHash = bcrypt.hash('unused-missing-account-password', 12)
const loginSchema = z.strictObject({
  identifier: z.string().trim().min(1).max(50),
  password: z
    .string()
    .min(1)
    .refine(
      (value) => Buffer.byteLength(value, 'utf8') <= 72,
      'The password is too long.',
    ),
})

export function loginRouter(pool, secret) {
  const router = Router()
  router.post(
    '/login',
    rateLimit({
      windowMs: 15 * 60 * 1000,
      limit: 20,
      skipSuccessfulRequests: true,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      message: { message: 'Too many login attempts. Please try again later.' },
    }),
    async (request, response) => {
      const input = parse(loginSchema, request.body)
      const { rows } = await pool.query(
        `SELECT id, student_staff_id, name, role, study_program_id,
      email, password_hash, is_active FROM users WHERE student_staff_id = $1`,
        [input.identifier],
      )
      const account = rows[0]
      const passwordMatches = await bcrypt.compare(
        input.password,
        account?.password_hash || (await missingAccountHash),
      )
      if (!account?.is_active || !account.password_hash || !passwordMatches) {
        throw new HttpError(
          401,
          'INVALID_CREDENTIALS',
          'Invalid ID or password.',
        )
      }

      const accessToken = jwt.sign({}, secret, {
        subject: account.id,
        algorithm: 'HS256',
        expiresIn: '15m',
      })
      const user = {
        id: account.id,
        student_staff_id: account.student_staff_id,
        name: account.name,
        role: account.role,
        study_program_id: account.study_program_id,
        email: account.email,
      }
      response
        .set('Cache-Control', 'no-store')
        .json({ accessToken, expiresIn: 900, user })
    },
  )
  return router
}

export function requireSuperAdmin(pool, secret) {
  return async (request, response, next) => {
    const match = /^Bearer (\S+)$/i.exec(request.get('authorization') || '')
    if (!match)
      throw new HttpError(
        401,
        'UNAUTHENTICATED',
        'A valid access token is required.',
      )

    let claims
    try {
      claims = jwt.verify(match[1], secret, { algorithms: ['HS256'] })
    } catch {
      throw new HttpError(
        401,
        'UNAUTHENTICATED',
        'The access token is invalid or expired.',
      )
    }
    const userId = claims.sub ?? claims.userId ?? claims.id
    if (
      !/^[1-9]\d{0,18}$/.test(String(userId)) ||
      BigInt(userId) > 9223372036854775807n
    ) {
      throw new HttpError(
        401,
        'UNAUTHENTICATED',
        'The access token has no valid user identifier.',
      )
    }

    const { rows } = await pool.query(
      'SELECT id, role FROM users WHERE id = $1 AND is_active',
      [userId],
    )
    if (!rows[0])
      throw new HttpError(401, 'UNAUTHENTICATED', 'The account is unavailable.')
    if (rows[0].role !== 'super_admin')
      throw new HttpError(403, 'FORBIDDEN', 'Super Admin access is required.')
    request.user = rows[0]
    next()
  }
}
