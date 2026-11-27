import { Router } from 'express'
import { z } from 'zod'
import { transaction, audit } from './db.js'
import { idSchema, parse, requireRow } from './validation.js'

const deadlineValue = z
  .string()
  .datetime({ offset: true })
  .transform((value) => new Date(value).toISOString())

const updateStageSchema = z
  .strictObject({
    name: z.string().trim().min(1).max(150).optional(),
    default_deadline: deadlineValue.nullable().optional(),
    is_active: z.boolean().optional(),
    late_penalty_percent: z.coerce.number().min(0).max(100).optional(),
  })
  .refine(
    (data) => Object.keys(data).length > 0,
    'Provide at least one field to update.',
  )

const stageColumns =
  'id, stage_no, name, default_deadline, is_active, late_penalty_percent'

export function formStagesRouter(pool) {
  const router = Router()

  router.get('/form-stages', async (request, response) => {
    const { rows } = await pool.query(
      `SELECT ${stageColumns} FROM form_stages ORDER BY stage_no, id`,
    )
    response.json({
      data: rows.map((row) => ({
        ...row,
        late_penalty_percent: Number(row.late_penalty_percent ?? 5),
      })),
    })
  })

  router.patch('/form-stages/:id', async (request, response) => {
    const id = parse(idSchema, request.params.id)
    const input = parse(updateStageSchema, request.body)
    const updated = await transaction(pool, async (client) => {
      const before = requireRow(
        await client.query(
          `SELECT ${stageColumns} FROM form_stages WHERE id = $1 FOR UPDATE`,
          [id],
        ),
      )
      const fields = Object.keys(input)
      const assignments = fields
        .map((field, index) => `${field} = $${index + 1}`)
        .join(', ')
      const { rows } = await client.query(
        `UPDATE form_stages SET ${assignments} WHERE id = $${fields.length + 1} RETURNING ${stageColumns}`,
        [...fields.map((field) => input[field]), id],
      )
      const after = {
        ...rows[0],
        late_penalty_percent: Number(rows[0].late_penalty_percent ?? 5),
      }
      await audit(
        client,
        request.user.id,
        'form_stages.updated',
        `form_stages/${id}`,
        {
          stage_no: after.stage_no,
          before: {
            ...before,
            late_penalty_percent: Number(before.late_penalty_percent ?? 5),
          },
          after,
        },
      )
      return after
    })
    response.json({ data: updated })
  })

  return router
}
