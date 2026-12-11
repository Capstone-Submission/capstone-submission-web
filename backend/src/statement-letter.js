import fsp from 'node:fs/promises'
import path from 'node:path'
import { Router } from 'express'
import { z } from 'zod'
import { requireAuth } from './auth.js'
import { sendProtectedAttachment } from './comment-attachments.js'
import { audit, transaction } from './db.js'
import { inspectPdfFile, resolveUploadDir } from './documents.js'
import { HttpError } from './errors.js'
import { loadProjectAccess } from './permissions.js'
import { idSchema, parse } from './validation.js'

const MAX_STATEMENT_UPLOAD_BYTES = 100 * 1024 * 1024

const statementDraftSchema = z
  .strictObject({
    city: z.string().trim().min(1).max(100).optional(),
    letter_date: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD date format.')
      .optional(),
    declaration: z.string().trim().min(1).max(5000).optional(),
    note: z.string().trim().max(2000).optional(),
  })
  .refine(
    (data) => Object.keys(data).length > 0,
    'Provide at least one field to save.',
  )

const statementSubmitSchema = z
  .strictObject({
    note: z.string().trim().max(2000).optional(),
  })
  .optional()

const statementApproveSchema = z
  .strictObject({
    note: z.string().trim().max(2000).optional(),
    document_id: z.union([z.string(), z.number()]).optional(),
  })
  .optional()

const statementRevisionSchema = z.strictObject({
  note: z.string().trim().min(1).max(2000),
  document_id: z.union([z.string(), z.number()]).optional(),
})

function safeUnlink(filePath) {
  if (!filePath) return Promise.resolve()
  return fsp.unlink(filePath).catch(() => {})
}

function formatDateOnly(value) {
  if (!value) return null
  if (typeof value === 'string') return value.slice(0, 10)
  const year = value.getFullYear()
  const month = String(value.getMonth() + 1).padStart(2, '0')
  const day = String(value.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function formatDocumentRow(row) {
  return {
    id: String(row.id),
    submission_id: String(row.submission_id),
    original_name: row.original_name,
    size_bytes: row.size_bytes == null ? null : Number(row.size_bytes),
    mime_type: row.mime_type,
    version: Number(row.version),
    status: row.status,
    uploaded_by: row.uploaded_by ? String(row.uploaded_by) : null,
    uploaded_by_name: row.uploaded_by_name || null,
    created_at: row.created_at,
  }
}

export async function loadStatementLetter(
  db,
  projectId,
  { capabilities = null } = {},
) {
  const { rows } = await db.query(
    `SELECT sl.id, sl.project_id, sl.status, sl.city, sl.letter_date,
      sl.declaration, sl.note, sl.submitted_by, sub_u.name AS submitted_by_name,
      sl.submitted_at, sl.reviewed_by, rev_u.name AS reviewed_by_name,
      sl.reviewed_at, sl.approved_at, sl.review_note,
      sl.created_at, sl.updated_at
    FROM statement_letter_submissions sl
    LEFT JOIN users sub_u ON sub_u.id = sl.submitted_by
    LEFT JOIN users rev_u ON rev_u.id = sl.reviewed_by
    WHERE sl.project_id = $1`,
    [projectId],
  )
  const submission = rows[0]

  let documents = []
  let history = []
  if (submission) {
    const docsRes = await db.query(
      `SELECT d.id, d.submission_id, d.original_name, d.size_bytes,
        d.mime_type, d.version, d.status, d.uploaded_by,
        u.name AS uploaded_by_name, d.created_at
      FROM statement_letter_documents d
      LEFT JOIN users u ON u.id = d.uploaded_by
      WHERE d.submission_id = $1
      ORDER BY d.version DESC, d.created_at DESC, d.id DESC`,
      [submission.id],
    )
    documents = docsRes.rows.map(formatDocumentRow)

    const histRes = await db.query(
      `SELECT h.id, h.submission_id, h.from_status, h.to_status,
        h.changed_by, u.name AS changed_by_name, u.role AS changed_by_role,
        h.note, h.created_at
      FROM statement_letter_history h
      LEFT JOIN users u ON u.id = h.changed_by
      WHERE h.submission_id = $1
      ORDER BY h.created_at DESC, h.id DESC`,
      [submission.id],
    )
    history = histRes.rows
  }

  const activeDocument = documents.find((doc) => doc.status === 'active') || null
  const archivedDocuments = documents.filter((doc) => doc.status !== 'active')
  const status = submission?.status || 'not_started'
  const isLeader = Boolean(capabilities?.submit_stage)
  const canReview = Boolean(capabilities?.review)

  return {
    id: submission ? String(submission.id) : null,
    project_id: String(projectId),
    status,
    city: submission?.city || 'Cikarang',
    letter_date: formatDateOnly(submission?.letter_date),
    declaration: submission?.declaration || null,
    note: submission?.note || '',
    submitted_by: submission?.submitted_by
      ? String(submission.submitted_by)
      : null,
    submitted_by_name: submission?.submitted_by_name || null,
    submitted_at: submission?.submitted_at || null,
    reviewed_by: submission?.reviewed_by
      ? String(submission.reviewed_by)
      : null,
    reviewed_by_name: submission?.reviewed_by_name || null,
    reviewed_at: submission?.reviewed_at || null,
    approved_at: submission?.approved_at || null,
    review_note: submission?.review_note || null,
    active_document: activeDocument,
    archived_documents: archivedDocuments,
    history,
    can_edit: isLeader && status !== 'approved',
    can_upload: isLeader && status !== 'approved',
    can_submit:
      isLeader &&
      ['draft', 'revision_needed'].includes(status) &&
      Boolean(activeDocument),
    can_review: canReview && status === 'submitted',
  }
}

async function ensureSubmissionLocked(client, projectId) {
  await client.query(
    `INSERT INTO statement_letter_submissions (project_id, status)
    VALUES ($1, 'not_started')
    ON CONFLICT (project_id) DO NOTHING`,
    [projectId],
  )
  const { rows } = await client.query(
    `SELECT id, status FROM statement_letter_submissions
    WHERE project_id = $1 FOR UPDATE`,
    [projectId],
  )
  return rows[0]
}

export async function saveStatementLetterDraft(
  pool,
  { projectId, actor, body },
) {
  const input = parse(statementDraftSchema, body)

  return transaction(pool, async (client) => {
    await client.query('SELECT id FROM projects WHERE id = $1 FOR UPDATE', [
      projectId,
    ])
    const { capabilities } = await loadProjectAccess(client, actor, projectId)
    if (!capabilities.submit_stage) {
      throw new HttpError(
        403,
        'FORBIDDEN',
        'Only the group leader can edit the statement letter submission.',
      )
    }

    const submission = await ensureSubmissionLocked(client, projectId)
    if (submission.status === 'approved') {
      throw new HttpError(
        409,
        'INVALID_TRANSITION',
        'The statement letter has already been approved and cannot be edited.',
      )
    }

    const nextStatus =
      submission.status === 'not_started' ? 'draft' : submission.status
    const sets = ['status = $1', 'updated_at = NOW()']
    const values = [nextStatus]
    const add = (col, val) => {
      values.push(val)
      sets.push(`${col} = $${values.length}`)
    }
    if (input.city !== undefined) add('city', input.city)
    if (input.letter_date !== undefined) add('letter_date', input.letter_date)
    if (input.declaration !== undefined) add('declaration', input.declaration)
    if (input.note !== undefined) add('note', input.note)

    values.push(submission.id)
    await client.query(
      `UPDATE statement_letter_submissions SET ${sets.join(', ')} WHERE id = $${values.length}`,
      values,
    )

    if (submission.status !== nextStatus) {
      await client.query(
        `INSERT INTO statement_letter_history (
          submission_id, from_status, to_status, changed_by, note
        ) VALUES ($1, $2, $3, $4, $5)`,
        [
          submission.id,
          submission.status,
          nextStatus,
          actor.id,
          'Statement letter draft saved',
        ],
      )
    }

    await audit(
      client,
      actor.id,
      'statement_letter.draft_saved',
      `projects/${projectId}`,
      { submission_id: submission.id },
    )

    return loadStatementLetter(client, projectId, { capabilities })
  })
}

export async function uploadStatementLetterDocument(
  pool,
  uploadDir,
  { projectId, actor, file },
) {
  if (!file) {
    throw new HttpError(
      400,
      'FILE_REQUIRED',
      'Attach a signed statement letter PDF in the "file" field.',
    )
  }

  try {
    const ext = path.extname(file.originalname || '').toLowerCase()
    if (ext && ext !== '.pdf') {
      throw new HttpError(
        400,
        'INVALID_FILE_TYPE',
        'Statement letter uploads accept PDF files only.',
      )
    }
    const inspection = await inspectPdfFile(file.path)
    if (!inspection.valid) {
      throw new HttpError(
        400,
        'INVALID_FILE_TYPE',
        'The uploaded file is not a valid PDF document.',
      )
    }
    if (inspection.size > MAX_STATEMENT_UPLOAD_BYTES) {
      throw new HttpError(
        413,
        'FILE_TOO_LARGE',
        'The statement letter PDF exceeds the 100 MB limit.',
      )
    }

    const resolvedDir = resolveUploadDir(uploadDir)
    const relativeFilePath = path
      .relative(resolvedDir, file.path)
      .replace(/\\/g, '/')

    return await transaction(pool, async (client) => {
      await client.query('SELECT id FROM projects WHERE id = $1 FOR UPDATE', [
        projectId,
      ])
      const { capabilities } = await loadProjectAccess(client, actor, projectId)
      if (!capabilities.submit_stage) {
        throw new HttpError(
          403,
          'FORBIDDEN',
          'Only the group leader can upload the statement letter PDF.',
        )
      }

      const submission = await ensureSubmissionLocked(client, projectId)
      if (submission.status === 'approved') {
        throw new HttpError(
          409,
          'INVALID_TRANSITION',
          'The statement letter cannot be replaced after approval.',
        )
      }

      const settingsRow = await client.query(
        'SELECT value FROM system_settings WHERE id = 1',
      )
      const settings = settingsRow.rows[0]?.value || {}
      const totalProjectBytes =
        Number(settings.total_project_mb ?? 300) * 1024 * 1024

      const stageBytesRes = await client.query(
        `SELECT COALESCE(SUM(d.size_bytes), 0) AS total_bytes
        FROM documents d
        JOIN stage_submissions ss ON ss.id = d.stage_submission_id
        WHERE ss.project_id = $1 AND d.status = 'active'`,
        [projectId],
      )
      const currentStageBytes = Number(stageBytesRes.rows[0].total_bytes)
      if (currentStageBytes + inspection.size > totalProjectBytes) {
        throw new HttpError(
          413,
          'PROJECT_SIZE_LIMIT_EXCEEDED',
          'Uploading this file would exceed the total project storage limit.',
        )
      }

      await client.query(
        `UPDATE statement_letter_documents
        SET status = 'archived'
        WHERE submission_id = $1 AND status = 'active'`,
        [submission.id],
      )

      const versionRes = await client.query(
        `SELECT COALESCE(MAX(version), 0) AS max_version
        FROM statement_letter_documents WHERE submission_id = $1`,
        [submission.id],
      )
      const nextVersion = Number(versionRes.rows[0].max_version) + 1

      const inserted = await client.query(
        `INSERT INTO statement_letter_documents (
          submission_id, file_path, original_name, size_bytes, mime_type,
          sha256, version, status, uploaded_by
        ) VALUES ($1, $2, $3, $4, 'application/pdf', $5, $6, 'active', $7)
        RETURNING id`,
        [
          submission.id,
          relativeFilePath,
          path.basename(file.originalname || 'statement-letter.pdf').slice(0, 255),
          inspection.size,
          inspection.sha256,
          nextVersion,
          actor.id,
        ],
      )

      const nextStatus =
        submission.status === 'not_started' ? 'draft' : submission.status
      await client.query(
        `UPDATE statement_letter_submissions
        SET status = $1, updated_at = NOW()
        WHERE id = $2`,
        [nextStatus, submission.id],
      )

      if (submission.status === 'submitted') {
        // Replacing the PDF while awaiting review keeps the submission in the
        // advisor's queue; leave a trace so the advisor can see it changed.
        await client.query(
          `INSERT INTO statement_letter_history (
            submission_id, from_status, to_status, changed_by, note
          ) VALUES ($1, 'submitted', 'submitted', $2, $3)`,
          [
            submission.id,
            actor.id,
            `Signed statement letter PDF replaced with version ${nextVersion} while awaiting review`,
          ],
        )
        await client.query(
          `UPDATE statement_letter_submissions SET submitted_at = NOW() WHERE id = $1`,
          [submission.id],
        )
      }

      if (submission.status === 'not_started') {
        await client.query(
          `INSERT INTO statement_letter_history (
            submission_id, from_status, to_status, changed_by, note
          ) VALUES ($1, $2, $3, $4, $5)`,
          [
            submission.id,
            'not_started',
            'draft',
            actor.id,
            'Signed statement letter PDF uploaded',
          ],
        )
      }

      await audit(
        client,
        actor.id,
        'statement_letter.document_uploaded',
        `projects/${projectId}`,
        {
          document_id: inserted.rows[0].id,
          version: nextVersion,
          size_bytes: inspection.size,
        },
      )

      return loadStatementLetter(client, projectId, { capabilities })
    })
  } catch (error) {
    await safeUnlink(file.path)
    throw error
  }
}

export async function submitStatementLetter(pool, { projectId, actor, body }) {
  const input = parse(statementSubmitSchema, body)
  const note = input?.note || null

  return transaction(pool, async (client) => {
    await client.query('SELECT id FROM projects WHERE id = $1 FOR UPDATE', [
      projectId,
    ])
    const { capabilities } = await loadProjectAccess(client, actor, projectId)
    if (!capabilities.submit_stage) {
      throw new HttpError(
        403,
        'FORBIDDEN',
        'Only the group leader can submit the statement letter.',
      )
    }

    const submission = await ensureSubmissionLocked(client, projectId)
    if (!['draft', 'revision_needed'].includes(submission.status)) {
      throw new HttpError(
        409,
        'INVALID_TRANSITION',
        `Cannot submit a statement letter that is ${submission.status.replace('_', ' ')}.`,
      )
    }

    const activeDoc = await client.query(
      `SELECT id FROM statement_letter_documents
      WHERE submission_id = $1 AND status = 'active' LIMIT 1`,
      [submission.id],
    )
    if (!activeDoc.rowCount) {
      throw new HttpError(
        409,
        'STATEMENT_DOCUMENT_REQUIRED',
        'Upload the signed statement letter PDF before submitting.',
      )
    }

    await client.query(
      `UPDATE statement_letter_submissions
      SET status = 'submitted',
          submitted_by = $1,
          submitted_at = COALESCE(submitted_at, NOW()),
          note = COALESCE($2, note),
          updated_at = NOW()
      WHERE id = $3`,
      [actor.id, note, submission.id],
    )

    await client.query(
      `INSERT INTO statement_letter_history (
        submission_id, from_status, to_status, changed_by, note
      ) VALUES ($1, $2, 'submitted', $3, $4)`,
      [submission.id, submission.status, actor.id, note],
    )

    await audit(
      client,
      actor.id,
      'statement_letter.submitted',
      `projects/${projectId}`,
      { submission_id: submission.id, note },
    )

    return loadStatementLetter(client, projectId, { capabilities })
  })
}

export async function reviewStatementLetter(
  pool,
  { projectId, actor, decision, body },
) {
  const input =
    decision === 'request_revision'
      ? parse(statementRevisionSchema, body)
      : parse(statementApproveSchema, body)
  const trimmedNote = typeof input?.note === 'string' ? input.note.trim() : ''

  return transaction(pool, async (client) => {
    await client.query('SELECT id FROM projects WHERE id = $1 FOR UPDATE', [
      projectId,
    ])
    const { capabilities } = await loadProjectAccess(client, actor, projectId)
    if (!capabilities.review) {
      throw new HttpError(
        403,
        'FORBIDDEN',
        'Only the assigned advisor or Super Admin can review the statement letter.',
      )
    }

    const submission = await ensureSubmissionLocked(client, projectId)
    if (submission.status !== 'submitted') {
      throw new HttpError(
        409,
        'INVALID_TRANSITION',
        `Cannot ${decision.replace('_', ' ')} a statement letter that is ${submission.status.replace('_', ' ')}.`,
      )
    }

    // The student may replace the PDF while it awaits review. Refuse a decision
    // made on a version that is no longer the active one.
    if (input?.document_id !== undefined) {
      const active = await client.query(
        `SELECT id FROM statement_letter_documents
        WHERE submission_id = $1 AND status = 'active' LIMIT 1`,
        [submission.id],
      )
      if (String(active.rows[0]?.id ?? '') !== String(input.document_id)) {
        throw new HttpError(
          409,
          'STATEMENT_DOCUMENT_CHANGED',
          'The student replaced the statement letter PDF. Reload and review the latest version before deciding.',
        )
      }
    }

    const targetStatus =
      decision === 'approve' ? 'approved' : 'revision_needed'

    await client.query(
      `UPDATE statement_letter_submissions
      SET status = $1,
          reviewed_by = $2,
          reviewed_at = NOW(),
          approved_at = CASE WHEN $1 = 'approved' THEN NOW() ELSE approved_at END,
          review_note = $3,
          updated_at = NOW()
      WHERE id = $4`,
      [targetStatus, actor.id, trimmedNote || null, submission.id],
    )

    await client.query(
      `INSERT INTO statement_letter_history (
        submission_id, from_status, to_status, changed_by, note
      ) VALUES ($1, $2, $3, $4, $5)`,
      [
        submission.id,
        submission.status,
        targetStatus,
        actor.id,
        trimmedNote || null,
      ],
    )

    await audit(
      client,
      actor.id,
      `statement_letter.${decision}`,
      `projects/${projectId}`,
      {
        submission_id: submission.id,
        from: submission.status,
        to: targetStatus,
        note: trimmedNote || null,
      },
    )

    return loadStatementLetter(client, projectId, { capabilities })
  })
}

export function statementLetterDeliveryRouter({ pool, config }) {
  const router = Router()
  router.use(requireAuth(pool, config.jwtSecret))

  router.get('/:id/file', async (request, response) => {
    const id = parse(idSchema, request.params.id)
    const { rows } = await pool.query(
      `SELECT d.id, d.file_path, d.original_name, d.mime_type,
        sl.project_id
      FROM statement_letter_documents d
      JOIN statement_letter_submissions sl ON sl.id = d.submission_id
      WHERE d.id = $1`,
      [id],
    )
    const doc = rows[0]
    if (!doc) {
      throw new HttpError(
        404,
        'NOT_FOUND',
        'The statement letter document was not found.',
      )
    }

    const { membership, capabilities } = await loadProjectAccess(
      pool,
      request.user,
      doc.project_id,
    )
    if (!capabilities.download_files) {
      if (request.user.role === 'student' && !membership) {
        throw new HttpError(
          404,
          'NOT_FOUND',
          'The statement letter document was not found.',
        )
      }
      throw new HttpError(
        403,
        'FORBIDDEN',
        'You are not allowed to download this statement letter.',
      )
    }

    await audit(
      pool,
      request.user.id,
      'statement_letter.document_downloaded',
      `statement_letter_documents/${doc.id}`,
      { project_id: String(doc.project_id) },
    )

    await sendProtectedAttachment({
      response,
      uploadDir: config.uploadDir,
      relativePath: doc.file_path,
      originalName: doc.original_name,
      mimeType: doc.mime_type || 'application/pdf',
      fallbackName: `statement-letter-${doc.id}.pdf`,
    })
  })

  return router
}
