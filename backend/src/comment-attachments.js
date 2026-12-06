import crypto from 'node:crypto'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import { Router } from 'express'
import multer from 'multer'
import { HttpError } from './errors.js'
import { requireAuth } from './auth.js'
import { loadProjectAccess } from './permissions.js'
import { audit } from './db.js'
import { resolveUploadDir } from './documents.js'

export const COMMENT_ATTACHMENT_MAX_BYTES = 20 * 1024 * 1024

const MIME_EXTENSIONS = Object.freeze({
  'application/pdf': ['.pdf'],
  'image/jpeg': ['.jpg', '.jpeg'],
  'image/png': ['.png'],
  'image/webp': ['.webp'],
  'text/plain': ['.txt'],
  'application/msword': ['.doc'],
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': [
    '.docx',
  ],
})

function attachmentDirectory(uploadDir) {
  return path.join(resolveUploadDir(uploadDir), 'comment-attachments')
}

function safeUnlink(filePath) {
  if (!filePath) return Promise.resolve()
  return fsp.unlink(filePath).catch(() => {})
}

function isAllowedFile(file) {
  const extensions = MIME_EXTENSIONS[file.mimetype]
  return Boolean(
    extensions && extensions.includes(path.extname(file.originalname || '').toLowerCase()),
  )
}

export function createCommentUploadMiddleware(uploadDir) {
  const directory = attachmentDirectory(uploadDir)
  const storage = multer.diskStorage({
    destination(_request, _file, callback) {
      fs.mkdir(directory, { recursive: true }, (error) => {
        callback(error, directory)
      })
    },
    filename(_request, file, callback) {
      callback(null, `${crypto.randomUUID()}${path.extname(file.originalname).toLowerCase()}`)
    },
  })
  const upload = multer({
    storage,
    limits: { fileSize: COMMENT_ATTACHMENT_MAX_BYTES, files: 1 },
    fileFilter(_request, file, callback) {
      callback(
        isAllowedFile(file)
          ? null
          : new HttpError(
              400,
              'INVALID_ATTACHMENT_TYPE',
              'Attach a PDF, image, document, or text file using its matching file extension.',
            ),
        isAllowedFile(file),
      )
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
              'ATTACHMENT_TOO_LARGE',
              'Comment attachments must be 20 MB or smaller.',
            ),
          )
        }
        return next(new HttpError(400, 'ATTACHMENT_UPLOAD_ERROR', error.message))
      }
      return next(error)
    })
  }
}

async function inspectAttachment(file) {
  const handle = await fsp.open(file.path, 'r')
  try {
    const stat = await handle.stat()
    if (!stat.size) {
      throw new HttpError(400, 'INVALID_ATTACHMENT', 'The attachment is empty.')
    }
    const sample = Buffer.alloc(12)
    const { bytesRead } = await handle.read(sample, 0, sample.length, 0)
    const bytes = sample.subarray(0, bytesRead)
    const mime = file.mimetype
    const validMagic =
      mime === 'application/pdf'
        ? bytes.subarray(0, 5).toString() === '%PDF-'
        : mime === 'image/png'
          ? bytes.equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
          : mime === 'image/jpeg'
            ? bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
            : mime === 'image/webp'
              ? bytes.subarray(0, 4).toString() === 'RIFF' &&
                bytes.subarray(8, 12).toString() === 'WEBP'
              : true
    if (!validMagic) {
      throw new HttpError(
        400,
        'INVALID_ATTACHMENT',
        'The attachment contents do not match the selected file type.',
      )
    }
  } finally {
    await handle.close()
  }

  const sha256 = await new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256')
    const stream = fs.createReadStream(file.path)
    stream.on('data', (chunk) => hash.update(chunk))
    stream.on('end', () => resolve(hash.digest('hex')))
    stream.on('error', reject)
  })
  const stat = await fsp.stat(file.path)
  return { size: stat.size, sha256 }
}

export async function prepareCommentAttachment(file, uploadDir) {
  if (!file) return null
  try {
    const inspection = await inspectAttachment(file)
    return {
      attachment_path: path
        .relative(path.resolve(uploadDir), file.path)
        .replace(/\\/g, '/'),
      attachment_original_name: path.basename(file.originalname).slice(0, 255),
      attachment_mime_type: file.mimetype,
      attachment_size_bytes: inspection.size,
      attachment_sha256: inspection.sha256,
    }
  } catch (error) {
    await safeUnlink(file.path)
    throw error
  }
}

export async function discardCommentAttachment(file) {
  await safeUnlink(file?.path)
}

export function commentAttachmentsDeliveryRouter({ pool, config }) {
  const router = Router()
  router.use(requireAuth(pool, config.jwtSecret))

  router.get('/:id/file', async (request, response) => {
    const { rows } = await pool.query(
      `SELECT id, project_id, attachment_path, attachment_original_name,
        attachment_mime_type
      FROM comments
      WHERE id = $1 AND attachment_path IS NOT NULL`,
      [request.params.id],
    )
    const comment = rows[0]
    if (!comment) {
      throw new HttpError(404, 'NOT_FOUND', 'The comment attachment was not found.')
    }

    const { membership, capabilities } = await loadProjectAccess(
      pool,
      request.user,
      comment.project_id,
    )
    if (!capabilities.download_files) {
      if (request.user.role === 'student' && !membership) {
        throw new HttpError(404, 'NOT_FOUND', 'The comment attachment was not found.')
      }
      throw new HttpError(403, 'FORBIDDEN', 'You are not allowed to download this attachment.')
    }

    const baseDir = path.resolve(config.uploadDir)
    const resolvedPath = path.resolve(baseDir, comment.attachment_path)
    if (resolvedPath !== baseDir && !resolvedPath.startsWith(baseDir + path.sep)) {
      throw new HttpError(404, 'NOT_FOUND', 'The comment attachment is unavailable.')
    }
    try {
      const stat = await fsp.stat(resolvedPath)
      if (!stat.isFile()) throw new Error('not a file')
    } catch {
      throw new HttpError(404, 'NOT_FOUND', 'The comment attachment was not found on disk.')
    }

    await audit(pool, request.user.id, 'comments.attachment_downloaded', `comments/${comment.id}`, {
      project_id: String(comment.project_id),
    })
    const safeName = (comment.attachment_original_name || `comment-${comment.id}`).replace(
      /["\r\n\\]/g,
      '_',
    )
    response.set({
      'Content-Type': comment.attachment_mime_type || 'application/octet-stream',
      'Content-Disposition': `inline; filename="${safeName}"`,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    })
    fs.createReadStream(resolvedPath).pipe(response)
  })
  return router
}
