import { Router } from 'express'
import { z } from 'zod'
import { transaction, audit } from './db.js'
import { HttpError } from './errors.js'
import { parse, requireRow } from './validation.js'

const docKeySchema = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .regex(
    /^[a-z0-9_]+$/,
    'Use lowercase letters, numbers, and underscores only.',
  )

const extensionEnum = z.enum(['pdf', 'jpg', 'png', 'pptx'])

const fileLimit = z.strictObject({
  label: z.string().trim().min(1).max(120).optional(),
  max_mb: z.number().int().positive().max(10240),
  extensions: z
    .array(extensionEnum)
    .min(1)
    .max(4)
    .refine(
      (values) => new Set(values).size === values.length,
      'Extensions must be unique.',
    ),
})

const createLimitSchema = z.strictObject({
  key: docKeySchema.optional(),
  label: z.string().trim().min(1).max(120),
  max_mb: z.coerce.number().int().positive().max(10240),
  extensions: z
    .array(extensionEnum)
    .min(1)
    .max(4)
    .refine(
      (values) => new Set(values).size === values.length,
      'Extensions must be unique.',
    ),
})

const updateLimitSchema = z
  .strictObject({
    label: z.string().trim().min(1).max(120).optional(),
    max_mb: z.coerce.number().int().positive().max(10240).optional(),
    extensions: z
      .array(extensionEnum)
      .min(1)
      .max(4)
      .refine(
        (values) => new Set(values).size === values.length,
        'Extensions must be unique.',
      )
      .optional(),
  })
  .refine(
    (data) => Object.keys(data).length > 0,
    'Provide at least one field to update.',
  )

const settingsPatch = z
  .strictObject({
    total_project_mb: z.number().int().positive().max(10240).optional(),
    max_pdfs_per_form: z.number().int().min(1).max(20).optional(),
    reshuffle_max_requests: z.number().int().min(0).max(100).optional(),
    reshuffle_max_stage_no: z.number().int().min(1).max(20).optional(),
    // Highest form students may work on before the statement letter is
    // approved. 0 = none, 20 = effectively no restriction.
    statement_letter_max_stage_no: z.number().int().min(0).max(20).optional(),
    document_limits: z
      .record(docKeySchema, fileLimit)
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
    reshuffle_max_requests: 1,
    reshuffle_max_stage_no: 2,
    statement_letter_max_stage_no: 2,
    ...value,
  }
}

function slugifyDocKey(label) {
  return label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 100)
}

function ensureLimitsWithinTotal(after) {
  if (
    Object.values(after.document_limits || {}).some(
      (limit) => limit.max_mb > after.total_project_mb,
    )
  ) {
    throw new HttpError(
      400,
      'VALIDATION_ERROR',
      'A document limit must not exceed the total project limit.',
    )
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
      ensureLimitsWithinTotal(after)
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

  router.post('/settings/document-limits', async (request, response) => {
    const input = parse(createLimitSchema, request.body)
    const key = input.key || slugifyDocKey(input.label)
    if (!key || key === 'form_pdf') {
      throw new HttpError(
        400,
        'VALIDATION_ERROR',
        'Provide a valid unique document type key.',
      )
    }

    const result = await transaction(pool, async (client) => {
      const before = normalizeSettings(
        requireRow(
          await client.query(
            'SELECT value FROM system_settings WHERE id = 1 FOR UPDATE',
          ),
        ).value,
      )
      if (Object.hasOwn(before.document_limits || {}, key)) {
        throw new HttpError(
          409,
          'DUPLICATE_DOCUMENT_TYPE',
          `Document limit "${key}" already exists.`,
        )
      }

      const entry = {
        label: input.label,
        max_mb: input.max_mb,
        extensions: input.extensions,
      }
      const after = {
        ...before,
        document_limits: {
          ...before.document_limits,
          [key]: entry,
        },
      }
      ensureLimitsWithinTotal(after)

      const { rows } = await client.query(
        'UPDATE system_settings SET value = $1, updated_at = NOW() WHERE id = 1 RETURNING updated_at',
        [JSON.stringify(after)],
      )
      await audit(
        client,
        request.user.id,
        'settings.document_limit_created',
        'system_settings/1',
        { key, entry },
      )
      return { ...after, updated_at: rows[0].updated_at }
    })

    response.status(201).json({ data: result, key })
  })

  const updateOneLimit = async (request, response) => {
    const key = parse(docKeySchema, request.params.type)
    const input = parse(updateLimitSchema, request.body)

    const result = await transaction(pool, async (client) => {
      const before = normalizeSettings(
        requireRow(
          await client.query(
            'SELECT value FROM system_settings WHERE id = 1 FOR UPDATE',
          ),
        ).value,
      )
      const current = before.document_limits?.[key]
      if (!current) {
        throw new HttpError(
          404,
          'NOT_FOUND',
          'The document limit was not found.',
        )
      }

      const nextEntry = {
        ...current,
        ...(input.label !== undefined ? { label: input.label } : {}),
        ...(input.max_mb !== undefined ? { max_mb: input.max_mb } : {}),
        ...(input.extensions !== undefined
          ? { extensions: input.extensions }
          : {}),
      }
      const after = {
        ...before,
        document_limits: {
          ...before.document_limits,
          [key]: nextEntry,
        },
      }
      ensureLimitsWithinTotal(after)

      const { rows } = await client.query(
        'UPDATE system_settings SET value = $1, updated_at = NOW() WHERE id = 1 RETURNING updated_at',
        [JSON.stringify(after)],
      )
      await audit(
        client,
        request.user.id,
        'settings.document_limit_updated',
        'system_settings/1',
        { key, before: current, after: nextEntry },
      )
      return { ...after, updated_at: rows[0].updated_at }
    })

    response.json({ data: result })
  }
  router.patch('/settings/document-limits/:type', updateOneLimit)
  router.put('/settings/document-limits/:type', updateOneLimit)

  router.delete(
    '/settings/document-limits/:type',
    async (request, response) => {
      const key = parse(docKeySchema, request.params.type)

      const result = await transaction(pool, async (client) => {
        const before = normalizeSettings(
          requireRow(
            await client.query(
              'SELECT value FROM system_settings WHERE id = 1 FOR UPDATE',
            ),
          ).value,
        )
        const removed = before.document_limits?.[key]
        if (!removed) {
          throw new HttpError(
            404,
            'NOT_FOUND',
            'The document limit was not found.',
          )
        }

        const inForms = await client.query(
          `SELECT 1 FROM period_form_deadlines
          WHERE required_documents ? $1
          LIMIT 1`,
          [key],
        )
        if (inForms.rowCount) {
          throw new HttpError(
            409,
            'DOCUMENT_TYPE_IN_USE',
            'This document type is required by a period form configuration. Remove it from the form checklist first.',
          )
        }

        const inDocuments = await client.query(
          'SELECT 1 FROM documents WHERE doc_type = $1 LIMIT 1',
          [key],
        )
        if (inDocuments.rowCount) {
          throw new HttpError(
            409,
            'DOCUMENT_TYPE_IN_USE',
            'This document type is already used by uploaded student documents and cannot be deleted.',
          )
        }

        const remaining = { ...before.document_limits }
        delete remaining[key]
        const after = {
          ...before,
          document_limits: remaining,
        }

        const { rows } = await client.query(
          'UPDATE system_settings SET value = $1, updated_at = NOW() WHERE id = 1 RETURNING updated_at',
          [JSON.stringify(after)],
        )
        await audit(
          client,
          request.user.id,
          'settings.document_limit_deleted',
          'system_settings/1',
          { key, removed },
        )
        return { ...after, updated_at: rows[0].updated_at }
      })

      response.json({ data: result })
    },
  )

  return router
}
