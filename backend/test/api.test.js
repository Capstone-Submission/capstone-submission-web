import { before, after, test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import jwt from 'jsonwebtoken'
import bcrypt from 'bcryptjs'
import { createPool } from '../src/db.js'
import { createApp } from '../src/app.js'
import { migrate } from '../scripts/migrate.js'
import { seed } from '../scripts/seed.js'
import '../src/config.js'

const connectionString =
  process.env.TEST_DATABASE_URL ||
  'postgres://capstone:capstone@localhost:5432/capstone'
const schema = `test_public_admin_${process.pid}_${Date.now()}`
const setup = createPool(connectionString)
const pool = createPool(connectionString, {
  options: `-c search_path=${schema}`,
})
const config = {
  jwtSecret: 'integration-test-secret',
  corsOrigin: 'http://localhost:5173',
}
let samples
let server
let baseUrl
let adminToken
let upstreamMode = 'success'

const sign = (id, claims = {}) =>
  jwt.sign(claims, config.jwtSecret, {
    subject: String(id),
    algorithm: 'HS256',
    expiresIn: '15m',
  })

async function request(method, path, body, token = adminToken, headers = {}) {
  const result = await fetch(baseUrl + path, {
    method,
    headers: {
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body:
      body === undefined
        ? undefined
        : typeof body === 'string'
          ? body
          : JSON.stringify(body),
  })
  const text = await result.text()
  return { status: result.status, body: text ? JSON.parse(text) : null }
}

before(async () => {
  await setup.query(`CREATE SCHEMA ${schema}`)
  await migrate(pool)
  samples = await seed(pool)
  adminToken = sign(samples.users['DUMMY-ADMIN'])
  const campusFetch = async () => {
    if (upstreamMode === 'failure')
      throw new Error('Simulated upstream failure')
    if (upstreamMode === 'invalid')
      return new Response(JSON.stringify({ unexpected: true }))
    return new Response(
      JSON.stringify({
        students: [
          {
            student_staff_id: 'TEST-SYNC-1',
            name: 'Synced Student',
            study_program_id: samples.programs.Informatika,
          },
        ],
      }),
    )
  }
  server = createApp({ pool, config, campusFetch }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  baseUrl = `http://127.0.0.1:${server.address().port}/api`
})

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve))
  await pool.end()
  await setup.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`)
  await setup.end()
})

test('migrations and dummy seed are repeatable and preserve existing account passwords', async () => {
  await migrate(pool)
  await seed(pool, 'DifferentDemoPassword!')
  const counts = await pool.query(
    'SELECT (SELECT COUNT(*) FROM projects) AS projects, (SELECT COUNT(*) FROM users) AS users',
  )
  assert.equal(counts.rows[0].projects, '8')
  assert.equal(counts.rows[0].users, '13')
  const { rows } = await pool.query(
    'SELECT password_hash FROM users WHERE id = $1',
    [samples.users['DUMMY-ADMIN']],
  )
  assert(await bcrypt.compare('CapstoneDemo123!', rows[0].password_hash))
})

test('migration upgrades the original teammate schema without replacing existing records', async () => {
  const legacySchema = `${schema}_legacy`
  await setup.query(`CREATE SCHEMA ${legacySchema}`)
  const legacyPool = createPool(connectionString, {
    options: `-c search_path=${legacySchema}`,
  })
  try {
    await legacyPool.query(
      await readFile(
        new URL('../../database/database.sql', import.meta.url),
        'utf8',
      ),
    )
    await legacyPool.query(
      "INSERT INTO users (student_staff_id, name, role) VALUES ('LEGACY', 'Existing User', 'staff')",
    )
    await migrate(legacyPool)
    const { rows } = await legacyPool.query(
      "SELECT name, is_active, password_hash FROM users WHERE student_staff_id = 'LEGACY'",
    )
    assert.deepEqual(rows[0], {
      name: 'Existing User',
      is_active: true,
      password_hash: null,
    })
  } finally {
    await legacyPool.end()
    await setup.query(`DROP SCHEMA ${legacySchema} CASCADE`)
  }
})

test('login accepts seeded accounts and returns a token with database identity and no password fields', async () => {
  for (const identifier of [
    'DUMMY-ADMIN',
    'DUMMY-STAFF-1',
    'DUMMY-STUDENT-1',
  ]) {
    const result = await request(
      'POST',
      '/auth/login',
      { identifier, password: 'CapstoneDemo123!' },
      null,
    )
    assert.equal(result.status, 200)
    assert.equal(result.body.user.student_staff_id, identifier)
    assert.equal(result.body.expiresIn, 900)
    assert(!JSON.stringify(result.body).includes('password'))
    const claims = jwt.verify(result.body.accessToken, config.jwtSecret, {
      algorithms: ['HS256'],
    })
    assert.equal(claims.sub, samples.users[identifier])
    assert.equal(claims.exp - claims.iat, 900)
    const adminResult = await request(
      'GET',
      '/admin/users',
      undefined,
      result.body.accessToken,
    )
    assert.equal(adminResult.status, identifier === 'DUMMY-ADMIN' ? 200 : 403)
  }
})

test('login rejects wrong passwords, unknown or inactive accounts and incomplete credentials', async () => {
  const invalidPassword = await request(
    'POST',
    '/auth/login',
    { identifier: 'DUMMY-ADMIN', password: 'wrong-password' },
    null,
  )
  const unknown = await request(
    'POST',
    '/auth/login',
    { identifier: 'MISSING-ACCOUNT', password: 'CapstoneDemo123!' },
    null,
  )
  assert.equal(invalidPassword.status, 401)
  assert.equal(unknown.status, 401)
  assert.deepEqual(invalidPassword.body, unknown.body)
  assert.equal(
    (await request('POST', '/auth/login', { identifier: 'DUMMY-ADMIN' }, null))
      .status,
    400,
  )
  const userId = samples.users['DUMMY-STUDENT-9']
  await pool.query('UPDATE users SET is_active = FALSE WHERE id = $1', [userId])
  try {
    const inactive = await request(
      'POST',
      '/auth/login',
      { identifier: 'DUMMY-STUDENT-9', password: 'CapstoneDemo123!' },
      null,
    )
    assert.equal(inactive.status, 401)
    assert.deepEqual(inactive.body, unknown.body)
  } finally {
    await pool.query('UPDATE users SET is_active = TRUE WHERE id = $1', [
      userId,
    ])
  }
})

test('auth refresh rotates refresh tokens and logout revokes the session', async () => {
  const login = await request(
    'POST',
    '/auth/login',
    { identifier: 'DUMMY-STUDENT-2', password: 'CapstoneDemo123!' },
    null,
  )
  assert.equal(login.status, 200)
  assert.ok(login.body.refreshToken)

  const refreshed = await request(
    'POST',
    '/auth/refresh',
    { refreshToken: login.body.refreshToken },
    null,
  )
  assert.equal(refreshed.status, 200)
  assert.ok(refreshed.body.accessToken)
  assert.ok(refreshed.body.refreshToken)
  assert.notEqual(refreshed.body.refreshToken, login.body.refreshToken)

  // Old refresh token was rotated and can no longer be used
  assert.equal(
    (
      await request(
        'POST',
        '/auth/refresh',
        { refreshToken: login.body.refreshToken },
        null,
      )
    ).status,
    401,
  )

  const logout = await request(
    'POST',
    '/auth/logout',
    { refreshToken: refreshed.body.refreshToken },
    refreshed.body.accessToken,
  )
  assert.equal(logout.status, 200)

  // Revoked refresh token cannot be used after logout
  assert.equal(
    (
      await request(
        'POST',
        '/auth/refresh',
        { refreshToken: refreshed.body.refreshToken },
        null,
      )
    ).status,
    401,
  )
})

test('auth change-password requires auth, verifies current password, and revokes refresh tokens', async () => {
  assert.equal(
    (
      await request(
        'POST',
        '/auth/change-password',
        { current_password: 'CapstoneDemo123!', new_password: 'NewStudentPass123!' },
        null,
      )
    ).status,
    401,
  )

  const login = await request(
    'POST',
    '/auth/login',
    { identifier: 'DUMMY-STUDENT-3', password: 'CapstoneDemo123!' },
    null,
  )
  assert.equal(
    (
      await request(
        'POST',
        '/auth/change-password',
        { current_password: 'wrong-password', new_password: 'NewStudentPass123!' },
        login.body.accessToken,
      )
    ).status,
    400,
  )

  const changed = await request(
    'POST',
    '/auth/change-password',
    { current_password: 'CapstoneDemo123!', new_password: 'NewStudentPass123!' },
    login.body.accessToken,
  )
  assert.equal(changed.status, 200)

  // Refresh token issued before password change is revoked
  assert.equal(
    (
      await request(
        'POST',
        '/auth/refresh',
        { refreshToken: login.body.refreshToken },
        null,
      )
    ).status,
    401,
  )

  assert.equal(
    (
      await request(
        'POST',
        '/auth/login',
        { identifier: 'DUMMY-STUDENT-3', password: 'NewStudentPass123!' },
        null,
      )
    ).status,
    200,
  )
})

test('public list and detail expose only published public metadata', async () => {
  const list = await request('GET', '/public/projects', undefined, null)
  assert.equal(list.status, 200)
  assert.equal(list.body.data.length, 6)
  assert.equal(list.body.pagination.total, 6)
  const forbidden = [
    'student_staff_id',
    'email',
    'password_hash',
    'file_path',
    'documents',
    'status',
    'stage_submissions',
  ]
  for (const key of forbidden)
    assert(!JSON.stringify(list.body).includes(`"${key}"`))
  const detail = await request(
    'GET',
    `/public/projects/${samples.projects.air}`,
    undefined,
    null,
  )
  assert.equal(detail.status, 200)
  assert.equal(detail.body.data.members.length, 2)
  assert.equal(detail.body.data.categories.length, 2)
  for (const id of [
    samples.projects.draft,
    samples.projects.review,
    '999999',
  ]) {
    assert.equal(
      (await request('GET', `/public/projects/${id}`, undefined, null)).status,
      404,
    )
  }
})

test('public filtering uses category OR, any member study program, period and keyword together', async () => {
  const list = await request(
    'GET',
    `/public/projects?category_ids=${samples.categories.IoT},${samples.categories['Health Care']}`,
  )
  assert.equal(list.body.data.length, 4)
  const combined = await request(
    'GET',
    `/public/projects?category_ids=${samples.categories.IoT}&study_program_id=${samples.programs.Informatika}&keyword=KARBON`,
  )
  assert.equal(combined.body.data.length, 1)
  assert.equal(combined.body.data[0].id, samples.projects.air)
  const period = await request(
    'GET',
    `/public/projects?period_id=${samples.periods[0]}&keyword=surya`,
  )
  assert.equal(period.body.data.length, 1)
  const year = await request('GET', '/public/projects?year=2025')
  assert.equal(year.body.data.length, 2)
  assert.equal(year.body.data[0].release_year, 2025)
  const repeated = await request(
    'GET',
    `/public/projects?category_ids=${samples.categories.AI}&category_ids=${samples.categories.IoT}`,
  )
  assert.equal(repeated.body.data.length, 5)
  const wildcard = await request('GET', '/public/projects?keyword=%25')
  assert.equal(wildcard.body.data.length, 0)
  const injection = await request(
    'GET',
    `/public/projects?keyword=${encodeURIComponent("' OR 1=1 --")}`,
  )
  assert.equal(injection.body.data.length, 0)
})

test('pagination, malformed queries and direct IDs have predictable errors', async () => {
  const first = await request('GET', '/public/projects?page=1&limit=2')
  const second = await request('GET', '/public/projects?page=2&limit=2')
  assert.equal(first.body.pagination.pages, 3)
  assert.notEqual(first.body.data[0].id, second.body.data[0].id)
  const empty = await request('GET', '/public/projects?page=100&limit=2')
  assert.equal(empty.body.pagination.total, 6)
  assert.deepEqual(empty.body.data, [])
  for (const query of [
    'limit=0',
    'limit=101',
    'page=abc',
    'category_ids=abc',
    'category_ids=',
    'study_program_id=abc',
    'period_id=-1',
    'year=abc',
    'year=',
    'unknown=field',
  ]) {
    assert.equal(
      (await request('GET', `/public/projects?${query}`)).status,
      400,
      query,
    )
  }
  for (const id of ['abc', '0', '-1', '9223372036854775808']) {
    assert.equal(
      (await request('GET', `/public/projects/${id}`)).status,
      400,
      id,
    )
  }
})

test('every Admin group requires a valid active Super Admin from the database', async () => {
  for (const path of [
    '/admin/users',
    '/admin/categories',
    '/admin/study-programs',
    '/admin/periods',
    '/admin/settings',
    '/admin/audit-logs',
  ]) {
    assert.equal((await request('GET', path, undefined, null)).status, 401)
    assert.equal(
      (
        await request(
          'GET',
          path,
          undefined,
          sign(samples.users['DUMMY-STUDENT-1'], { role: 'super_admin' }),
        )
      ).status,
      403,
    )
    assert.equal(
      (
        await request(
          'GET',
          path,
          undefined,
          sign(samples.users['DUMMY-STAFF-1']),
        )
      ).status,
      403,
    )
  }
  assert.equal(
    (await request('GET', '/admin/users', undefined, 'invalid-token')).status,
    401,
  )
  const expired = jwt.sign({}, config.jwtSecret, {
    subject: samples.users['DUMMY-ADMIN'],
    expiresIn: -1,
  })
  assert.equal(
    (await request('GET', '/admin/users', undefined, expired)).status,
    401,
  )
  await pool.query('UPDATE users SET is_active = FALSE WHERE id = $1', [
    samples.users['DUMMY-ADMIN'],
  ])
  assert.equal((await request('GET', '/admin/users')).status, 401)
  await pool.query('UPDATE users SET is_active = TRUE WHERE id = $1', [
    samples.users['DUMMY-ADMIN'],
  ])
})

test('user creation hashes passwords, validates roles and rejects duplicate identifiers', async () => {
  const body = {
    student_staff_id: 'TEST-NEW',
    name: 'New Student',
    role: 'student',
    study_program_id: samples.programs.Informatika,
    password: 'ExamplePassword123!',
  }
  const result = await request('POST', '/admin/users', body)
  assert.equal(result.status, 201)
  assert(!JSON.stringify(result.body).includes('password'))
  const stored = await pool.query(
    'SELECT password_hash FROM users WHERE id = $1',
    [result.body.data.id],
  )
  assert(await bcrypt.compare(body.password, stored.rows[0].password_hash))
  assert.equal((await request('POST', '/admin/users', body)).status, 409)
  assert.equal(
    (await request('POST', '/admin/users', { ...body, role: 'advisor' }))
      .status,
    400,
  )
  assert.equal(
    (await request('POST', '/admin/users', { ...body, study_program_id: null }))
      .status,
    400,
  )
  const list = await request(
    'GET',
    '/admin/users?role=student&keyword=TEST-NEW',
  )
  assert.equal(list.body.data.length, 1)
  assert(!JSON.stringify(list.body).includes('password_hash'))
})

test('CSV import handles quotes and BOM and retry preserves password and role', async () => {
  const csv = `\uFEFFstudent_staff_id,name,study_program_id,email,password\r\nTEST-CSV,"Doe, Demo",${samples.programs.Informatika},demo@example.invalid,ExamplePassword123!\r\n`
  const imported = await request(
    'POST',
    '/admin/users/import',
    csv,
    adminToken,
    { 'Content-Type': 'text/csv' },
  )
  assert.equal(imported.status, 200)
  assert.deepEqual(imported.body.data, { created: 1, updated: 0 })
  const retry = await request('POST', '/admin/users/import', {
    students: [
      {
        student_staff_id: 'TEST-CSV',
        name: 'Updated Student',
        study_program_id: samples.programs['Sistem Informasi'],
        password: 'ChangedPassword123!',
      },
    ],
  })
  assert.deepEqual(retry.body.data, { created: 0, updated: 1 })
  const { rows } = await pool.query(
    "SELECT name, role, password_hash FROM users WHERE student_staff_id = 'TEST-CSV'",
  )
  assert.equal(rows[0].name, 'Updated Student')
  assert.equal(rows[0].role, 'student')
  assert(await bcrypt.compare('ExamplePassword123!', rows[0].password_hash))
})

test('an invalid import rolls back every row and its audit record', async () => {
  const before = (await pool.query('SELECT COUNT(*) FROM audit_logs')).rows[0]
    .count
  const input = {
    students: [
      {
        student_staff_id: 'TEST-ROLLBACK',
        name: 'Rollback Student',
        study_program_id: samples.programs.Informatika,
      },
      {
        student_staff_id: 'TEST-ROLLBACK-INVALID',
        name: 'Unknown Program',
        study_program_id: '999999',
      },
    ],
  }
  assert.equal(
    (await request('POST', '/admin/users/import', input)).status,
    409,
  )
  assert.equal(
    (
      await pool.query(
        "SELECT COUNT(*) FROM users WHERE student_staff_id LIKE 'TEST-ROLLBACK%'",
      )
    ).rows[0].count,
    '0',
  )
  assert.equal(
    (await pool.query('SELECT COUNT(*) FROM audit_logs')).rows[0].count,
    before,
  )
  const conflict = await request('POST', '/admin/users/import', {
    students: [
      {
        student_staff_id: 'DUMMY-ADMIN',
        name: 'Invalid overwrite',
        study_program_id: samples.programs.Informatika,
      },
    ],
  })
  assert.equal(conflict.status, 409)
  const duplicate = await request('POST', '/admin/users/import', {
    students: [input.students[0], input.students[0]],
  })
  assert.equal(duplicate.status, 400)
  assert.equal(
    (await request('POST', '/admin/users/import', { csv: 'bad,"quote' }))
      .status,
    400,
  )
})

test('campus sync reports missing config, validates upstream and supports repeated synchronization', async () => {
  assert.equal((await request('POST', '/admin/users/sync')).status, 503)
  config.campusApiUrl = 'https://campus.example.invalid/students'
  try {
    upstreamMode = 'failure'
    assert.equal((await request('POST', '/admin/users/sync')).status, 502)
    upstreamMode = 'invalid'
    assert.equal((await request('POST', '/admin/users/sync')).status, 502)
    upstreamMode = 'success'
    assert.deepEqual((await request('POST', '/admin/users/sync')).body.data, {
      created: 1,
      updated: 0,
    })
    assert.deepEqual((await request('POST', '/admin/users/sync')).body.data, {
      created: 0,
      updated: 1,
    })
  } finally {
    delete config.campusApiUrl
  }
})

test('password reset hashes the replacement, revokes refresh tokens and keeps passwords out of audit', async () => {
  const userId = samples.users['DUMMY-STUDENT-1']
  await pool.query(
    "INSERT INTO refresh_tokens (user_id, token_hash, expires_at) VALUES ($1, 'sample-hash', NOW() + INTERVAL '1 day')",
    [userId],
  )
  const result = await request(
    'POST',
    `/admin/users/${userId}/reset-password`,
    { new_password: 'NewPassword123!' },
  )
  assert.equal(result.status, 200)
  const row = (
    await pool.query('SELECT password_hash FROM users WHERE id = $1', [userId])
  ).rows[0]
  assert(await bcrypt.compare('NewPassword123!', row.password_hash))
  assert.equal(
    (
      await pool.query(
        'SELECT COUNT(*) FROM refresh_tokens WHERE user_id = $1',
        [userId],
      )
    ).rows[0].count,
    '0',
  )
  const logs = await request(
    'GET',
    '/admin/audit-logs?action=users.password_reset',
  )
  assert.equal(logs.body.data.length, 1)
  assert(!JSON.stringify(logs.body).includes('NewPassword'))
})

test('category CRUD deactivates safely and a name-only edit does not reactivate it', async () => {
  const created = await request('POST', '/admin/categories', {
    name: 'New Category',
  })
  assert.equal(created.status, 201)
  const id = created.body.data.id
  assert.equal(
    (await request('POST', '/admin/categories', { name: 'new category' }))
      .status,
    409,
  )
  assert.equal((await request('DELETE', `/admin/categories/${id}`)).status, 204)
  const renamed = await request('PATCH', `/admin/categories/${id}`, {
    name: 'Inactive Renamed',
  })
  assert.equal(renamed.body.data.is_active, false)
  const publicCategories = await request(
    'GET',
    '/public/categories',
    undefined,
    null,
  )
  assert(!publicCategories.body.data.some((category) => category.id === id))
  const restored = await request('PUT', `/admin/categories/${id}`, {
    name: 'Restored',
    is_active: true,
  })
  assert.equal(restored.body.data.is_active, true)
  assert.equal((await request('GET', `/admin/categories/${id}`)).status, 200)
})

test('study program and period CRUD protect references and validate academic years', async () => {
  const created = await request('POST', '/admin/study-programs', {
    name: 'Temporary Program',
  })
  assert.equal(created.status, 201)
  const id = created.body.data.id
  assert.equal(
    (
      await request('PATCH', `/admin/study-programs/${id}`, {
        name: 'Renamed Program',
      })
    ).status,
    200,
  )
  assert.equal(
    (await request('DELETE', `/admin/study-programs/${id}`)).status,
    204,
  )
  assert.equal(
    (
      await request(
        'DELETE',
        `/admin/study-programs/${samples.programs.Informatika}`,
      )
    ).status,
    409,
  )
  assert.equal(
    (
      await request('POST', '/admin/periods', {
        academic_year: '2026/2030',
        semester: 1,
      })
    ).status,
    400,
  )
  const period = await request('POST', '/admin/periods', {
    academic_year: '2027/2028',
    semester: 1,
  })
  assert.equal(period.status, 201)
  const periodId = period.body.data.id
  assert.equal(
    (await request('PATCH', `/admin/periods/${periodId}`, { semester: 2 }))
      .status,
    200,
  )
  assert.equal(
    (await request('DELETE', `/admin/periods/${periodId}`)).status,
    204,
  )
  assert.equal(
    (await request('DELETE', `/admin/periods/${samples.periods[0]}`)).status,
    409,
  )
})

test('advisor reassignment only accepts active staff and records the old advisor', async () => {
  const url = `/admin/projects/${samples.projects.solar}/advisor`
  assert.equal(
    (
      await request('PATCH', url, {
        advisor_id: samples.users['DUMMY-STUDENT-1'],
      })
    ).status,
    400,
  )
  const changed = await request('PATCH', url, {
    advisor_id: samples.users['DUMMY-STAFF-2'],
  })
  assert.equal(changed.status, 200)
  const detail = await request(
    'GET',
    `/public/projects/${samples.projects.solar}`,
  )
  assert.equal(detail.body.data.advisor.id, samples.users['DUMMY-STAFF-2'])
  const logs = await request(
    'GET',
    '/admin/audit-logs?action=projects.advisor_reassigned',
  )
  assert.equal(logs.body.data[0].details.before, samples.users['DUMMY-STAFF-1'])
})

test('settings updates merge without losing document types, are audited and validate limits', async () => {
  const before = await request('GET', '/admin/settings')
  assert.equal(Object.keys(before.body.data.document_limits).length, 10)
  const changed = await request('PATCH', '/admin/settings', {
    document_limits: { group_report: { extensions: ['pdf'], max_mb: 40 } },
  })
  assert.equal(changed.status, 200)
  assert.equal(changed.body.data.document_limits.group_report.max_mb, 40)
  assert.equal(changed.body.data.document_limits.individual_report.max_mb, 20)
  assert.equal(
    (await request('PATCH', '/admin/settings', { total_project_mb: 1 })).status,
    400,
  )
  assert.equal(
    (
      await request('PATCH', '/admin/settings', {
        document_limits: { poster: { extensions: ['exe'], max_mb: 1 } },
      })
    ).status,
    400,
  )
  assert.equal((await request('PATCH', '/admin/settings', {})).status, 400)
  const concurrent = await Promise.all([
    request('PATCH', '/admin/settings', {
      document_limits: { poster: { extensions: ['pdf'], max_mb: 25 } },
    }),
    request('PATCH', '/admin/settings', {
      document_limits: {
        ppt_defense: { extensions: ['pdf', 'pptx'], max_mb: 60 },
      },
    }),
  ])
  assert(concurrent.every((result) => result.status === 200))
  const current = await request('GET', '/admin/settings')
  assert.equal(current.body.data.document_limits.poster.max_mb, 25)
  assert.equal(current.body.data.document_limits.ppt_defense.max_mb, 60)
  const logs = await request(
    'GET',
    '/admin/audit-logs?action=settings.updated&limit=2',
  )
  assert.equal(logs.body.pagination.total, 3)
  assert.equal(logs.body.data.length, 2)
})

test('admin session, role management and account activation use database permissions', async () => {
  assert.equal(
    (await request('GET', '/admin/session', undefined, null)).status,
    401,
  )
  assert.equal(
    (await request('GET', '/admin/session')).body.data.role,
    'super_admin',
  )
  const created = await request('POST', '/admin/users', {
    student_staff_id: 'TEST-PANEL-USER',
    name: 'Panel User',
    role: 'staff',
    password: 'PanelPassword123!',
  })
  const id = created.body.data.id
  assert.equal(
    (await request('PATCH', `/admin/users/${id}`, { role: 'student' })).status,
    400,
  )
  const updated = await request('PATCH', `/admin/users/${id}`, {
    role: 'student',
    study_program_id: samples.programs.Informatika,
    is_active: false,
  })
  assert.equal(updated.status, 200)
  assert.equal(updated.body.data.role, 'student')
  assert.equal(updated.body.data.is_active, false)
  assert.equal(
    (
      await request(
        'GET',
        '/admin/users?is_active=false&keyword=TEST-PANEL-USER',
      )
    ).body.data.length,
    1,
  )
  assert.equal(
    (
      await request(
        'POST',
        '/auth/login',
        { identifier: 'TEST-PANEL-USER', password: 'PanelPassword123!' },
        null,
      )
    ).status,
    401,
  )
  assert.equal(
    (
      await request('PATCH', `/admin/users/${samples.users['DUMMY-ADMIN']}`, {
        is_active: false,
      })
    ).status,
    409,
  )
  assert.equal(
    (
      await request('PATCH', `/admin/users/${samples.users['DUMMY-STAFF-1']}`, {
        role: 'student',
        study_program_id: samples.programs.Informatika,
      })
    ).status,
    409,
  )
  const logs = await request('GET', '/admin/audit-logs?action=users.updated')
  assert.equal(logs.body.data.length, 1)
  assert(!JSON.stringify(logs.body).includes('password'))
})

test('project overrides publish or unpublish atomically with status history and audit', async () => {
  const id = samples.projects.draft
  assert.equal(
    (await request('GET', '/admin/projects?status=draft')).body.data.length,
    1,
  )
  assert.equal(
    (
      await request('PATCH', `/admin/projects/${id}/status`, {
        status: 'published',
        reason: '',
      })
    ).status,
    400,
  )
  const changed = await request('PATCH', `/admin/projects/${id}/status`, {
    status: 'approved',
    reason: 'QA administrative approval',
  })
  assert.equal(changed.status, 200)
  assert.equal(changed.body.data.status, 'published')
  assert.equal(changed.body.data.is_published, true)
  assert.equal(
    (await request('GET', `/public/projects/${id}`, undefined, null)).status,
    200,
  )
  assert.equal(
    (
      await request('POST', `/admin/projects/${id}/unpublish`, {
        reason: 'QA withdrawal',
      })
    ).status,
    200,
  )
  assert.equal(
    (await request('GET', `/public/projects/${id}`, undefined, null)).status,
    404,
  )
  const history = await request('GET', `/admin/projects/${id}/history`)
  assert.equal(history.body.data.length, 2)
  assert.equal(history.body.data[0].details.reason, 'QA withdrawal')
  assert.equal(
    (
      await pool.query(
        `SELECT COUNT(*) FROM status_history h JOIN stage_submissions s
    ON s.id = h.stage_submission_id WHERE s.project_id = $1`,
        [id],
      )
    ).rows[0].count,
    '2',
  )
  assert.equal(
    (
      await request(
        'GET',
        '/admin/projects',
        undefined,
        sign(samples.users['DUMMY-STUDENT-1']),
      )
    ).status,
    403,
  )
})

test('comment moderation is restricted to Admin, persists visibility and records audit', async () => {
  const comments = await request('GET', '/admin/comments')
  assert.equal(comments.body.data.length, 2)
  const visible = comments.body.data.find((comment) => !comment.is_hidden)
  const publicBefore = await request(
    'GET',
    `/public/projects/${samples.projects.solar}/comments`,
    undefined,
    null,
  )
  assert.equal(publicBefore.body.data.length, 1)
  assert(!JSON.stringify(publicBefore.body).includes('student_staff_id'))
  assert.equal(
    (
      await request(
        'PATCH',
        `/admin/comments/${visible.id}`,
        { is_hidden: true },
        sign(samples.users['DUMMY-STUDENT-1']),
      )
    ).status,
    403,
  )
  assert.equal(
    (
      await request('PATCH', `/admin/comments/${visible.id}`, {
        is_hidden: true,
      })
    ).status,
    200,
  )
  assert.equal(
    (await request('GET', '/admin/comments?is_hidden=true')).body.data.length,
    2,
  )
  assert.equal(
    (
      await request(
        'GET',
        '/admin/audit-logs?action=comments.visibility_changed',
      )
    ).body.data.length,
    1,
  )
  assert.equal(
    (await request('GET', '/public/periods', undefined, null)).body.data.length,
    3,
  )
  const publicAfter = await request(
    'GET',
    `/public/projects/${samples.projects.solar}/comments`,
    undefined,
    null,
  )
  assert.equal(publicAfter.body.data.length, 0)
  assert.equal(
    (
      await request(
        'GET',
        `/public/projects/${samples.projects.review}/comments`,
        undefined,
        null,
      )
    ).status,
    404,
  )
})
