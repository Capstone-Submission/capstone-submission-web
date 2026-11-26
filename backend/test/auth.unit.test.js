import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import crypto from 'node:crypto'
import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import { createApp } from '../src/app.js'

const JWT_SECRET = 'unit-test-secret'

function createMockPool() {
  const state = {
    users: [],
    refreshTokens: [],
    auditLogs: [],
    nextTokenId: 1,
  }

  function query(sql, params = []) {
    const normalized = sql.replace(/\s+/g, ' ').trim()

    if (
      normalized === 'BEGIN' ||
      normalized === 'COMMIT' ||
      normalized === 'ROLLBACK'
    ) {
      return Promise.resolve({ rows: [], rowCount: 0 })
    }

    if (normalized.includes('FROM users WHERE student_staff_id = $1')) {
      const user = state.users.find((u) => u.student_staff_id === params[0])
      return Promise.resolve({
        rows: user ? [{ ...user }] : [],
        rowCount: user ? 1 : 0,
      })
    }

    if (normalized.includes('FROM users WHERE id = $1 AND is_active')) {
      const user = state.users.find(
        (u) => String(u.id) === String(params[0]) && u.is_active,
      )
      return Promise.resolve({
        rows: user ? [{ ...user }] : [],
        rowCount: user ? 1 : 0,
      })
    }

    if (
      normalized.includes(
        'SELECT id, password_hash, is_active FROM users WHERE id = $1',
      )
    ) {
      const user = state.users.find((u) => String(u.id) === String(params[0]))
      return Promise.resolve({
        rows: user
          ? [
              {
                id: user.id,
                password_hash: user.password_hash,
                is_active: user.is_active,
              },
            ]
          : [],
        rowCount: user ? 1 : 0,
      })
    }

    if (normalized.startsWith('INSERT INTO refresh_tokens')) {
      const days = Number(params[2])
      const expiresAt = new Date(Date.now() + days * 24 * 60 * 60 * 1000)
      const row = {
        id: String(state.nextTokenId++),
        user_id: String(params[0]),
        token_hash: params[1],
        expires_at: expiresAt.toISOString(),
      }
      state.refreshTokens.push(row)
      return Promise.resolve({ rows: [row], rowCount: 1 })
    }

    if (normalized.includes('FROM refresh_tokens rt JOIN users u')) {
      const token = state.refreshTokens.find((t) => t.token_hash === params[0])
      if (!token) return Promise.resolve({ rows: [], rowCount: 0 })
      const user = state.users.find(
        (u) => String(u.id) === String(token.user_id),
      )
      if (!user) return Promise.resolve({ rows: [], rowCount: 0 })
      return Promise.resolve({
        rows: [
          {
            token_id: token.id,
            user_id: token.user_id,
            expires_at: token.expires_at,
            ...user,
          },
        ],
        rowCount: 1,
      })
    }

    if (normalized === 'DELETE FROM refresh_tokens WHERE id = $1') {
      const before = state.refreshTokens.length
      state.refreshTokens = state.refreshTokens.filter(
        (t) => String(t.id) !== String(params[0]),
      )
      return Promise.resolve({
        rows: [],
        rowCount: before - state.refreshTokens.length,
      })
    }

    if (normalized.startsWith('DELETE FROM refresh_tokens WHERE token_hash = $1 AND user_id = $2')) {
      const removed = state.refreshTokens.filter(
        (t) =>
          t.token_hash === params[0] && String(t.user_id) === String(params[1]),
      )
      state.refreshTokens = state.refreshTokens.filter(
        (t) =>
          !(
            t.token_hash === params[0] &&
            String(t.user_id) === String(params[1])
          ),
      )
      return Promise.resolve({
        rows: removed.map((r) => ({ id: r.id })),
        rowCount: removed.length,
      })
    }

    if (normalized.startsWith('DELETE FROM refresh_tokens WHERE token_hash = $1')) {
      const removed = state.refreshTokens.filter(
        (t) => t.token_hash === params[0],
      )
      state.refreshTokens = state.refreshTokens.filter(
        (t) => t.token_hash !== params[0],
      )
      return Promise.resolve({
        rows: removed.map((r) => ({ id: r.id })),
        rowCount: removed.length,
      })
    }

    if (normalized === 'DELETE FROM refresh_tokens WHERE user_id = $1') {
      const before = state.refreshTokens.length
      state.refreshTokens = state.refreshTokens.filter(
        (t) => String(t.user_id) !== String(params[0]),
      )
      return Promise.resolve({
        rows: [],
        rowCount: before - state.refreshTokens.length,
      })
    }

    if (normalized === 'UPDATE users SET password_hash = $1 WHERE id = $2') {
      const user = state.users.find((u) => String(u.id) === String(params[1]))
      if (user) user.password_hash = params[0]
      return Promise.resolve({ rows: [], rowCount: user ? 1 : 0 })
    }

    if (normalized.startsWith('INSERT INTO audit_logs')) {
      state.auditLogs.push({
        user_id: params[0],
        action: params[1],
        target: params[2],
        details: params[3],
      })
      return Promise.resolve({ rows: [], rowCount: 1 })
    }

    if (normalized.startsWith('SELECT COUNT(*) FROM projects p')) {
      state.lastPublicQuery = { sql: normalized, params }
      return Promise.resolve({ rows: [{ count: '0' }], rowCount: 1 })
    }

    if (normalized.includes('FROM projects p JOIN periods pe')) {
      return Promise.resolve({ rows: [], rowCount: 0 })
    }

    throw new Error(`Unhandled mock query: ${normalized}`)
  }

  return {
    state,
    query,
    connect: async () => ({
      query,
      release() {},
    }),
  }
}

let mockPool
let server
let baseUrl

before(async () => {
  mockPool = createMockPool()
  const hash = await bcrypt.hash('InitialPass123!', 4)
  mockPool.state.users.push({
    id: '1',
    student_staff_id: 'STU-001',
    name: 'Test Student',
    role: 'student',
    study_program_id: '1',
    email: 'stu001@student.president.ac.id',
    password_hash: hash,
    is_active: true,
  })
  server = createApp({
    pool: mockPool,
    config: { jwtSecret: JWT_SECRET, corsOrigin: 'http://localhost:5173' },
  }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  baseUrl = `http://127.0.0.1:${server.address().port}/api`
})

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve))
})

async function call(method, path, body, token, cookie) {
  const response = await fetch(baseUrl + path, {
    method,
    headers: {
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(cookie ? { Cookie: cookie } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await response.text()
  return {
    status: response.status,
    headers: response.headers,
    body: text ? JSON.parse(text) : null,
  }
}

test('auth unit: login sets refresh cookie, refresh rotates token, and logout revokes it', async () => {
  const login = await call('POST', '/auth/login', {
    identifier: 'STU-001',
    password: 'InitialPass123!',
  })
  assert.equal(login.status, 200)
  assert.ok(login.body.accessToken)
  assert.ok(login.body.refreshToken)
  assert.equal(login.body.expiresIn, 900)
  const setCookie = login.headers.get('set-cookie') || ''
  assert.match(setCookie, /refresh_token=/)
  assert.match(setCookie, /HttpOnly/i)
  const cookieHeader = setCookie.split(';')[0]

  const refreshed = await call('POST', '/auth/refresh', undefined, null, cookieHeader)
  assert.equal(refreshed.status, 200)
  assert.ok(refreshed.body.accessToken)
  assert.notEqual(refreshed.body.refreshToken, login.body.refreshToken)
  const verified = jwt.verify(refreshed.body.accessToken, JWT_SECRET)
  assert.equal(verified.sub, '1')

  // Reusing old refresh token fails
  const reuse = await call('POST', '/auth/refresh', {
    refreshToken: login.body.refreshToken,
  })
  assert.equal(reuse.status, 401)

  // Unauthenticated logout fails
  const unauthLogout = await call('POST', '/auth/logout')
  assert.equal(unauthLogout.status, 401)

  // Logout revokes the new refresh token
  const newCookie = (refreshed.headers.get('set-cookie') || '').split(';')[0]
  const logout = await call(
    'POST',
    '/auth/logout',
    undefined,
    refreshed.body.accessToken,
    newCookie,
  )
  assert.equal(logout.status, 200)
  assert.equal(logout.body.data.loggedOut, true)

  const afterLogoutRefresh = await call(
    'POST',
    '/auth/refresh',
    { refreshToken: refreshed.body.refreshToken },
  )
  assert.equal(afterLogoutRefresh.status, 401)
})

test('auth unit: refresh rejects expired tokens and cleans them up', async () => {
  const raw = 'expired-token-sample'
  mockPool.state.refreshTokens.push({
    id: '99',
    user_id: '1',
    token_hash: crypto.createHash('sha256').update(raw).digest('hex'),
    expires_at: new Date(Date.now() - 60000).toISOString(),
  })

  const response = await call('POST', '/auth/refresh', { refreshToken: raw })
  assert.equal(response.status, 401)
  assert.equal(
    mockPool.state.refreshTokens.some((t) => t.id === '99'),
    false,
  )
})

test('auth unit: change-password verifies current password, updates hash, audits, and revokes refresh tokens', async () => {
  assert.equal(
    (
      await call('POST', '/auth/change-password', {
        current_password: 'InitialPass123!',
        new_password: 'UpdatedPass123!',
      })
    ).status,
    401,
  )

  const login = await call('POST', '/auth/login', {
    identifier: 'STU-001',
    password: 'InitialPass123!',
  })

  assert.equal(
    (
      await call(
        'POST',
        '/auth/change-password',
        {
          current_password: 'WrongPassword!',
          new_password: 'UpdatedPass123!',
        },
        login.body.accessToken,
      )
    ).status,
    400,
  )

  assert.equal(
    (
      await call(
        'POST',
        '/auth/change-password',
        {
          current_password: 'InitialPass123!',
          new_password: 'InitialPass123!',
        },
        login.body.accessToken,
      )
    ).status,
    400,
  )

  const changed = await call(
    'POST',
    '/auth/change-password',
    {
      current_password: 'InitialPass123!',
      new_password: 'UpdatedPass123!',
    },
    login.body.accessToken,
  )
  assert.equal(changed.status, 200)
  assert.equal(changed.body.data.changed, true)
  assert.equal(mockPool.state.refreshTokens.length, 0)
  assert.equal(
    mockPool.state.auditLogs.at(-1).action,
    'auth.password_changed',
  )

  const relogin = await call('POST', '/auth/login', {
    identifier: 'STU-001',
    password: 'UpdatedPass123!',
  })
  assert.equal(relogin.status, 200)
})

test('public unit: year filter validates 4-digit year and passes numeric parameter to SQL', async () => {
  assert.equal((await call('GET', '/public/projects?year=abc')).status, 400)
  assert.equal((await call('GET', '/public/projects?year=')).status, 400)

  const valid = await call('GET', '/public/projects?year=2025')
  assert.equal(valid.status, 200)
  assert.ok(mockPool.state.lastPublicQuery.params.includes(2025))
})
