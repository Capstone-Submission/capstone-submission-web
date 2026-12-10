import { Router } from 'express'
import { z } from 'zod'
import { transaction, audit } from './db.js'
import { idSchema, parse, requireRow } from './validation.js'
import { defaultRequiredDocuments } from './document-checklist.js'
import {
  DEFAULT_FORM_DESCRIPTIONS,
  defaultFormFields,
} from './form-fields.js'

const resources = {
  categories: {
    table: 'categories',
    fields: ['name', 'is_active'],
    schema: z.strictObject({
      name: z.string().trim().min(1).max(120),
      is_active: z.boolean().optional(),
    }),
  },
  'study-programs': {
    table: 'study_programs',
    fields: ['name'],
    schema: z.strictObject({ name: z.string().trim().min(1).max(150) }),
  },
  periods: {
    table: 'periods',
    fields: ['academic_year'],
    schema: z.strictObject({
      academic_year: z
        .string()
        .regex(/^\d{4}\/\d{4}$/)
        .refine(
          (value) => Number(value.slice(5)) === Number(value.slice(0, 4)) + 1,
          'Use consecutive years, for example 2026/2027.',
        ),
    }),
  },
}

export function masterDataRouter(pool) {
  const router = Router()

  for (const [path, { table, fields, schema }] of Object.entries(resources)) {
    router.get(`/${path}`, async (request, response) => {
      const { rows } = await pool.query(
        `SELECT id, ${fields.join(', ')} FROM ${table} ORDER BY id`,
      )
      response.json({ data: rows })
    })

    router.get(`/${path}/:id`, async (request, response) => {
      const id = parse(idSchema, request.params.id)
      const result = await pool.query(
        `SELECT id, ${fields.join(', ')} FROM ${table} WHERE id = $1`,
        [id],
      )
      response.json({ data: requireRow(result) })
    })

    router.post(`/${path}`, async (request, response) => {
      const data = parse(schema, request.body)
      if (table === 'categories' && data.is_active === undefined)
        data.is_active = true
      const row = await transaction(pool, async (client) => {
        const placeholders = fields.map((field, index) => `$${index + 1}`)
        const result = await client.query(
          `INSERT INTO ${table} (${fields.join(', ')}) VALUES (${placeholders.join(', ')}) RETURNING id, ${fields.join(', ')}`,
          fields.map((field) => data[field]),
        )
        const created = result.rows[0]
        if (table === 'periods') {
          const defaultStages = await client.query(
            `SELECT id, stage_no, name, late_penalty_percent
            FROM form_stages
            WHERE stage_no <= 5
            ORDER BY stage_no, id`,
          )
          for (const stage of defaultStages.rows) {
            await client.query(
              `INSERT INTO period_form_deadlines (
                  period_id, stage_id, name, description, form_fields, deadline, is_active, late_penalty_percent, required_documents
                ) VALUES ($1, $2, $3, $4, $5::jsonb, NULL, TRUE, $6, $7::jsonb)
              ON CONFLICT (period_id, stage_id) DO NOTHING`,
              [
                created.id,
                stage.id,
                stage.name,
                DEFAULT_FORM_DESCRIPTIONS[Number(stage.stage_no)] || '',
                JSON.stringify(defaultFormFields(stage.stage_no)),
                Number(stage.late_penalty_percent ?? 5),
                JSON.stringify(defaultRequiredDocuments(stage.stage_no)),
              ],
            )
          }
        }
        await audit(
          client,
          request.user.id,
          `${table}.created`,
          `${table}/${created.id}`,
          created,
        )
        return created
      })
      response.status(201).json({ data: row })
    })

    const update = async (request, response) => {
      const id = parse(idSchema, request.params.id)
      const inputSchema =
        request.method === 'PUT'
          ? schema
          : schema
              .partial()
              .refine(
                (data) => Object.keys(data).length > 0,
                'Provide at least one field.',
              )
      const data = parse(inputSchema, request.body)
      const row = await transaction(pool, async (client) => {
        const before = requireRow(
          await client.query(
            `SELECT id, ${fields.join(', ')} FROM ${table} WHERE id = $1 FOR UPDATE`,
            [id],
          ),
        )
        const changed = fields.filter((field) => Object.hasOwn(data, field))
        const result = await client.query(
          `UPDATE ${table} SET ${changed.map((field, index) => `${field} = $${index + 1}`).join(', ')}
          WHERE id = $${changed.length + 1} RETURNING id, ${fields.join(', ')}`,
          [...changed.map((field) => data[field]), id],
        )
        await audit(
          client,
          request.user.id,
          `${table}.updated`,
          `${table}/${id}`,
          { before, after: result.rows[0] },
        )
        return result.rows[0]
      })
      response.json({ data: row })
    }
    router.patch(`/${path}/:id`, update)
    router.put(`/${path}/:id`, update)

    router.delete(`/${path}/:id`, async (request, response) => {
      const id = parse(idSchema, request.params.id)
      await transaction(pool, async (client) => {
        const before = requireRow(
          await client.query(
            `SELECT id, ${fields.join(', ')} FROM ${table} WHERE id = $1 FOR UPDATE`,
            [id],
          ),
        )
        if (table === 'categories') {
          await client.query(
            'UPDATE categories SET is_active = FALSE WHERE id = $1',
            [id],
          )
        } else {
          await client.query(`DELETE FROM ${table} WHERE id = $1`, [id])
        }
        await audit(
          client,
          request.user.id,
          `${table}.deleted`,
          `${table}/${id}`,
          before,
        )
      })
      response.status(204).end()
    })
  }

  return router
}
