import { Router } from 'express'
import { parse as parseCsv } from 'csv-parse/sync'
import bcrypt from 'bcryptjs'
import { z } from 'zod'
import { transaction, audit } from './db.js'
import { HttpError } from './errors.js'
import {
  idSchema,
  paginationShape,
  passwordSchema,
  parse,
  pageResponse,
  requireRow,
} from './validation.js'

const roles = z.enum(['student', 'staff', 'super_admin'])
const studentSchema = z.strictObject({
  student_staff_id: z.string().trim().min(1).max(50),
  name: z.string().trim().min(1).max(150),
  study_program_id: idSchema,
  email: z.email().max(254).nullable().optional(),
  password: passwordSchema.optional(),
})

const createUserSchema = studentSchema
  .extend({
    role: roles,
    study_program_id: idSchema.nullable().optional(),
    password: passwordSchema,
  })
  .refine(
    (data) => data.role !== 'student' || Boolean(data.study_program_id),
    'Students need a study program.',
  )

const listQuery = z.strictObject({
  ...paginationShape,
  keyword: z.string().trim().max(150).optional(),
  role: roles.optional(),
  is_active: z.enum(['true', 'false']).optional(),
})

const updateUserSchema = z
  .strictObject({
    name: z.string().trim().min(1).max(150).optional(),
    role: roles.optional(),
    study_program_id: idSchema.nullable().optional(),
    email: z.email().max(254).nullable().optional(),
    is_active: z.boolean().optional(),
  })
  .refine(
    (input) => Object.keys(input).length > 0,
    'Provide at least one field.',
  )

const userColumns =
  'id, student_staff_id, name, role, study_program_id, email, is_active'

async function importStudents(pool, students, actorId, action) {
  const records = parse(z.array(studentSchema).min(1).max(1000), students)
  if (
    new Set(records.map((student) => student.student_staff_id)).size !==
    records.length
  ) {
    throw new HttpError(
      400,
      'DUPLICATE_IDENTIFIER',
      'Student identifiers in an import must be unique.',
    )
  }
  const hashed = await Promise.all(
    records.map(async (student) => ({
      ...student,
      passwordHash: student.password
        ? await bcrypt.hash(student.password, 12)
        : null,
    })),
  )

  return transaction(pool, async (client) => {
    let created = 0
    let updated = 0
    // Serialize imports and account creation so a retry cannot race an insert.
    await client.query(
      "SELECT pg_advisory_xact_lock(hashtext('capstone.users.import'))",
    )
    for (const student of hashed) {
      const existing = await client.query(
        'SELECT id, role FROM users WHERE student_staff_id = $1 FOR UPDATE',
        [student.student_staff_id],
      )
      if (existing.rows[0]) {
        if (existing.rows[0].role !== 'student') {
          throw new HttpError(
            409,
            'ROLE_CONFLICT',
            'An imported identifier belongs to a staff or admin account.',
          )
        }
        await client.query(
          `UPDATE users SET name = $1, study_program_id = $2, email = COALESCE($3, email)
          WHERE id = $4`,
          [
            student.name,
            student.study_program_id,
            student.email,
            existing.rows[0].id,
          ],
        )
        updated += 1
      } else {
        await client.query(
          `INSERT INTO users (student_staff_id, name, role, study_program_id, email, password_hash)
          VALUES ($1, $2, 'student', $3, $4, $5)`,
          [
            student.student_staff_id,
            student.name,
            student.study_program_id,
            student.email,
            student.passwordHash,
          ],
        )
        created += 1
      }
    }
    await audit(client, actorId, action, 'users', { created, updated })
    return { created, updated }
  })
}

export function usersRouter({ pool, config, campusFetch }) {
  const router = Router()

  router.get('/users', async (request, response) => {
    const input = parse(listQuery, request.query)
    const keyword = `%${(input.keyword || '').replace(/[\\%_]/g, '\\$&')}%`
    const where =
      'WHERE ($1::text IS NULL OR role = $1) AND (name ILIKE $2 OR student_staff_id ILIKE $2) AND ($3::boolean IS NULL OR is_active = $3)'
    const values = [input.role || null, keyword, input.is_active ?? null]
    const total = await pool.query(
      `SELECT COUNT(*) FROM users ${where}`,
      values,
    )
    const { rows } = await pool.query(
      `SELECT ${userColumns} FROM users ${where} ORDER BY id LIMIT $4 OFFSET $5`,
      [...values, input.limit, (input.page - 1) * input.limit],
    )
    pageResponse(response, rows, total.rows[0].count, input)
  })

  router.patch('/users/:id', async (request, response) => {
    const id = parse(idSchema, request.params.id)
    const input = parse(updateUserSchema, request.body)
    const data = await transaction(pool, async (client) => {
      await client.query(
        "SELECT pg_advisory_xact_lock(hashtext('capstone.users.import'))",
      )
      const before = requireRow(
        await client.query(
          `SELECT ${userColumns} FROM users WHERE id = $1 FOR UPDATE`,
          [id],
        ),
      )
      const next = { ...before, ...input }
      if (next.role === 'student' && !next.study_program_id) {
        throw new HttpError(
          400,
          'VALIDATION_ERROR',
          'Students need a study program.',
        )
      }
      if (
        before.role === 'super_admin' &&
        before.is_active &&
        (next.role !== 'super_admin' || !next.is_active)
      ) {
        const others = await client.query(
          "SELECT 1 FROM users WHERE id <> $1 AND role = 'super_admin' AND is_active LIMIT 1",
          [id],
        )
        if (!others.rowCount)
          throw new HttpError(
            409,
            'LAST_ADMIN',
            'Keep at least one active Super Admin account.',
          )
      }
      if (before.role === 'staff' && next.role !== 'staff') {
        const projects = await client.query(
          'SELECT 1 FROM projects WHERE advisor_id = $1 LIMIT 1',
          [id],
        )
        if (projects.rowCount)
          throw new HttpError(
            409,
            'ASSIGNED_ADVISOR',
            "Reassign this staff member's projects before changing their role.",
          )
      }
      const fields = Object.keys(input)
      const assignments = fields
        .map((field, index) => `${field} = $${index + 1}`)
        .join(', ')
      const result = await client.query(
        `UPDATE users SET ${assignments} WHERE id = $${fields.length + 1} RETURNING ${userColumns}`,
        [...fields.map((field) => input[field]), id],
      )
      if (!next.is_active || next.role !== before.role) {
        await client.query('DELETE FROM refresh_tokens WHERE user_id = $1', [
          id,
        ])
      }
      await audit(client, request.user.id, 'users.updated', `users/${id}`, {
        before,
        after: result.rows[0],
      })
      return result.rows[0]
    })
    response.json({ data })
  })

  router.post('/users', async (request, response) => {
    const input = parse(createUserSchema, request.body)
    const hash = await bcrypt.hash(input.password, 12)
    const created = await transaction(pool, async (client) => {
      await client.query(
        "SELECT pg_advisory_xact_lock(hashtext('capstone.users.import'))",
      )
      const result = await client.query(
        `INSERT INTO users (student_staff_id, name, role, study_program_id, email, password_hash)
        VALUES ($1, $2, $3, $4, $5, $6) RETURNING ${userColumns}`,
        [
          input.student_staff_id,
          input.name,
          input.role,
          input.study_program_id,
          input.email,
          hash,
        ],
      )
      await audit(
        client,
        request.user.id,
        'users.created',
        `users/${result.rows[0].id}`,
        { role: input.role },
      )
      return result.rows[0]
    })
    response.status(201).json({ data: created })
  })

  router.post('/users/import', async (request, response) => {
    let students
    if (
      typeof request.body === 'string' ||
      typeof request.body?.csv === 'string'
    ) {
      try {
        const text =
          typeof request.body === 'string' ? request.body : request.body.csv
        students = parseCsv(text, {
          columns: true,
          bom: true,
          skip_empty_lines: true,
          trim: true,
          max_record_size: 10000,
        }).map((row) => ({
          ...row,
          email: row.email || undefined,
          password: row.password || undefined,
        }))
      } catch {
        throw new HttpError(
          400,
          'INVALID_CSV',
          'Supply valid CSV with a header row.',
        )
      }
    } else {
      students = parse(
        z.strictObject({ students: z.array(studentSchema).min(1).max(1000) }),
        request.body,
      ).students
    }
    response.json({
      data: await importStudents(
        pool,
        students,
        request.user.id,
        'users.imported',
      ),
    })
  })

  router.post('/users/sync', async (request, response) => {
    if (!config.campusApiUrl)
      throw new HttpError(
        503,
        'CAMPUS_API_UNAVAILABLE',
        'Configure CAMPUS_API_URL or use the student import endpoint.',
      )
    let students
    try {
      const upstream = await campusFetch(config.campusApiUrl, {
        headers: config.campusApiToken
          ? { Authorization: `Bearer ${config.campusApiToken}` }
          : {},
        signal: AbortSignal.timeout(15000),
      })
      if (!upstream.ok) throw new Error('Campus API rejected the request.')
      const body = await upstream.json()
      const result = z
        .strictObject({ students: z.array(studentSchema).min(1).max(1000) })
        .safeParse(body)
      if (!result.success) throw new Error('Unexpected campus API response.')
      students = result.data.students
    } catch {
      throw new HttpError(
        502,
        'CAMPUS_API_ERROR',
        'The campus API did not return valid student data. Use the import endpoint as a fallback.',
      )
    }
    response.json({
      data: await importStudents(
        pool,
        students,
        request.user.id,
        'users.synced',
      ),
    })
  })

  router.post('/users/:id/reset-password', async (request, response) => {
    const id = parse(idSchema, request.params.id)
    const { new_password } = parse(
      z.strictObject({ new_password: passwordSchema }),
      request.body,
    )
    const hash = await bcrypt.hash(new_password, 12)
    await transaction(pool, async (client) => {
      requireRow(
        await client.query(
          'UPDATE users SET password_hash = $1 WHERE id = $2 RETURNING id',
          [hash, id],
        ),
      )
      await client.query('DELETE FROM refresh_tokens WHERE user_id = $1', [id])
      await audit(
        client,
        request.user.id,
        'users.password_reset',
        `users/${id}`,
      )
    })
    response.json({ data: { id, reset: true } })
  })

  return router
}
