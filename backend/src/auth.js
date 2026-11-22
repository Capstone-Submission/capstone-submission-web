import crypto from 'node:crypto'
import { Router } from 'express'
import { rateLimit } from 'express-rate-limit'
import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import { z } from 'zod'
import { transaction, audit } from './db.js'
import { HttpError } from './errors.js'
import { parse, passwordSchema } from './validation.js'

const REFRESH_COOKIE_NAME = 'refresh_token'
const REFRESH_TTL_DAYS = 7
const REFRESH_MAX_AGE_MS = REFRESH_TTL_DAYS * 24 * 60 * 60 * 1000
const ACCESS_EXPIRES_IN_SECONDS = 900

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

const optionalRefreshBodySchema = z
  .strictObject({
    refreshToken: z.string().min(1).max(500).optional(),
  })
  .optional()

const changePasswordSchema = z.strictObject({
  current_password: z
    .string()
    .min(1)
    .refine(
      (value) => Buffer.byteLength(value, 'utf8') <= 72,
      'The password is too long.',
    ),
  new_password: passwordSchema,
})

function hashToken(rawToken) {
  return crypto.createHash('sha256').update(rawToken).digest('hex')
}

function cookieOptions() {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/api/auth',
  }
}

function setRefreshCookie(response, refreshToken) {
  response.cookie(REFRESH_COOKIE_NAME, refreshToken, {
    ...cookieOptions(),
    maxAge: REFRESH_MAX_AGE_MS,
  })
}

function clearRefreshCookie(response) {
  response.clearCookie(REFRESH_COOKIE_NAME, cookieOptions())
}

function formatPublicUser(account) {
  return {
    id: account.id,
    student_staff_id: account.student_staff_id,
    name: account.name,
    role: account.role,
    study_program_id: account.study_program_id,
    email: account.email,
  }
}

async function issueSessionTokens(clientOrPool, userId, secret) {
  const accessToken = jwt.sign({}, secret, {
    subject: String(userId),
    algorithm: 'HS256',
    expiresIn: ACCESS_EXPIRES_IN_SECONDS,
  })
  const refreshToken = crypto.randomBytes(48).toString('base64url')
  const tokenHash = hashToken(refreshToken)
  await clientOrPool.query(
    `INSERT INTO refresh_tokens (user_id, token_hash, expires_at)
    VALUES ($1, $2, NOW() + ($3 * INTERVAL '1 day'))`,
    [userId, tokenHash, REFRESH_TTL_DAYS],
  )
  return {
    accessToken,
    refreshToken,
    expiresIn: ACCESS_EXPIRES_IN_SECONDS,
  }
}

async function authenticateBearer(pool, secret, authHeader) {
  const match = /^Bearer (\S+)$/i.exec(authHeader || '')
  if (!match) {
    throw new HttpError(
      401,
      'UNAUTHENTICATED',
      'A valid access token is required.',
    )
  }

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
    `SELECT id, student_staff_id, name, role, study_program_id, email
    FROM users WHERE id = $1 AND is_active`,
    [userId],
  )
  if (!rows[0]) {
    throw new HttpError(401, 'UNAUTHENTICATED', 'The account is unavailable.')
  }
  return rows[0]
}

export function requireAuth(pool, secret) {
  return async (request, response, next) => {
    request.user = await authenticateBearer(
      pool,
      secret,
      request.get('authorization'),
    )
    next()
  }
}

export function requireSuperAdmin(pool, secret) {
  return async (request, response, next) => {
    const user = await authenticateBearer(
      pool,
      secret,
      request.get('authorization'),
    )
    if (user.role !== 'super_admin') {
      throw new HttpError(403, 'FORBIDDEN', 'Super Admin access is required.')
    }
    request.user = user
    next()
  }
}

export function authRouter(pool, secret) {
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
          email, password_hash, is_active
        FROM users WHERE student_staff_id = $1`,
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

      const tokens = await issueSessionTokens(pool, account.id, secret)
      setRefreshCookie(response, tokens.refreshToken)
      response.set('Cache-Control', 'no-store').json({
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
        expiresIn: tokens.expiresIn,
        user: formatPublicUser(account),
      })
    },
  )

  router.post('/refresh', async (request, response) => {
    const body = parse(optionalRefreshBodySchema, request.body)
    const rawRefreshToken =
      body?.refreshToken || request.cookies?.[REFRESH_COOKIE_NAME]
    if (!rawRefreshToken) {
      clearRefreshCookie(response)
      throw new HttpError(
        401,
        'UNAUTHENTICATED',
        'A valid refresh token is required.',
      )
    }

    const tokenHash = hashToken(rawRefreshToken)
    const outcome = await transaction(pool, async (client) => {
      const { rows } = await client.query(
        `SELECT rt.id AS token_id, rt.user_id, rt.expires_at,
          u.id, u.student_staff_id, u.name, u.role, u.study_program_id,
          u.email, u.is_active
        FROM refresh_tokens rt
        JOIN users u ON u.id = rt.user_id
        WHERE rt.token_hash = $1
        FOR UPDATE OF rt`,
        [tokenHash],
      )
      const record = rows[0]
      if (!record) return { valid: false }

      await client.query('DELETE FROM refresh_tokens WHERE id = $1', [
        record.token_id,
      ])

      const isExpired = new Date(record.expires_at) <= new Date()
      if (!record.is_active || isExpired) {
        return { valid: false }
      }

      const tokens = await issueSessionTokens(client, record.user_id, secret)
      return {
        valid: true,
        tokens,
        user: formatPublicUser(record),
      }
    })

    if (!outcome.valid) {
      clearRefreshCookie(response)
      throw new HttpError(
        401,
        'UNAUTHENTICATED',
        'The refresh token is invalid or expired.',
      )
    }

    setRefreshCookie(response, outcome.tokens.refreshToken)
    response.set('Cache-Control', 'no-store').json({
      accessToken: outcome.tokens.accessToken,
      refreshToken: outcome.tokens.refreshToken,
      expiresIn: outcome.tokens.expiresIn,
      user: outcome.user,
    })
  })

  router.post('/logout', async (request, response) => {
    const body = parse(optionalRefreshBodySchema, request.body)
    const rawRefreshToken =
      body?.refreshToken || request.cookies?.[REFRESH_COOKIE_NAME]
    const authHeader = request.get('authorization')

    let user = null
    if (authHeader) {
      user = await authenticateBearer(pool, secret, authHeader)
    }

    if (!user && !rawRefreshToken) {
      clearRefreshCookie(response)
      throw new HttpError(
        401,
        'UNAUTHENTICATED',
        'Authentication is required to log out.',
      )
    }

    if (rawRefreshToken) {
      const tokenHash = hashToken(rawRefreshToken)
      const deleted = user
        ? await pool.query(
            'DELETE FROM refresh_tokens WHERE token_hash = $1 AND user_id = $2 RETURNING id',
            [tokenHash, user.id],
          )
        : await pool.query(
            'DELETE FROM refresh_tokens WHERE token_hash = $1 RETURNING id',
            [tokenHash],
          )
      if (!user && deleted.rowCount === 0) {
        clearRefreshCookie(response)
        throw new HttpError(
          401,
          'UNAUTHENTICATED',
          'The refresh token is invalid or already revoked.',
        )
      }
    } else if (user) {
      await pool.query('DELETE FROM refresh_tokens WHERE user_id = $1', [
        user.id,
      ])
    }

    clearRefreshCookie(response)
    response.set('Cache-Control', 'no-store').json({ data: { loggedOut: true } })
  })

  router.post(
    '/change-password',
    requireAuth(pool, secret),
    async (request, response) => {
      const input = parse(changePasswordSchema, request.body)
      if (input.new_password === input.current_password) {
        throw new HttpError(
          400,
          'VALIDATION_ERROR',
          'The new password must be different from your current password.',
        )
      }

      const nextHash = await bcrypt.hash(input.new_password, 12)
      const outcome = await transaction(pool, async (client) => {
        const { rows } = await client.query(
          'SELECT id, password_hash, is_active FROM users WHERE id = $1 FOR UPDATE',
          [request.user.id],
        )
        const account = rows[0]
        if (!account?.is_active) {
          throw new HttpError(
            401,
            'UNAUTHENTICATED',
            'The account is unavailable.',
          )
        }
        const currentMatches = account.password_hash
          ? await bcrypt.compare(input.current_password, account.password_hash)
          : false
        if (!currentMatches) {
          return { invalidCurrent: true }
        }

        await client.query(
          'UPDATE users SET password_hash = $1 WHERE id = $2',
          [nextHash, account.id],
        )
        await client.query('DELETE FROM refresh_tokens WHERE user_id = $1', [
          account.id,
        ])
        await audit(
          client,
          account.id,
          'auth.password_changed',
          `users/${account.id}`,
        )
        return { invalidCurrent: false }
      })

      if (outcome.invalidCurrent) {
        throw new HttpError(
          400,
          'INVALID_CURRENT_PASSWORD',
          'Current password is incorrect.',
        )
      }

      clearRefreshCookie(response)
      response.set('Cache-Control', 'no-store').json({ data: { changed: true } })
    },
  )

  return router
}

export const loginRouter = authRouter
