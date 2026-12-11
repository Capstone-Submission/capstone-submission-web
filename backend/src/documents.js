import crypto from 'node:crypto'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Router } from 'express'
import multer from 'multer'
import { z } from 'zod'
import { audit, transaction } from './db.js'
import { HttpError } from './errors.js'
import { requireAuth } from './auth.js'
import { loadProjectAccess } from './permissions.js'
import {
  loadStageStates,
  STAGE_STATUS,
  statementLetterLockedError,
} from './stage-engine.js'
import { idSchema, parse } from './validation.js'
import {
  isGenericFormDocType,
  resolveRequiredDocuments,
} from './document-checklist.js'

const PDF_MAGIC = Buffer.from('%PDF-')
const MAX_UPLOAD_HARD_LIMIT_BYTES = 100 * 1024 * 1024
const DEFAULT_UPLOAD_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../uploads',
)

export function resolveUploadDir(uploadDir) {
  return path.resolve(uploadDir || DEFAULT_UPLOAD_DIR)
}

const uploadBodySchema = z.strictObject({
  doc_type: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .regex(/^[a-z0-9_]+$/, 'Use lowercase letters, numbers, and underscores.')
    .optional(),
  replace_document_id: idSchema.optional(),
})

function safeUnlink(filePath) {
  if (!filePath) return Promise.resolve()
  return fsp.unlink(filePath).catch(() => {})
}

export async function inspectPdfFile(filePath) {
  const handle = await fsp.open(filePath, 'r')
  try {
    const stat = await handle.stat()
    if (!stat.size) return { valid: false, size: 0, sha256: null }

    const header = Buffer.alloc(PDF_MAGIC.length)
    const { bytesRead } = await handle.read(header, 0, PDF_MAGIC.length, 0)
    if (bytesRead < PDF_MAGIC.length || !header.equals(PDF_MAGIC)) {
      return { valid: false, size: stat.size, sha256: null }
    }
  } finally {
    await handle.close()
  }

  const sha256 = await new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256')
    const stream = fs.createReadStream(filePath)
    stream.on('data', (chunk) => hash.update(chunk))
    stream.on('end', () => resolve(hash.digest('hex')))
    stream.on('error', reject)
  })

  const { size } = await fsp.stat(filePath)
  return { valid: true, size, sha256 }
}

export function createPdfUploadMiddleware(uploadDir, subdir = '') {
  const baseDir = resolveUploadDir(uploadDir)
  const resolvedDir = subdir ? path.join(baseDir, subdir) : baseDir
  fs.mkdirSync(resolvedDir, { recursive: true })
  const storage = multer.diskStorage({
    destination(request, file, callback) {
      fs.mkdir(resolvedDir, { recursive: true }, (error) => {
        callback(error, resolvedDir)
      })
    },
    filename(request, file, callback) {
      callback(null, `${crypto.randomUUID()}.pdf`)
    },
  })

  const upload = multer({
    storage,
    limits: {
      fileSize: MAX_UPLOAD_HARD_LIMIT_BYTES,
      files: 1,
    },
  }).single('file')

  return (request, response, next) => {
    upload(request, response, (error) => {
      if (!error) return next()
      if (error instanceof multer.MulterError) {
        if (error.code === 'LIMIT_FILE_SIZE') {
          return next(
            new HttpError(
              413,
              'PAYLOAD_TOO_LARGE',
              'The uploaded file exceeds the server upload limit.',
            ),
          )
        }
        return next(new HttpError(400, 'UPLOAD_ERROR', error.message))
      }
      return next(error)
    })
  }
}

export async function saveStagePdfUpload(
  pool,
  uploadDir,
  { projectId, stageNo, actor, file, body, now = new Date() },
) {
  if (!file) {
    throw new HttpError(
      400,
      'FILE_REQUIRED',
      'Attach a PDF file in the "file" field.',
    )
  }

  try {
    if (!Number.isInteger(stageNo) || stageNo < 1 || stageNo > 20) {
      throw new HttpError(
        400,
        'INVALID_STAGE',
        'Form number must be between 1 and 20.',
      )
    }

    const input = parse(uploadBodySchema, body || {})
    const docType = input.doc_type || `form_${stageNo}`

    const extension = path.extname(file.originalname || '').toLowerCase()
    if (
      extension &&
      extension !== '.pdf' &&
      isGenericFormDocType(docType)
    ) {
      throw new HttpError(
        400,
        'INVALID_FILE_TYPE',
        'Form uploads accept PDF files only.',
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

    const resolvedDir = resolveUploadDir(uploadDir)
    const relativeFilePath = path
      .relative(resolvedDir, file.path)
      .replace(/\\/g, '/')

    return await transaction(pool, async (client) => {
      const locked = await client.query(
        'SELECT id FROM projects WHERE id = $1 FOR UPDATE',
        [projectId],
      )
      if (!locked.rows[0]) {
        throw new HttpError(404, 'NOT_FOUND', 'The project was not found.')
      }

      const { membership, capabilities } = await loadProjectAccess(
        client,
        actor,
        projectId,
      )
      if (!capabilities.edit_stage) {
        throw new HttpError(
          403,
          'FORBIDDEN',
          'You are not allowed to upload documents to this project.',
        )
      }

      const states = await loadStageStates(client, projectId, now)
      const stageState = states.find((item) => item.stage_no === stageNo)
      if (!stageState) {
        throw new HttpError(404, 'NOT_FOUND', 'The form was not found.')
      }
      if (!stageState.is_active) {
        throw new HttpError(
          409,
          'STAGE_NOT_AVAILABLE',
          'This form is not announced yet.',
        )
      }
      if (stageState.locked) {
        if (stageState.locked_reason === 'PEER_REVIEW_INCOMPLETE') {
          throw new HttpError(
            409,
            'PEER_REVIEW_INCOMPLETE',
            'Every group member must complete the peer review before proceeding to the next form.',
          )
        }
        if (stageState.locked_reason === 'STATEMENT_LETTER_NOT_APPROVED') {
          throw statementLetterLockedError(stageState)
        }
        throw new HttpError(
          409,
          'STAGE_LOCKED',
          'Complete and get the previous form approved first.',
        )
      }
      if (stageState.status === STAGE_STATUS.APPROVED) {
        throw new HttpError(
          409,
          'INVALID_TRANSITION',
          'Documents cannot be uploaded or replaced after the form is approved.',
        )
      }
      if (stageState.past_hard_deadline) {
        throw new HttpError(
          409,
          'HARD_DEADLINE_PASSED',
          'The hard deadline for this form has passed. Uploads are closed.',
        )
      }

      const requiredDocs = resolveRequiredDocuments(
        stageNo,
        stageState.required_documents,
      )
      const typedRequiredDocs = requiredDocs.filter(
        (type) => !isGenericFormDocType(type),
      )
      const isStudentMember = actor.role === 'student' && Boolean(membership)
      const isIndividualReport = docType === 'individual_report'

      // A member may contribute only their own individual report. All group
      // forms and group-level checklist documents belong to the leader.
      if (isStudentMember && !membership.is_leader && !isIndividualReport) {
        throw new HttpError(
          403,
          'FORBIDDEN',
          'Only the group leader can upload group form documents. Members may upload only their own Individual Report.',
        )
      }

      if (
        isStudentMember &&
        isIndividualReport &&
        !requiredDocs.includes('individual_report')
      ) {
        throw new HttpError(
          400,
          'INVALID_DOCUMENT_TYPE',
          `Individual Reports are not configured for Form ${stageNo}.`,
        )
      }
      const allowsGenericPdf =
        requiredDocs.length === 0 ||
        requiredDocs.some((type) => isGenericFormDocType(type))
      const typedOnlyStage = typedRequiredDocs.length > 0 && !allowsGenericPdf

      if (typedOnlyStage && !typedRequiredDocs.includes(docType)) {
        throw new HttpError(
          400,
          'INVALID_DOCUMENT_TYPE',
          `Choose one of the configured document types for Form ${stageNo}.`,
        )
      }

      const settingsRow = await client.query(
        'SELECT value FROM system_settings WHERE id = 1',
      )
      const settings = settingsRow.rows[0]?.value || {}
      const maxPdfsPerForm = Number(settings.max_pdfs_per_form ?? 3)
      const totalProjectBytes =
        Number(settings.total_project_mb ?? 300) * 1024 * 1024
      const docRule = settings.document_limits?.[docType]
      const maxFileMb = Number(
        docRule?.max_mb ?? settings.total_project_mb ?? 50,
      )
      if (docRule && !docRule.extensions.includes('pdf')) {
        throw new HttpError(
          400,
          'INVALID_FILE_TYPE',
          'PDF uploads for this document type are disabled by the administrator.',
        )
      }
      if (inspection.size > maxFileMb * 1024 * 1024) {
        throw new HttpError(
          413,
          'FILE_TOO_LARGE',
          `The file exceeds the ${maxFileMb} MB limit for ${docType}.`,
        )
      }

      await client.query(
        `INSERT INTO stage_submissions (project_id, stage_id, status)
        VALUES ($1, $2, $3) ON CONFLICT (project_id, stage_id) DO NOTHING`,
        [projectId, stageState.stage_id, STAGE_STATUS.NOT_STARTED],
      )
      const submission = (
        await client.query(
          `SELECT id, status FROM stage_submissions
          WHERE project_id = $1 AND stage_id = $2 FOR UPDATE`,
          [projectId, stageState.stage_id],
        )
      ).rows[0]

      const isTypedDoc =
        typedRequiredDocs.includes(docType) || docType === 'individual_report'

      if (input.replace_document_id) {
        const existingDoc = await client.query(
          `SELECT id, size_bytes, doc_type, member_id FROM documents
          WHERE id = $1 AND stage_submission_id = $2 AND status = 'active' FOR UPDATE`,
          [input.replace_document_id, submission.id],
        )
        if (!existingDoc.rows[0]) {
          throw new HttpError(
            404,
            'NOT_FOUND',
            'The active document to replace was not found on this form.',
          )
        }
        const previous = existingDoc.rows[0]
        if (
          (typedOnlyStage || isTypedDoc) &&
          (previous.doc_type !== docType ||
            (docType === 'individual_report' &&
              String(previous.member_id) !== String(membership?.id)))
        ) {
          throw new HttpError(
            403,
            'FORBIDDEN',
            'Replace the same document type. Individual reports can only be replaced by their owner.',
          )
        }
        await client.query(
          `UPDATE documents SET status = 'archived' WHERE id = $1`,
          [existingDoc.rows[0].id],
        )
      } else if (typedRequiredDocs.includes(docType)) {
        const duplicate = await client.query(
          `SELECT id FROM documents WHERE stage_submission_id = $1 AND doc_type = $2
          AND status = 'active' AND (member_id IS NOT DISTINCT FROM $3::bigint)`,
          [
            submission.id,
            docType,
            docType === 'individual_report' ? membership.id : null,
          ],
        )
        if (duplicate.rowCount) {
          throw new HttpError(
            409,
            'DOCUMENT_ALREADY_EXISTS',
            'This document is already uploaded. Replace its current version instead.',
          )
        }
      } else {
        const activeCountRes = typedRequiredDocs.length
          ? await client.query(
              `SELECT COUNT(*) FROM documents
              WHERE stage_submission_id = $1 AND status = 'active'
                AND NOT (doc_type = ANY($2::text[]))`,
              [submission.id, typedRequiredDocs],
            )
          : await client.query(
              `SELECT COUNT(*) FROM documents
              WHERE stage_submission_id = $1 AND status = 'active'`,
              [submission.id],
            )
        if (Number(activeCountRes.rows[0].count) >= maxPdfsPerForm) {
          throw new HttpError(
            409,
            'UPLOAD_LIMIT_REACHED',
            `A maximum of ${maxPdfsPerForm} PDF files is allowed per form. Replace an existing file instead.`,
          )
        }
      }

      const totalUsageRes = await client.query(
        `SELECT COALESCE(SUM(d.size_bytes), 0) AS total_bytes
        FROM documents d
        JOIN stage_submissions ss ON ss.id = d.stage_submission_id
        WHERE ss.project_id = $1 AND d.status = 'active'`,
        [projectId],
      )
      const currentTotal = Number(totalUsageRes.rows[0].total_bytes)
      if (currentTotal + inspection.size > totalProjectBytes) {
        throw new HttpError(
          413,
          'PROJECT_SIZE_LIMIT_EXCEEDED',
          'Uploading this file would exceed the total project storage limit.',
        )
      }

      const memberId =
        docType === 'individual_report' ? membership?.id || null : null
      const versionRes = await client.query(
        `SELECT COALESCE(MAX(version), 0) AS max_version
        FROM documents WHERE stage_submission_id = $1 AND doc_type = $2
        AND (member_id IS NOT DISTINCT FROM $3::bigint)`,
        [submission.id, docType, memberId],
      )
      const nextVersion = Number(versionRes.rows[0].max_version) + 1

      const inserted = await client.query(
        `INSERT INTO documents (
          stage_submission_id, member_id, doc_type, file_path, original_name,
          size_bytes, mime_type, sha256, scan_status, version, status, uploaded_by
        ) VALUES ($1, $2, $3, $4, $5, $6, 'application/pdf', $7, 'pending', $8, 'active', $9)
        RETURNING id, stage_submission_id, member_id, doc_type, original_name,
          size_bytes, mime_type, sha256, scan_status, version, status, uploaded_by, created_at`,
        [
          submission.id,
          memberId,
          docType,
          relativeFilePath,
          path.basename(file.originalname || 'document.pdf').slice(0, 255),
          inspection.size,
          inspection.sha256,
          nextVersion,
          actor.id,
        ],
      )

      if (submission.status === STAGE_STATUS.NOT_STARTED) {
        await client.query(
          `UPDATE stage_submissions SET status = $1, updated_at = $2 WHERE id = $3`,
          [STAGE_STATUS.DRAFT, now, submission.id],
        )
        await client.query(
          `INSERT INTO status_history (stage_submission_id, from_status, to_status, changed_by, note, created_at)
          VALUES ($1, $2, $3, $4, $5, $6)`,
          [
            submission.id,
            STAGE_STATUS.NOT_STARTED,
            STAGE_STATUS.DRAFT,
            actor.id,
            'Initial document uploaded',
            now,
          ],
        )
      }

      await audit(
        client,
        actor.id,
        'documents.uploaded',
        `projects/${projectId}`,
        {
          document_id: inserted.rows[0].id,
          stage_no: stageNo,
          doc_type: docType,
          version: nextVersion,
          size_bytes: inspection.size,
          replaced_document_id: input.replace_document_id || null,
        },
      )

      return {
        ...inserted.rows[0],
        size_bytes: Number(inserted.rows[0].size_bytes),
      }
    })
  } catch (error) {
    await safeUnlink(file.path)
    throw error
  }
}

export function documentsDeliveryRouter({ pool, config }) {
  const router = Router()
  router.use(requireAuth(pool, config.jwtSecret))

  router.get('/:id/file', async (request, response) => {
    const id = parse(idSchema, request.params.id)
    const { rows } = await pool.query(
      `SELECT d.id, d.file_path, d.original_name, d.mime_type, d.status,
        ss.project_id
      FROM documents d
      JOIN stage_submissions ss ON ss.id = d.stage_submission_id
      WHERE d.id = $1`,
      [id],
    )
    const doc = rows[0]
    if (!doc) {
      throw new HttpError(404, 'NOT_FOUND', 'The document was not found.')
    }

    const { membership, capabilities } = await loadProjectAccess(
      pool,
      request.user,
      doc.project_id,
    )
    if (!capabilities.download_files) {
      if (request.user.role === 'student' && !membership) {
        throw new HttpError(404, 'NOT_FOUND', 'The document was not found.')
      }
      throw new HttpError(
        403,
        'FORBIDDEN',
        'You are not allowed to download this document.',
      )
    }

    const baseDir = resolveUploadDir(config.uploadDir)
    const resolvedPath = path.resolve(baseDir, doc.file_path)
    if (
      resolvedPath !== baseDir &&
      !resolvedPath.startsWith(baseDir + path.sep)
    ) {
      throw new HttpError(404, 'NOT_FOUND', 'The document file is unavailable.')
    }

    try {
      const stat = await fsp.stat(resolvedPath)
      if (!stat.isFile()) {
        throw new HttpError(
          404,
          'NOT_FOUND',
          'The document file is unavailable.',
        )
      }
    } catch (error) {
      if (error instanceof HttpError) throw error
      throw new HttpError(
        404,
        'NOT_FOUND',
        'The document file was not found on disk.',
      )
    }

    await audit(
      pool,
      request.user.id,
      'documents.downloaded',
      `documents/${id}`,
      {
        project_id: String(doc.project_id),
        original_name: doc.original_name || null,
      },
    )

    const safeName = (doc.original_name || `document-${doc.id}.pdf`).replace(
      /["\r\n\\]/g,
      '_',
    )
    response.set({
      'Content-Type': doc.mime_type || 'application/pdf',
      'Content-Disposition': `inline; filename="${safeName}"`,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    })
    const stream = fs.createReadStream(resolvedPath)
    stream.on('error', () => {
      if (!response.headersSent) {
        response.status(500).json({ message: 'Failed to read document.' })
      } else {
        response.destroy()
      }
    })
    stream.pipe(response)
  })

  return router
}
