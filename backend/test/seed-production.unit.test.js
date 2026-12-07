import assert from 'node:assert/strict'
import bcrypt from 'bcryptjs'
import { test } from 'node:test'
import {
  productionSeedConfigFromEnv,
  productionStudentIds,
  seedProduction,
} from '../scripts/seed-production.js'

const config = {
  adminId: 'ADMIN-001',
  adminName: 'Production Administrator',
  adminEmail: 'admin@university.example',
  adminPassword: 'AdminPass123!',
  studentDefaultPassword: 'StudentPass123!',
}

function createMockPool(existingUsers = []) {
  const state = {
    users: existingUsers.map((user) => ({ ...user })),
    programs: [],
    stages: [],
    nextUserId: 1,
    rollbacks: 0,
  }

  async function query(sql, params = []) {
    const normalized = sql.replace(/\s+/g, ' ').trim()
    if (['BEGIN', 'COMMIT'].includes(normalized)) {
      return { rows: [], rowCount: 0 }
    }
    if (normalized === 'ROLLBACK') {
      state.rollbacks += 1
      return { rows: [], rowCount: 0 }
    }
    if (normalized.startsWith('SELECT pg_advisory_xact_lock')) {
      return { rows: [], rowCount: 1 }
    }
    if (normalized.startsWith('INSERT INTO study_programs')) {
      if (!state.programs.some((program) => program.name === params[0])) {
        state.programs.push({ id: String(state.programs.length + 1), name: params[0] })
      }
      return { rows: [], rowCount: 1 }
    }
    if (normalized.includes('FROM study_programs WHERE LOWER(name)')) {
      const program = state.programs.find(
        (item) => item.name.toLowerCase() === String(params[0]).toLowerCase(),
      )
      return { rows: program ? [{ id: program.id }] : [], rowCount: program ? 1 : 0 }
    }
    if (normalized.startsWith('INSERT INTO users')) {
      if (!state.users.some((user) => user.student_staff_id === params[0])) {
        state.users.push({
          id: String(state.nextUserId++),
          student_staff_id: params[0],
          name: params[1],
          role: params[2],
          study_program_id: params[3],
          email: params[4],
          password_hash: params[5],
        })
      }
      return { rows: [], rowCount: 1 }
    }
    if (normalized.includes('FROM users WHERE student_staff_id')) {
      const user = state.users.find(
        (item) => item.student_staff_id === params[0],
      )
      return {
        rows: user ? [{ id: user.id, role: user.role }] : [],
        rowCount: user ? 1 : 0,
      }
    }
    if (normalized.startsWith('INSERT INTO form_stages')) {
      if (!state.stages.some((stage) => stage.stage_no === params[0])) {
        state.stages.push({ stage_no: params[0], name: params[1] })
      }
      return { rows: [], rowCount: 1 }
    }
    throw new Error(`Unhandled mock query: ${normalized}`)
  }

  return {
    state,
    connect: async () => ({ query, release() {} }),
  }
}

test('production seed creates the requested consecutive student login IDs', () => {
  assert.deepEqual(productionStudentIds(), [
    '001202400001',
    '001202400002',
    '001202400003',
    '001202400004',
    '001202400005',
  ])
})

test('production seed config requires valid admin and student credentials', () => {
  assert.throws(() => productionSeedConfigFromEnv({}), /expected string/i)
  assert.throws(
    () =>
      productionSeedConfigFromEnv({
        PROD_INITIAL_ADMIN_ID: config.adminId,
        PROD_INITIAL_ADMIN_NAME: config.adminName,
        PROD_INITIAL_ADMIN_EMAIL: config.adminEmail,
        PROD_INITIAL_ADMIN_PASSWORD: config.adminPassword,
        PROD_STUDENT_DEFAULT_PASSWORD: 'short',
      }),
  )
})

test('production seed hashes passwords and reruns without replacing existing accounts', async () => {
  const pool = createMockPool()
  const firstRun = await seedProduction(pool, config)
  const savedHashes = pool.state.users.map((user) => user.password_hash)
  const secondRun = await seedProduction(pool, config)

  assert.equal(firstRun.students.length, 5)
  assert.deepEqual(
    secondRun.students.map((student) => student.id),
    productionStudentIds(),
  )
  assert.equal(pool.state.users.length, 6)
  assert.equal(pool.state.stages.length, 5)
  assert.deepEqual(
    pool.state.users.map((user) => user.password_hash),
    savedHashes,
  )
  assert.ok(await bcrypt.compare(config.adminPassword, savedHashes[0]))
  assert.ok(await bcrypt.compare(config.studentDefaultPassword, savedHashes[1]))
})

test('production seed refuses an admin ID that collides with a student login', async () => {
  const pool = createMockPool()
  await assert.rejects(
    seedProduction(pool, { ...config, adminId: '001202400003' }),
    /cannot match a seeded student ID/i,
  )
  assert.equal(pool.state.users.length, 0)
})

test('production seed aborts if an existing login has a different role', async () => {
  const pool = createMockPool([
    {
      id: '1',
      student_staff_id: config.adminId,
      role: 'student',
    },
  ])

  await assert.rejects(seedProduction(pool, config), /different role/i)
  assert.equal(pool.state.rollbacks, 1)
})
