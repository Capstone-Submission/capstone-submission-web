import { pathToFileURL } from 'node:url'
import bcrypt from 'bcryptjs'
import { z } from 'zod'
import { createPool, transaction } from '../src/db.js'
import { configFromEnv } from '../src/config.js'
import { passwordSchema } from '../src/validation.js'

const FIRST_STUDENT_ID = '001202400001'
const STUDENT_COUNT = 5
const DEFAULT_PROGRAM = 'Informatika'
const DEFAULT_STAGES = [
  { stage_no: 1, name: 'Form 1 — Proposal' },
  { stage_no: 2, name: 'Form 2 — Progress & SRS' },
  { stage_no: 3, name: 'Form 3 — Implementation' },
  { stage_no: 4, name: 'Form 4 — Testing & Video' },
  { stage_no: 5, name: 'Form 5 — Final Documents' },
]

const productionSeedConfigSchema = z.strictObject({
  adminId: z.string().trim().min(1).max(50),
  adminName: z.string().trim().min(1).max(150),
  adminEmail: z.string().trim().email().max(254),
  adminPassword: passwordSchema,
  studentDefaultPassword: passwordSchema,
})

export function productionSeedConfigFromEnv(env = process.env) {
  return productionSeedConfigSchema.parse({
    adminId: env.PROD_INITIAL_ADMIN_ID,
    adminName: env.PROD_INITIAL_ADMIN_NAME,
    adminEmail: env.PROD_INITIAL_ADMIN_EMAIL,
    adminPassword: env.PROD_INITIAL_ADMIN_PASSWORD,
    studentDefaultPassword: env.PROD_STUDENT_DEFAULT_PASSWORD,
  })
}

export function productionStudentIds() {
  return Array.from({ length: STUDENT_COUNT }, (_, index) =>
    (BigInt(FIRST_STUDENT_ID) + BigInt(index))
      .toString()
      .padStart(FIRST_STUDENT_ID.length, '0'),
  )
}

async function ensureAccount(client, account, passwordHash) {
  await client.query(
    `INSERT INTO users (
      student_staff_id, name, role, study_program_id, email, password_hash
    ) VALUES ($1, $2, $3, $4, $5, $6)
    ON CONFLICT (student_staff_id) DO NOTHING`,
    [
      account.id,
      account.name,
      account.role,
      account.programId,
      account.email,
      passwordHash,
    ],
  )
  const { rows } = await client.query(
    'SELECT id, role FROM users WHERE student_staff_id = $1 FOR UPDATE',
    [account.id],
  )
  if (!rows[0]) {
    throw new Error(`Could not load seeded account ${account.id}.`)
  }
  if (rows[0].role !== account.role) {
    throw new Error(
      `Account ${account.id} already exists with a different role; no seed changes were committed.`,
    )
  }
  return String(rows[0].id)
}

export async function seedProduction(pool, inputConfig) {
  const config = productionSeedConfigSchema.parse(inputConfig)
  const students = productionStudentIds()
  if (students.includes(config.adminId)) {
    throw new Error('The initial admin ID cannot match a seeded student ID.')
  }

  const adminPasswordHash = await bcrypt.hash(config.adminPassword, 12)
  const studentPasswordHash = await bcrypt.hash(
    config.studentDefaultPassword,
    12,
  )

  return transaction(pool, async (client) => {
    await client.query(
      "SELECT pg_advisory_xact_lock(hashtext('capstone.production.seed'))",
    )

    await client.query(
      'INSERT INTO study_programs (name) VALUES ($1) ON CONFLICT DO NOTHING',
      [DEFAULT_PROGRAM],
    )
    const program = await client.query(
      'SELECT id FROM study_programs WHERE LOWER(name) = LOWER($1)',
      [DEFAULT_PROGRAM],
    )
    if (!program.rows[0]) {
      throw new Error(`Study program ${DEFAULT_PROGRAM} was not created.`)
    }

    const adminId = await ensureAccount(
      client,
      {
        id: config.adminId,
        name: config.adminName,
        role: 'super_admin',
        programId: null,
        email: config.adminEmail,
      },
      adminPasswordHash,
    )

    const studentAccounts = []
    for (const [index, id] of students.entries()) {
      const databaseId = await ensureAccount(
        client,
        {
          id,
          name: `Mahasiswa ${index + 1}`,
          role: 'student',
          programId: program.rows[0].id,
          email: null,
        },
        studentPasswordHash,
      )
      studentAccounts.push({ id, database_id: databaseId })
    }

    for (const stage of DEFAULT_STAGES) {
      await client.query(
        `INSERT INTO form_stages (stage_no, name, is_active, late_penalty_percent)
        VALUES ($1, $2, TRUE, 5)
        ON CONFLICT (stage_no) DO NOTHING`,
        [stage.stage_no, stage.name],
      )
    }

    return {
      admin: { id: config.adminId, database_id: adminId },
      students: studentAccounts,
      study_program: DEFAULT_PROGRAM,
      forms_initialized: DEFAULT_STAGES.length,
    }
  })
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  if (process.env.NODE_ENV !== 'production') {
    throw new Error(
      'Set NODE_ENV=production before running the production seed.',
    )
  }
  const pool = createPool(configFromEnv().databaseUrl)
  try {
    const result = await seedProduction(pool, productionSeedConfigFromEnv())
    console.log('Production bootstrap seed completed.')
    console.log(JSON.stringify(result, null, 2))
    console.log(
      'Existing accounts keep their existing passwords. The student default password is shared; rotate it after distributing the accounts.',
    )
  } finally {
    await pool.end()
  }
}
