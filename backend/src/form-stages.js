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

const periodDeadlineItemSchema = z
  .strictObject({
    stage_id: idSchema.optional(),
    stage_no: z.coerce.number().int().min(1).max(5).optional(),
    name: z.string().trim().min(1).max(150).optional(),
    deadline: deadlineValue.nullable().optional(),
    is_active: z.boolean().optional(),
    late_penalty_percent: z.coerce.number().min(0).max(100).optional(),
  })
  .refine(
    (item) => item.stage_id || item.stage_no,
    'Provide stage_id or stage_no.',
  )

const bulkPeriodDeadlinesSchema = z.strictObject({
  stages: z.array(periodDeadlineItemSchema).min(1).max(5),
})

const singlePeriodDeadlineSchema = z
  .strictObject({
    deadline: deadlineValue.nullable().optional(),
    is_active: z.boolean().optional(),
    late_penalty_percent: z.coerce.number().min(0).max(100).optional(),
  })
  .refine(
    (data) => Object.keys(data).length > 0,
    'Provide at least one field to update.',
  )

const stageColumns =
  'id, stage_no, name, default_deadline, is_active, late_penalty_percent'

function normalizePeriodStageRow(row) {
  return {
    stage_id: String(row.stage_id),
    stage_no: row.stage_no,
    name: row.name,
    deadline: row.deadline || null,
    is_active: Boolean(row.is_active),
    late_penalty_percent: Number(row.late_penalty_percent ?? 5),
    is_customized: Boolean(row.is_customized),
  }
}

async function loadPeriodFormDeadlines(db, periodId) {
  const { rows } = await db.query(
    `SELECT fs.id AS stage_id, fs.stage_no, fs.name,
      CASE WHEN pfd.id IS NOT NULL THEN pfd.deadline ELSE fs.default_deadline END AS deadline,
      COALESCE(pfd.is_active, fs.is_active) AS is_active,
      COALESCE(pfd.late_penalty_percent, fs.late_penalty_percent) AS late_penalty_percent,
      (pfd.id IS NOT NULL) AS is_customized
    FROM form_stages fs
    LEFT JOIN period_form_deadlines pfd
      ON pfd.period_id = $1 AND pfd.stage_id = fs.id
    ORDER BY fs.stage_no, fs.id`,
    [periodId],
  )
  return rows.map(normalizePeriodStageRow)
}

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

  router.get('/period-form-deadlines', async (request, response) => {
    const [periodsRes, stagesRes, overridesRes] = await Promise.all([
      pool.query(
        'SELECT id, academic_year, semester FROM periods ORDER BY academic_year DESC, semester DESC, id DESC',
      ),
      pool.query(
        `SELECT ${stageColumns} FROM form_stages ORDER BY stage_no, id`,
      ),
      pool.query(
        `SELECT period_id, stage_id, deadline, is_active, late_penalty_percent
        FROM period_form_deadlines`,
      ),
    ])

    const periods = periodsRes.rows.map((period) => {
      const overrides = overridesRes.rows.filter(
        (row) => String(row.period_id) === String(period.id),
      )
      const stages = stagesRes.rows.map((stage) => {
        const override = overrides.find(
          (row) => String(row.stage_id) === String(stage.id),
        )
        return normalizePeriodStageRow({
          stage_id: stage.id,
          stage_no: stage.stage_no,
          name: stage.name,
          deadline: override ? override.deadline : stage.default_deadline,
          is_active: override ? override.is_active : stage.is_active,
          late_penalty_percent: override
            ? override.late_penalty_percent
            : stage.late_penalty_percent,
          is_customized: Boolean(override),
        })
      })
      return {
        ...period,
        id: String(period.id),
        stages,
      }
    })

    response.json({ data: periods })
  })

  router.get('/periods/:periodId/form-deadlines', async (request, response) => {
    const periodId = parse(idSchema, request.params.periodId)
    const period = requireRow(
      await pool.query(
        'SELECT id, academic_year, semester FROM periods WHERE id = $1',
        [periodId],
      ),
    )
    const stages = await loadPeriodFormDeadlines(pool, periodId)
    response.json({
      data: {
        period: { ...period, id: String(period.id) },
        stages,
      },
    })
  })

  router.put('/periods/:periodId/form-deadlines', async (request, response) => {
    const periodId = parse(idSchema, request.params.periodId)
    const input = parse(bulkPeriodDeadlinesSchema, request.body)

    const updated = await transaction(pool, async (client) => {
      const period = requireRow(
        await client.query(
          'SELECT id, academic_year, semester FROM periods WHERE id = $1 FOR SHARE',
          [periodId],
        ),
      )
      const baseStages = (
        await client.query(
          `SELECT ${stageColumns} FROM form_stages ORDER BY stage_no, id`,
        )
      ).rows
      const existingRows = (
        await client.query(
          `SELECT stage_id, deadline, is_active, late_penalty_percent
          FROM period_form_deadlines WHERE period_id = $1 FOR UPDATE`,
          [periodId],
        )
      ).rows

      for (const item of input.stages) {
        const base = baseStages.find((stage) =>
          item.stage_id
            ? String(stage.id) === String(item.stage_id)
            : Number(stage.stage_no) === Number(item.stage_no),
        )
        const stage = requireRow({ rows: base ? [base] : [] })
        const existing = existingRows.find(
          (row) => String(row.stage_id) === String(stage.id),
        )

        if (item.name !== undefined && item.name !== stage.name) {
          await client.query(
            'UPDATE form_stages SET name = $1 WHERE id = $2',
            [item.name, stage.id],
          )
        }

        const nextDeadline =
          item.deadline !== undefined
            ? item.deadline
            : existing
              ? existing.deadline
              : stage.default_deadline
        const nextActive =
          item.is_active !== undefined
            ? item.is_active
            : existing
              ? existing.is_active
              : stage.is_active
        const nextPenalty =
          item.late_penalty_percent !== undefined
            ? item.late_penalty_percent
            : Number(
                existing
                  ? existing.late_penalty_percent
                  : (stage.late_penalty_percent ?? 5),
              )

        await client.query(
          `INSERT INTO period_form_deadlines (
            period_id, stage_id, deadline, is_active, late_penalty_percent, updated_at
          ) VALUES ($1, $2, $3, $4, $5, NOW())
          ON CONFLICT (period_id, stage_id) DO UPDATE SET
            deadline = EXCLUDED.deadline,
            is_active = EXCLUDED.is_active,
            late_penalty_percent = EXCLUDED.late_penalty_percent,
            updated_at = NOW()`,
          [periodId, stage.id, nextDeadline, nextActive, nextPenalty],
        )
      }

      const afterStages = await loadPeriodFormDeadlines(client, periodId)
      await audit(
        client,
        request.user.id,
        'period_form_deadlines.updated',
        `periods/${periodId}`,
        {
          academic_year: period.academic_year,
          semester: period.semester,
          stages: afterStages,
        },
      )
      return {
        period: { ...period, id: String(period.id) },
        stages: afterStages,
      }
    })

    response.json({ data: updated })
  })

  router.patch(
    '/periods/:periodId/form-deadlines/:stageId',
    async (request, response) => {
      const periodId = parse(idSchema, request.params.periodId)
      const stageId = parse(idSchema, request.params.stageId)
      const input = parse(singlePeriodDeadlineSchema, request.body)

      const updated = await transaction(pool, async (client) => {
        requireRow(
          await client.query('SELECT id FROM periods WHERE id = $1 FOR SHARE', [
            periodId,
          ]),
        )
        const stage = requireRow(
          await client.query(
            `SELECT ${stageColumns} FROM form_stages WHERE id = $1`,
            [stageId],
          ),
        )
        const existingRes = await client.query(
          `SELECT deadline, is_active, late_penalty_percent
          FROM period_form_deadlines
          WHERE period_id = $1 AND stage_id = $2 FOR UPDATE`,
          [periodId, stageId],
        )
        const existing = existingRes.rows[0]

        const nextDeadline =
          input.deadline !== undefined
            ? input.deadline
            : existing
              ? existing.deadline
              : stage.default_deadline
        const nextActive =
          input.is_active !== undefined
            ? input.is_active
            : existing
              ? existing.is_active
              : stage.is_active
        const nextPenalty =
          input.late_penalty_percent !== undefined
            ? input.late_penalty_percent
            : Number(
                existing
                  ? existing.late_penalty_percent
                  : (stage.late_penalty_percent ?? 5),
              )

        const { rows } = await client.query(
          `INSERT INTO period_form_deadlines (
            period_id, stage_id, deadline, is_active, late_penalty_percent, updated_at
          ) VALUES ($1, $2, $3, $4, $5, NOW())
          ON CONFLICT (period_id, stage_id) DO UPDATE SET
            deadline = EXCLUDED.deadline,
            is_active = EXCLUDED.is_active,
            late_penalty_percent = EXCLUDED.late_penalty_percent,
            updated_at = NOW()
          RETURNING stage_id, deadline, is_active, late_penalty_percent`,
          [periodId, stageId, nextDeadline, nextActive, nextPenalty],
        )

        const after = normalizePeriodStageRow({
          ...rows[0],
          stage_no: stage.stage_no,
          name: stage.name,
          is_customized: true,
        })
        await audit(
          client,
          request.user.id,
          'period_form_deadlines.updated',
          `periods/${periodId}`,
          { stage_no: stage.stage_no, after },
        )
        return after
      })

      response.json({ data: updated })
    },
  )

  return router
}
