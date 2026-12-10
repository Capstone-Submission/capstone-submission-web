import { Router } from 'express'
import { z } from 'zod'
import { transaction, audit } from './db.js'
import { HttpError } from './errors.js'
import { idSchema, parse, requireRow } from './validation.js'
import {
  buildConfigurableDocumentTypes,
  defaultRequiredDocuments,
  resolveRequiredDocuments,
} from './document-checklist.js'
import { DEFAULT_HARD_DEADLINE_DAYS } from './stage-engine.js'
import {
  DEFAULT_FORM_DESCRIPTIONS,
  defaultFormFields,
  formFieldsSchema,
  normalizeFormDescription,
  normalizeFormFields,
} from './form-fields.js'

const MAX_STAGE_NO = 20
const DAY_MS = 24 * 60 * 60 * 1000

const deadlineValue = z
  .string()
  .datetime({ offset: true })
  .transform((value) => new Date(value).toISOString())

const docKeySchema = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .regex(/^[a-z0-9_]+$/)

const requiredDocumentsSchema = z
  .array(docKeySchema)
  .max(50)
  .transform((list) => [...new Set(list)])

const addDaysIso = (isoValue, days) => {
  if (!isoValue) return null
  return new Date(new Date(isoValue).getTime() + days * DAY_MS).toISOString()
}

const validateDeadlinePair = (softDeadline, hardDeadline) => {
  if (
    softDeadline &&
    hardDeadline &&
    new Date(hardDeadline) < new Date(softDeadline)
  ) {
    throw new HttpError(
      400,
      'INVALID_DEADLINE',
      'Hard deadline must be on or after the soft deadline.',
    )
  }
}

const resolveNextHardDeadline = (
  requestedHard,
  requestedSoft,
  nextSoft,
  existingHard,
  existingSoft = null,
) => {
  if (requestedHard !== undefined) {
    return requestedHard
  }
  if (requestedSoft !== undefined) {
    if (!nextSoft) return null
    const existingAutoHard = existingSoft
      ? addDaysIso(existingSoft, DEFAULT_HARD_DEADLINE_DAYS)
      : null
    const wasAutoDefault =
      !existingHard ||
      (existingAutoHard &&
        new Date(existingHard).getTime() ===
          new Date(existingAutoHard).getTime())
    if (
      existingHard &&
      !wasAutoDefault &&
      new Date(existingHard) >= new Date(nextSoft)
    ) {
      return existingHard
    }
    return addDaysIso(nextSoft, DEFAULT_HARD_DEADLINE_DAYS)
  }
  return existingHard ?? null
}

async function loadDocumentTypes(db) {
  const res = await db.query('SELECT value FROM system_settings WHERE id = 1')
  const limits = res.rows[0]?.value?.document_limits ?? null
  return buildConfigurableDocumentTypes(limits)
}

async function assertValidRequiredDocuments(db, docKeys) {
  if (!docKeys || docKeys.length === 0) return
  const allowed = await loadDocumentTypes(db)
  const validKeys = new Set(allowed.map((item) => item.key))
  const invalid = docKeys.filter((key) => !validKeys.has(key))
  if (invalid.length > 0) {
    throw new HttpError(
      400,
      'VALIDATION_ERROR',
      `Unknown document type(s): ${invalid.join(', ')}.`,
    )
  }
}

const updateStageSchema = z
  .strictObject({
    name: z.string().trim().min(1).max(150).optional(),
    default_deadline: deadlineValue.nullable().optional(),
    hard_deadline: deadlineValue.nullable().optional(),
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
    stage_no: z.coerce.number().int().min(1).max(MAX_STAGE_NO).optional(),
    name: z.string().trim().min(1).max(150).optional(),
    description: z.string().max(5000).optional(),
    form_fields: formFieldsSchema.optional(),
    deadline: deadlineValue.nullable().optional(),
    hard_deadline: deadlineValue.nullable().optional(),
    is_active: z.boolean().optional(),
    late_penalty_percent: z.coerce.number().min(0).max(100).optional(),
    required_documents: requiredDocumentsSchema.optional(),
  })
  .refine(
    (item) => item.stage_id || item.stage_no,
    'Provide stage_id or stage_no.',
  )

const bulkPeriodDeadlinesSchema = z.strictObject({
  stages: z.array(periodDeadlineItemSchema).min(1).max(MAX_STAGE_NO),
  sync_stages: z.boolean().optional().default(false),
})

const createPeriodFormSchema = z.strictObject({
  stage_no: z.coerce.number().int().min(1).max(MAX_STAGE_NO).optional(),
  name: z.string().trim().min(1).max(150),
  description: z.string().max(5000).optional(),
  form_fields: formFieldsSchema.optional(),
  deadline: deadlineValue.nullable().optional().default(null),
  hard_deadline: deadlineValue.nullable().optional(),
  is_active: z.boolean().optional().default(true),
  late_penalty_percent: z.coerce.number().min(0).max(100).optional().default(5),
  required_documents: requiredDocumentsSchema.optional(),
})

const singlePeriodDeadlineSchema = z
  .strictObject({
    name: z.string().trim().min(1).max(150).optional(),
    description: z.string().max(5000).optional(),
    form_fields: formFieldsSchema.optional(),
    deadline: deadlineValue.nullable().optional(),
    hard_deadline: deadlineValue.nullable().optional(),
    is_active: z.boolean().optional(),
    late_penalty_percent: z.coerce.number().min(0).max(100).optional(),
    required_documents: requiredDocumentsSchema.optional(),
  })
  .refine(
    (data) => Object.keys(data).length > 0,
    'Provide at least one field to update.',
  )

const stageColumns =
  'id, stage_no, name, default_deadline, hard_deadline, is_active, late_penalty_percent'

function normalizePeriodStageRow(row) {
  const stageNo = Number(row.stage_no)
  const deadline = row.deadline || null
  const effectiveHard =
    row.hard_deadline ||
    (deadline ? addDaysIso(deadline, DEFAULT_HARD_DEADLINE_DAYS) : null)
  return {
    stage_id: String(row.stage_id),
    stage_no: stageNo,
    name: row.name,
    description: normalizeFormDescription(row.description, stageNo),
    form_fields: normalizeFormFields(row.form_fields, stageNo),
    deadline,
    hard_deadline: effectiveHard,
    hard_deadline_is_custom: Boolean(row.hard_deadline),
    is_active: Boolean(row.is_active),
    late_penalty_percent: Number(row.late_penalty_percent ?? 5),
    required_documents: resolveRequiredDocuments(
      stageNo,
      row.required_documents,
    ),
    is_customized: Boolean(row.is_customized),
  }
}

async function ensurePeriodFormsMaterialized(client, periodId) {
  const existingCount = await client.query(
    'SELECT COUNT(*) FROM period_form_deadlines WHERE period_id = $1',
    [periodId],
  )
  if (Number(existingCount.rows[0].count) > 0) return

  const defaults = await client.query(
    `SELECT ${stageColumns} FROM form_stages WHERE stage_no <= 5 ORDER BY stage_no, id`,
  )
  for (const stage of defaults.rows) {
    await client.query(
      `INSERT INTO period_form_deadlines (
        period_id, stage_id, name, description, form_fields, deadline, hard_deadline, is_active, late_penalty_percent, required_documents, updated_at
      ) VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, $8, $9, $10::jsonb, NOW())
      ON CONFLICT (period_id, stage_id) DO NOTHING`,
      [
        periodId,
        stage.id,
        stage.name,
        DEFAULT_FORM_DESCRIPTIONS[Number(stage.stage_no)] || '',
        JSON.stringify(defaultFormFields(stage.stage_no)),
        stage.default_deadline,
        stage.hard_deadline ??
          (stage.default_deadline
            ? addDaysIso(stage.default_deadline, DEFAULT_HARD_DEADLINE_DAYS)
            : null),
        stage.is_active,
        Number(stage.late_penalty_percent ?? 5),
        JSON.stringify(defaultRequiredDocuments(stage.stage_no)),
      ],
    )
  }
}

async function ensureCanonicalStage(client, stageNo, fallbackName) {
  const existing = await client.query(
    `SELECT ${stageColumns} FROM form_stages WHERE stage_no = $1`,
    [stageNo],
  )
  if (existing.rows[0]) return existing.rows[0]

  const inserted = await client.query(
    `INSERT INTO form_stages (stage_no, name, is_active, late_penalty_percent)
    VALUES ($1, $2, FALSE, 5)
    ON CONFLICT (stage_no) DO NOTHING
    RETURNING ${stageColumns}`,
    [stageNo, fallbackName || `Form ${stageNo}`],
  )
  if (inserted.rows[0]) return inserted.rows[0]

  const reloaded = await client.query(
    `SELECT ${stageColumns} FROM form_stages WHERE stage_no = $1`,
    [stageNo],
  )
  return requireRow(reloaded)
}

async function loadPeriodFormDeadlines(db, periodId) {
  const { rows } = await db.query(
    `SELECT fs.id AS stage_id, fs.stage_no,
      COALESCE(pfd.name, fs.name) AS name,
      pfd.description,
      pfd.form_fields,
      CASE WHEN pfd.id IS NOT NULL THEN pfd.deadline ELSE fs.default_deadline END AS deadline,
      CASE WHEN pfd.id IS NOT NULL THEN pfd.hard_deadline ELSE fs.hard_deadline END AS hard_deadline,
      COALESCE(pfd.is_active, fs.is_active) AS is_active,
      COALESCE(pfd.late_penalty_percent, fs.late_penalty_percent) AS late_penalty_percent,
      pfd.required_documents,
      (pfd.id IS NOT NULL) AS is_customized
    FROM form_stages fs
    LEFT JOIN period_form_deadlines pfd
      ON pfd.period_id = $1 AND pfd.stage_id = fs.id
    WHERE (
      (EXISTS (
        SELECT 1 FROM period_form_deadlines x WHERE x.period_id = $1
      ) AND pfd.id IS NOT NULL)
      OR (
        NOT EXISTS (
          SELECT 1 FROM period_form_deadlines x WHERE x.period_id = $1
        )
        AND fs.stage_no <= 5
      )
    )
    ORDER BY fs.stage_no, fs.id`,
    [periodId],
  )
  return rows.map(normalizePeriodStageRow)
}

export function formStagesRouter(pool) {
  const router = Router()

  router.get('/document-types', async (request, response) => {
    const documentTypes = await loadDocumentTypes(pool)
    response.json({ data: documentTypes })
  })

  router.get('/form-stages', async (request, response) => {
    const { rows } = await pool.query(
      `SELECT ${stageColumns} FROM form_stages ORDER BY stage_no, id`,
    )
    response.json({
      data: rows.map((row) => ({
        ...row,
        hard_deadline:
          row.hard_deadline ||
          (row.default_deadline
            ? addDaysIso(row.default_deadline, DEFAULT_HARD_DEADLINE_DAYS)
            : null),
        late_penalty_percent: Number(row.late_penalty_percent ?? 5),
        required_documents: defaultRequiredDocuments(row.stage_no),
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
      const nextSoft =
        input.default_deadline !== undefined
          ? input.default_deadline
          : before.default_deadline
      const nextHard = resolveNextHardDeadline(
        input.hard_deadline,
        input.default_deadline,
        nextSoft,
        before.hard_deadline,
        before.default_deadline,
      )
      validateDeadlinePair(nextSoft, nextHard)

      const payload = { ...input }
      if (
        input.hard_deadline !== undefined ||
        input.default_deadline !== undefined
      ) {
        payload.hard_deadline = nextHard
      }
      const fields = Object.keys(payload)
      const assignments = fields
        .map((field, index) => `${field} = $${index + 1}`)
        .join(', ')
      const { rows } = await client.query(
        `UPDATE form_stages SET ${assignments} WHERE id = $${fields.length + 1} RETURNING ${stageColumns}`,
        [...fields.map((field) => payload[field]), id],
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
    const [periodsRes, stagesRes, overridesRes, documentTypes] =
      await Promise.all([
        pool.query(
          'SELECT id, academic_year, is_active FROM periods ORDER BY academic_year DESC, id DESC',
        ),
        pool.query(
          `SELECT ${stageColumns} FROM form_stages ORDER BY stage_no, id`,
        ),
        pool.query(
          `SELECT period_id, stage_id, name, description, form_fields, deadline, hard_deadline, is_active, late_penalty_percent, required_documents
          FROM period_form_deadlines`,
        ),
        loadDocumentTypes(pool),
      ])

    const periods = periodsRes.rows.map((period) => {
      const overrides = overridesRes.rows.filter(
        (row) => String(row.period_id) === String(period.id),
      )
      const stages =
        overrides.length > 0
          ? overrides
              .map((override) => {
                const base = stagesRes.rows.find(
                  (stage) => String(stage.id) === String(override.stage_id),
                )
                if (!base) return null
                return normalizePeriodStageRow({
                  stage_id: base.id,
                  stage_no: base.stage_no,
                  name: override.name || base.name,
                  description: override.description,
                  form_fields: override.form_fields,
                  deadline: override.deadline,
                  hard_deadline: override.hard_deadline,
                  is_active: override.is_active,
                  late_penalty_percent: override.late_penalty_percent,
                  required_documents: override.required_documents,
                  is_customized: true,
                })
              })
              .filter(Boolean)
              .sort((a, b) => a.stage_no - b.stage_no)
          : stagesRes.rows
              .filter((stage) => stage.stage_no <= 5)
              .map((stage) =>
                normalizePeriodStageRow({
                  stage_id: stage.id,
                  stage_no: stage.stage_no,
                  name: stage.name,
                  deadline: stage.default_deadline,
                  hard_deadline: stage.hard_deadline,
                  is_active: stage.is_active,
                  late_penalty_percent: stage.late_penalty_percent,
                  required_documents: defaultRequiredDocuments(stage.stage_no),
                  is_customized: false,
                }),
              )

      return {
        ...period,
        id: String(period.id),
        stages,
      }
    })

    response.json({
      data: periods,
      document_types: documentTypes,
    })
  })

  const getPeriodForms = async (request, response) => {
    const periodId = parse(idSchema, request.params.periodId)
    const period = requireRow(
      await pool.query(
        'SELECT id, academic_year FROM periods WHERE id = $1',
        [periodId],
      ),
    )
    const [stages, documentTypes] = await Promise.all([
      loadPeriodFormDeadlines(pool, periodId),
      loadDocumentTypes(pool),
    ])
    response.json({
      data: {
        period: { ...period, id: String(period.id) },
        stages,
        document_types: documentTypes,
      },
    })
  }
  router.get('/periods/:periodId/form-deadlines', getPeriodForms)
  router.get('/periods/:periodId/forms', getPeriodForms)

  router.post('/periods/:periodId/forms', async (request, response) => {
    const periodId = parse(idSchema, request.params.periodId)
    const input = parse(createPeriodFormSchema, request.body)

    const created = await transaction(pool, async (client) => {
      const period = requireRow(
        await client.query(
          'SELECT id, academic_year FROM periods WHERE id = $1 FOR UPDATE',
          [periodId],
        ),
      )
      await ensurePeriodFormsMaterialized(client, periodId)

      const currentStages = await loadPeriodFormDeadlines(client, periodId)
      const stageNo =
        input.stage_no ??
        (currentStages.length
          ? Math.max(...currentStages.map((s) => s.stage_no)) + 1
          : 1)
      if (stageNo > MAX_STAGE_NO) {
        throw new HttpError(
          400,
          'VALIDATION_ERROR',
          `Maximum form number is ${MAX_STAGE_NO}.`,
        )
      }
      if (currentStages.some((s) => s.stage_no === stageNo)) {
        throw new HttpError(
          409,
          'FORM_ALREADY_EXISTS',
          `Form ${stageNo} already exists in period ${period.academic_year}.`,
        )
      }

      if (input.required_documents !== undefined) {
        await assertValidRequiredDocuments(client, input.required_documents)
      }
      const nextHardDeadline =
        input.hard_deadline !== undefined
          ? input.hard_deadline
          : input.deadline
            ? addDaysIso(input.deadline, DEFAULT_HARD_DEADLINE_DAYS)
            : null
      validateDeadlinePair(input.deadline, nextHardDeadline)

      const stage = await ensureCanonicalStage(client, stageNo, input.name)
      const requiredDocs = resolveRequiredDocuments(
        stageNo,
        input.required_documents ?? defaultRequiredDocuments(stageNo),
      )
      const description =
        input.description ?? DEFAULT_FORM_DESCRIPTIONS[stageNo] ?? ''
      const formFields = input.form_fields ?? defaultFormFields(stageNo)

      const { rows } = await client.query(
        `INSERT INTO period_form_deadlines (
          period_id, stage_id, name, description, form_fields, deadline, hard_deadline, is_active, late_penalty_percent, required_documents, updated_at
        ) VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, $8, $9, $10::jsonb, NOW())
        RETURNING stage_id, name, description, form_fields, deadline, hard_deadline, is_active, late_penalty_percent, required_documents`,
        [
          periodId,
          stage.id,
          input.name,
          description,
          JSON.stringify(formFields),
          input.deadline,
          nextHardDeadline,
          input.is_active,
          input.late_penalty_percent,
          JSON.stringify(requiredDocs),
        ],
      )

      const after = normalizePeriodStageRow({
        ...rows[0],
        stage_no: stage.stage_no,
        is_customized: true,
      })
      await audit(
        client,
        request.user.id,
        'period_forms.created',
        `periods/${periodId}`,
        {
          academic_year: period.academic_year,
          stage_no: stage.stage_no,
          after,
        },
      )
      return after
    })

    response.status(201).json({ data: created })
  })

  const putPeriodForms = async (request, response) => {
    const periodId = parse(idSchema, request.params.periodId)
    const input = parse(bulkPeriodDeadlinesSchema, request.body)

    const updated = await transaction(pool, async (client) => {
      const period = requireRow(
        await client.query(
          'SELECT id, academic_year FROM periods WHERE id = $1 FOR UPDATE',
          [periodId],
        ),
      )
      await ensurePeriodFormsMaterialized(client, periodId)

      const baseStages = (
        await client.query(
          `SELECT ${stageColumns} FROM form_stages ORDER BY stage_no, id`,
        )
      ).rows
      const existingRows = (
        await client.query(
          `SELECT stage_id, name, description, form_fields, deadline, hard_deadline, is_active, late_penalty_percent, required_documents
          FROM period_form_deadlines WHERE period_id = $1 FOR UPDATE`,
          [periodId],
        )
      ).rows

      const keptStageIds = new Set()

      for (const item of input.stages) {
        if (item.required_documents !== undefined) {
          await assertValidRequiredDocuments(client, item.required_documents)
        }
        let base = baseStages.find((stage) =>
          item.stage_id
            ? String(stage.id) === String(item.stage_id)
            : Number(stage.stage_no) === Number(item.stage_no),
        )
        if (!base && item.stage_no) {
          base = await ensureCanonicalStage(
            client,
            item.stage_no,
            item.name || `Form ${item.stage_no}`,
          )
          baseStages.push(base)
        }
        const stage = requireRow({ rows: base ? [base] : [] })
        const existing = existingRows.find(
          (row) => String(row.stage_id) === String(stage.id),
        )

        const nextName =
          item.name !== undefined
            ? item.name
            : existing?.name || stage.name
        const nextDescription =
          item.description !== undefined
            ? item.description
            : normalizeFormDescription(existing?.description, stage.stage_no)
        const nextFormFields =
          item.form_fields !== undefined
            ? item.form_fields
            : normalizeFormFields(existing?.form_fields, stage.stage_no)
        const nextDeadline =
          item.deadline !== undefined
            ? item.deadline
            : existing
              ? existing.deadline
              : stage.default_deadline
        const nextHardDeadline = resolveNextHardDeadline(
          item.hard_deadline,
          item.deadline,
          nextDeadline,
          existing ? existing.hard_deadline : stage.hard_deadline,
          existing ? existing.deadline : stage.default_deadline,
        )
        validateDeadlinePair(nextDeadline, nextHardDeadline)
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
        const nextRequiredDocs =
          item.required_documents !== undefined
            ? resolveRequiredDocuments(stage.stage_no, item.required_documents)
            : resolveRequiredDocuments(
                stage.stage_no,
                existing?.required_documents,
              )

        await client.query(
          `INSERT INTO period_form_deadlines (
            period_id, stage_id, name, description, form_fields, deadline, hard_deadline, is_active, late_penalty_percent, required_documents, updated_at
          ) VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, $8, $9, $10::jsonb, NOW())
          ON CONFLICT (period_id, stage_id) DO UPDATE SET
            name = EXCLUDED.name,
            description = EXCLUDED.description,
            form_fields = EXCLUDED.form_fields,
            deadline = EXCLUDED.deadline,
            hard_deadline = EXCLUDED.hard_deadline,
            is_active = EXCLUDED.is_active,
            late_penalty_percent = EXCLUDED.late_penalty_percent,
            required_documents = EXCLUDED.required_documents,
            updated_at = NOW()`,
          [
            periodId,
            stage.id,
            nextName,
            nextDescription,
            JSON.stringify(nextFormFields),
            nextDeadline,
            nextHardDeadline,
            nextActive,
            nextPenalty,
            JSON.stringify(nextRequiredDocs),
          ],
        )
        keptStageIds.add(String(stage.id))
      }

      if (input.sync_stages) {
        const toRemove = existingRows.filter(
          (row) => !keptStageIds.has(String(row.stage_id)),
        )
        for (const removed of toRemove) {
          const used = await client.query(
            `SELECT 1 FROM stage_submissions ss
            JOIN projects p ON p.id = ss.project_id
            WHERE p.period_id = $1 AND ss.stage_id = $2
            LIMIT 1`,
            [periodId, removed.stage_id],
          )
          if (used.rowCount) {
            throw new HttpError(
              409,
              'STAGE_IN_USE',
              'Cannot remove a form that already has submissions in this period. Deactivate it instead.',
            )
          }
          await client.query(
            'DELETE FROM period_form_deadlines WHERE period_id = $1 AND stage_id = $2',
            [periodId, removed.stage_id],
          )
        }
      }

      const [afterStages, documentTypes] = await Promise.all([
        loadPeriodFormDeadlines(client, periodId),
        loadDocumentTypes(client),
      ])
      await audit(
        client,
        request.user.id,
        'period_form_deadlines.updated',
        `periods/${periodId}`,
        {
          academic_year: period.academic_year,
          stages: afterStages,
        },
      )
      return {
        period: { ...period, id: String(period.id) },
        stages: afterStages,
        document_types: documentTypes,
      }
    })

    response.json({ data: updated })
  }
  router.put('/periods/:periodId/form-deadlines', putPeriodForms)
  router.put('/periods/:periodId/forms', putPeriodForms)

  const patchPeriodForm = async (request, response) => {
    const periodId = parse(idSchema, request.params.periodId)
    const stageId = parse(idSchema, request.params.stageId)
    const input = parse(singlePeriodDeadlineSchema, request.body)

    const updated = await transaction(pool, async (client) => {
      requireRow(
        await client.query('SELECT id FROM periods WHERE id = $1 FOR UPDATE', [
          periodId,
        ]),
      )
      await ensurePeriodFormsMaterialized(client, periodId)
      if (input.required_documents !== undefined) {
        await assertValidRequiredDocuments(client, input.required_documents)
      }
      const stage = requireRow(
        await client.query(
          `SELECT ${stageColumns} FROM form_stages WHERE id = $1`,
          [stageId],
        ),
      )
      const existingRes = await client.query(
        `SELECT name, description, form_fields, deadline, hard_deadline, is_active, late_penalty_percent, required_documents
        FROM period_form_deadlines
        WHERE period_id = $1 AND stage_id = $2 FOR UPDATE`,
        [periodId, stageId],
      )
      const existing = existingRes.rows[0]

      const nextName =
        input.name !== undefined
          ? input.name
          : existing?.name || stage.name
      const nextDescription =
        input.description !== undefined
          ? input.description
          : normalizeFormDescription(existing?.description, stage.stage_no)
      const nextFormFields =
        input.form_fields !== undefined
          ? input.form_fields
          : normalizeFormFields(existing?.form_fields, stage.stage_no)
      const nextDeadline =
        input.deadline !== undefined
          ? input.deadline
          : existing
            ? existing.deadline
            : stage.default_deadline
      const nextHardDeadline = resolveNextHardDeadline(
        input.hard_deadline,
        input.deadline,
        nextDeadline,
        existing ? existing.hard_deadline : stage.hard_deadline,
        existing ? existing.deadline : stage.default_deadline,
      )
      validateDeadlinePair(nextDeadline, nextHardDeadline)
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
      const nextRequiredDocs =
        input.required_documents !== undefined
          ? resolveRequiredDocuments(stage.stage_no, input.required_documents)
          : resolveRequiredDocuments(
              stage.stage_no,
              existing?.required_documents,
            )

      const { rows } = await client.query(
        `INSERT INTO period_form_deadlines (
          period_id, stage_id, name, description, form_fields, deadline, hard_deadline, is_active, late_penalty_percent, required_documents, updated_at
        ) VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, $8, $9, $10::jsonb, NOW())
        ON CONFLICT (period_id, stage_id) DO UPDATE SET
          name = EXCLUDED.name,
          description = EXCLUDED.description,
          form_fields = EXCLUDED.form_fields,
          deadline = EXCLUDED.deadline,
          hard_deadline = EXCLUDED.hard_deadline,
          is_active = EXCLUDED.is_active,
          late_penalty_percent = EXCLUDED.late_penalty_percent,
          required_documents = EXCLUDED.required_documents,
          updated_at = NOW()
        RETURNING stage_id, name, description, form_fields, deadline, hard_deadline, is_active, late_penalty_percent, required_documents`,
        [
          periodId,
          stageId,
          nextName,
          nextDescription,
          JSON.stringify(nextFormFields),
          nextDeadline,
          nextHardDeadline,
          nextActive,
          nextPenalty,
          JSON.stringify(nextRequiredDocs),
        ],
      )

      const after = normalizePeriodStageRow({
        ...rows[0],
        stage_no: stage.stage_no,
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
  }
  router.patch('/periods/:periodId/form-deadlines/:stageId', patchPeriodForm)
  router.patch('/periods/:periodId/forms/:stageId', patchPeriodForm)

  router.delete(
    '/periods/:periodId/forms/:stageId',
    async (request, response) => {
      const periodId = parse(idSchema, request.params.periodId)
      const stageId = parse(idSchema, request.params.stageId)

      await transaction(pool, async (client) => {
        const period = requireRow(
          await client.query(
            'SELECT id, academic_year FROM periods WHERE id = $1 FOR UPDATE',
            [periodId],
          ),
        )
        await ensurePeriodFormsMaterialized(client, periodId)

        const allPeriodRows = (
          await client.query(
            `SELECT pfd.stage_id, fs.stage_no, COALESCE(pfd.name, fs.name) AS name
            FROM period_form_deadlines pfd
            JOIN form_stages fs ON fs.id = pfd.stage_id
            WHERE pfd.period_id = $1 FOR UPDATE OF pfd`,
            [periodId],
          )
        ).rows
        const target = allPeriodRows.find(
          (row) => String(row.stage_id) === String(stageId),
        )
        if (!target) {
          throw new HttpError(404, 'NOT_FOUND', 'The form was not found in this period.')
        }
        if (allPeriodRows.length <= 1) {
          throw new HttpError(
            409,
            'LAST_STAGE_REQUIRED',
            'A period must keep at least one form.',
          )
        }

        const used = await client.query(
          `SELECT 1 FROM stage_submissions ss
          JOIN projects p ON p.id = ss.project_id
          WHERE p.period_id = $1 AND ss.stage_id = $2
          LIMIT 1`,
          [periodId, stageId],
        )
        if (used.rowCount) {
          throw new HttpError(
            409,
            'STAGE_IN_USE',
            'Cannot remove a form that already has submissions in this period. Deactivate it instead.',
          )
        }

        await client.query(
          'DELETE FROM period_form_deadlines WHERE period_id = $1 AND stage_id = $2',
          [periodId, stageId],
        )
        await audit(
          client,
          request.user.id,
          'period_forms.deleted',
          `periods/${periodId}`,
          {
            academic_year: period.academic_year,
            stage_id: String(stageId),
            stage_no: target.stage_no,
            name: target.name,
          },
        )
      })

      response.status(204).end()
    },
  )

  return router
}
