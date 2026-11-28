import { Router } from 'express'
import { z } from 'zod'
import { transaction, audit } from './db.js'
import { HttpError } from './errors.js'
import { parse, requireRow } from './validation.js'

const documentTypes = z.enum([
  'individual_report',
  'group_report',
  'defense_clearance',
  'turnitin_result',
  'validated_consultation_sheet',
  'chatgpt_zero_result',
  'ppt_defense',
  'poster',
  'installation_guide',
  'user_guide_manual',
])

const fileLimit = z.strictObject({
  max_mb: z.number().int().positive().max(10240),
  extensions: z
    .array(z.enum(['pdf', 'jpg', 'png', 'pptx']))
    .min(1)
    .max(4)
    .refine(
      (values) => new Set(values).size === values.length,
      'Extensions must be unique.',
    ),
})

const settingsPatch = z
  .strictObject({
    total_project_mb: z.number().int().positive().max(10240).optional(),
    max_pdfs_per_form: z.number().int().min(1).max(20).optional(),
    document_limits: z
      .partialRecord(documentTypes, fileLimit)
      .refine(
        (value) => Object.keys(value).length > 0,
        'Provide a document limit.',
      )
      .optional(),
  })
  .refine(
    (data) => Object.keys(data).length > 0,
    'Provide at least one setting.',
  )

function normalizeSettings(value) {
  return {
    max_pdfs_per_form: 3,
    ...value,
  }
}

export function settingsRouter(pool) {
  const router = Router()

  router.get('/settings', async (request, response) => {
    const { rows } = await pool.query(
      'SELECT value, updated_at FROM system_settings WHERE id = 1',
    )
    response.json({
      data: {
        ...normalizeSettings(requireRow({ rows }).value),
        updated_at: rows[0].updated_at,
      },
    })
  })

  router.patch('/settings', async (request, response) => {
    const patch = parse(settingsPatch, request.body)
    const result = await transaction(pool, async (client) => {
      const before = normalizeSettings(
        requireRow(
          await client.query(
            'SELECT value FROM system_settings WHERE id = 1 FOR UPDATE',
          ),
        ).value,
      )
      const after = {
        ...before,
        ...patch,
        document_limits: {
          ...before.document_limits,
          ...patch.document_limits,
        },
      }
      if (
        Object.values(after.document_limits).some(
          (limit) => limit.max_mb > after.total_project_mb,
        )
      ) {
        throw new HttpError(
          400,
          'VALIDATION_ERROR',
          'A document limit must not exceed the total project limit.',
        )
      }
      const { rows } = await client.query(
        'UPDATE system_settings SET value = $1, updated_at = NOW() WHERE id = 1 RETURNING updated_at',
        [JSON.stringify(after)],
      )
      await audit(
        client,
        request.user.id,
        'settings.updated',
        'system_settings/1',
        { before, after },
      )
      return { ...after, updated_at: rows[0].updated_at }
    })
    response.json({ data: result })
  })

  return router
}
