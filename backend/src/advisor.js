import { Router } from 'express'
import { z } from 'zod'
import { audit, transaction } from './db.js'
import { HttpError } from './errors.js'
import {
  loadProjectAccess,
  requireProjectAccess,
  requireRole,
} from './permissions.js'
import { STAGE_ACTION, transitionStage } from './stage-engine.js'
import { listProjectGroups, loadProjectWorkflowDetail } from './group-details.js'
import { loadGroupPeerReviewSummary } from './peer-review.js'
import { idSchema, pageResponse, paginationShape, parse } from './validation.js'
import {
  createCommentUploadMiddleware,
  discardCommentAttachment,
  prepareCommentAttachment,
} from './comment-attachments.js'
import {
  decideLeaderReshuffleRequest,
  loadProjectReshuffleState,
} from './reshuffle.js'
import {
  loadStatementLetter,
  reviewStatementLetter,
} from './statement-letter.js'

const groupsQuerySchema = z.strictObject({
  ...paginationShape,
  scope: z.enum(['mine', 'all']).default('mine'),
  status: z.string().trim().min(1).max(50).optional(),
  period_id: idSchema.optional(),
  keyword: z.string().trim().max(255).optional(),
})

const approveSchema = z
  .strictObject({
    note: z.string().trim().max(2000).optional(),
  })
  .optional()

const requestRevisionSchema = z.strictObject({
  note: z.string().trim().min(1).max(2000),
})

const commentSchema = z.strictObject({
  body: z.string().trim().min(1).max(2000),
})

function commentResponse(row, authorName) {
  const {
    attachment_path: attachmentPath,
    attachment_original_name: attachmentName,
    attachment_mime_type: attachmentMime,
    attachment_size_bytes: attachmentSize,
    ...safeRow
  } = row
  const attachment = row.attachment_path
    ? {
        original_name: attachmentName,
        mime_type: attachmentMime,
        size_bytes: attachmentSize == null
          ? null
          : Number(attachmentSize),
      }
    : null
  return {
    ...safeRow,
    author_name: authorName,
    attachment,
  }
}

const decisionSchema = z
  .strictObject({
    note: z.string().trim().max(2000).optional(),
  })
  .optional()

async function resolveSubmissionTarget(db, stageSubmissionId) {
  const { rows } = await db.query(
    `SELECT ss.id, ss.project_id, fs.stage_no
    FROM stage_submissions ss
    JOIN form_stages fs ON fs.id = ss.stage_id
    WHERE ss.id = $1`,
    [stageSubmissionId],
  )
  if (!rows[0]) {
    throw new HttpError(404, 'NOT_FOUND', 'The form submission was not found.')
  }
  return {
    submissionId: String(rows[0].id),
    projectId: String(rows[0].project_id),
    stageNo: rows[0].stage_no,
  }
}

async function applyStageReview({
  request,
  response,
  pool,
  config,
  action,
  schema,
}) {
  let attachment
  let persisted = false
  try {
    const stageSubmissionId = parse(idSchema, request.params.stageSubmissionId)
    const input = parse(schema, request.body)
    const target = await resolveSubmissionTarget(pool, stageSubmissionId)
    attachment = await prepareCommentAttachment(
      request.file,
      config.uploadDir,
    )
    const updated = await transitionStage(pool, {
      projectId: target.projectId,
      stageNo: target.stageNo,
      action,
      actor: request.user,
      note: input?.note,
      attachment,
    })

    persisted = Boolean(attachment)
    response.json({ data: updated })
  } catch (error) {
    if (!persisted) await discardCommentAttachment(request.file)
    throw error
  }
}

export function advisorRouter({ pool, config }) {
  const router = Router()
  const commentUpload = createCommentUploadMiddleware(config.uploadDir)

  router.use(requireRole(pool, config.jwtSecret, 'staff', 'super_admin'))

  router.get('/groups', async (request, response) => {
    const input = parse(groupsQuerySchema, request.query)
    const advisorFilter =
      input.scope === 'mine' && request.user.role !== 'super_admin'
        ? request.user.id
        : null

    const { rows, total } = await listProjectGroups(pool, {
      advisorId: advisorFilter,
      periodId: input.period_id,
      activePeriodOnly: request.user.role !== 'super_admin',
      status: input.status,
      keyword: input.keyword,
      page: input.page,
      limit: input.limit,
    })

    pageResponse(
      response,
      rows.map((row) => ({
        ...row,
        is_assigned_advisor:
          row.advisor != null &&
          String(row.advisor.id) === String(request.user.id),
      })),
      total,
      input,
    )
  })

  router.get(
    '/groups/:projectId',
    requireProjectAccess(pool, config.jwtSecret, 'view'),
    async (request, response) => {
      const detail = await loadProjectWorkflowDetail(pool, request.project.id)
      response.json({
        data: {
          ...detail,
          capabilities: request.capabilities,
        },
      })
    },
  )

  router.post(
    '/stages/:stageSubmissionId/approve',
    commentUpload,
    async (request, response) => {
      await applyStageReview({
        request,
        response,
        pool,
        config,
        action: STAGE_ACTION.APPROVE,
        schema: approveSchema,
      })
    },
  )

  router.post(
    '/stages/:stageSubmissionId/request-revision',
    commentUpload,
    async (request, response) => {
      await applyStageReview({
        request,
        response,
        pool,
        config,
        action: STAGE_ACTION.REQUEST_REVISION,
        schema: requestRevisionSchema,
      })
    },
  )

  router.post(
    '/stages/:stageSubmissionId/comments',
    commentUpload,
    async (request, response) => {
      let attachment
      try {
        const stageSubmissionId = parse(idSchema, request.params.stageSubmissionId)
        const input = parse(commentSchema, request.body)
        const target = await resolveSubmissionTarget(pool, stageSubmissionId)
        attachment = await prepareCommentAttachment(
          request.file,
          config.uploadDir,
        )
        const created = await transaction(pool, async (client) => {
          const { capabilities } = await loadProjectAccess(
            client,
            request.user,
            target.projectId,
          )
          if (!capabilities.comment) {
            throw new HttpError(
              403,
              'FORBIDDEN',
              'You cannot comment on this project.',
            )
          }

          const { rows } = await client.query(
            `INSERT INTO comments (
              project_id, stage_submission_id, user_id, body,
              attachment_path, attachment_original_name, attachment_mime_type,
              attachment_size_bytes, attachment_sha256
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
            RETURNING id, project_id, stage_submission_id, user_id, body,
              is_hidden, created_at, attachment_path, attachment_original_name,
              attachment_mime_type, attachment_size_bytes`,
            [
              target.projectId,
              target.submissionId,
              request.user.id,
              input.body,
              attachment?.attachment_path || null,
              attachment?.attachment_original_name || null,
              attachment?.attachment_mime_type || null,
              attachment?.attachment_size_bytes || null,
              attachment?.attachment_sha256 || null,
            ],
          )
          await audit(
            client,
            request.user.id,
            'comments.created',
            `projects/${target.projectId}`,
            {
              comment_id: rows[0].id,
              stage_no: target.stageNo,
              has_attachment: Boolean(attachment),
            },
          )
          return rows[0]
        })
        response.status(201).json({
          data: commentResponse(created, request.user.name),
        })
      } catch (error) {
        await discardCommentAttachment(request.file)
        throw error
      }
    },
  )

  router.post(
    '/groups/:projectId/comments',
    requireProjectAccess(pool, config.jwtSecret, 'comment'),
    commentUpload,
    async (request, response) => {
      let attachment
      try {
        const input = parse(commentSchema, request.body)
        attachment = await prepareCommentAttachment(
          request.file,
          config.uploadDir,
        )
        const created = await transaction(pool, async (client) => {
          const { rows } = await client.query(
            `INSERT INTO comments (
              project_id, user_id, body,
              attachment_path, attachment_original_name, attachment_mime_type,
              attachment_size_bytes, attachment_sha256
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
            RETURNING id, project_id, stage_submission_id, user_id, body,
              is_hidden, created_at, attachment_path, attachment_original_name,
              attachment_mime_type, attachment_size_bytes`,
            [
              request.project.id,
              request.user.id,
              input.body,
              attachment?.attachment_path || null,
              attachment?.attachment_original_name || null,
              attachment?.attachment_mime_type || null,
              attachment?.attachment_size_bytes || null,
              attachment?.attachment_sha256 || null,
            ],
          )
          await audit(
            client,
            request.user.id,
            'comments.created',
            `projects/${request.project.id}`,
            { comment_id: rows[0].id, has_attachment: Boolean(attachment) },
          )
          return rows[0]
        })
        response.status(201).json({
          data: commentResponse(created, request.user.name),
        })
      } catch (error) {
        await discardCommentAttachment(request.file)
        throw error
      }
    },
  )

  router.get(
    '/groups/:projectId/change-requests',
    requireProjectAccess(pool, config.jwtSecret, 'view'),
    async (request, response) => {
      const detail = await loadProjectWorkflowDetail(pool, request.project.id)
      response.json({ data: detail.change_requests })
    },
  )

  async function decideChangeRequest(request, response, nextStatus) {
    const id = parse(idSchema, request.params.id)
    const input = parse(decisionSchema, request.body)

    const result = await transaction(pool, async (client) => {
      const reqRes = await client.query(
        `SELECT id, project_id, reason, status
        FROM change_requests WHERE id = $1 FOR UPDATE`,
        [id],
      )
      const changeRequest = reqRes.rows[0]
      if (!changeRequest) {
        throw new HttpError(404, 'NOT_FOUND', 'The revision request was not found.')
      }

      const { capabilities } = await loadProjectAccess(
        client,
        request.user,
        changeRequest.project_id,
      )
      if (!capabilities.review) {
        throw new HttpError(
          403,
          'FORBIDDEN',
          'Only the assigned advisor or Admin can decide on this revision request.',
        )
      }
      if (changeRequest.status !== 'pending') {
        throw new HttpError(
          409,
          'ALREADY_DECIDED',
          `This revision request has already been ${changeRequest.status}.`,
        )
      }

      const updatedReq = (
        await client.query(
          `UPDATE change_requests
          SET status = $1, reviewed_by = $2, review_note = $3, reviewed_at = NOW()
          WHERE id = $4
          RETURNING id, project_id, requested_by, reason, status, reviewed_by, review_note, reviewed_at`,
          [nextStatus, request.user.id, input?.note || null, id],
        )
      ).rows[0]

      if (nextStatus === 'approved') {
        await client.query(
          `UPDATE projects SET is_published = $1, status = $2 WHERE id = $3`,
          [false, 'revision_needed', changeRequest.project_id],
        )

        const stageRes = await client.query(
          `SELECT ss.id, ss.status, fs.stage_no
          FROM stage_submissions ss
          JOIN form_stages fs ON fs.id = ss.stage_id
          WHERE ss.project_id = $1
          ORDER BY fs.stage_no DESC, ss.id DESC
          LIMIT 1 FOR UPDATE OF ss`,
          [changeRequest.project_id],
        )
        if (stageRes.rows[0]) {
          const stage = stageRes.rows[0]
          const decidedAt = new Date()
          await client.query(
            `UPDATE stage_submissions SET status = $1, updated_at = $2 WHERE id = $3`,
            ['revision_needed', decidedAt, stage.id],
          )
          await client.query(
            `INSERT INTO status_history (stage_submission_id, from_status, to_status, changed_by, note, created_at)
            VALUES ($1, $2, $3, $4, $5, $6)`,
            [
              stage.id,
              stage.status,
              'revision_needed',
              request.user.id,
              input?.note || `Revision request approved: ${changeRequest.reason}`,
              decidedAt,
            ],
          )
        }
      }

      await audit(
        client,
        request.user.id,
        `change_requests.${nextStatus}`,
        `projects/${changeRequest.project_id}`,
        {
          change_request_id: id,
          note: input?.note || null,
        },
      )

      return updatedReq
    })

    response.json({ data: result })
  }

  router.post('/change-requests/:id/approve', (request, response) =>
    decideChangeRequest(request, response, 'approved'),
  )

  router.post('/change-requests/:id/reject', (request, response) =>
    decideChangeRequest(request, response, 'rejected'),
  )

  router.get(
    '/groups/:projectId/peer-review',
    requireProjectAccess(pool, config.jwtSecret, 'view'),
    async (request, response) => {
      const data = await loadGroupPeerReviewSummary(pool, {
        projectId: request.project.id,
        includeRawResponses: request.capabilities.review,
      })
      response.json({ data })
    },
  )

  router.get(
    '/groups/:projectId/reshuffle',
    requireProjectAccess(pool, config.jwtSecret, 'view'),
    async (request, response) => {
      const data = await loadProjectReshuffleState(pool, request.project.id)
      response.json({ data })
    },
  )

  router.post('/reshuffle-requests/:id/approve', async (request, response) => {
    const updated = await decideLeaderReshuffleRequest(pool, {
      requestId: request.params.id,
      actor: request.user,
      decision: 'approved',
      body: request.body,
    })
    response.json({ data: updated })
  })

  router.post('/reshuffle-requests/:id/reject', async (request, response) => {
    const updated = await decideLeaderReshuffleRequest(pool, {
      requestId: request.params.id,
      actor: request.user,
      decision: 'rejected',
      body: request.body,
    })
    response.json({ data: updated })
  })

  router.get(
    '/groups/:projectId/statement-letter',
    requireProjectAccess(pool, config.jwtSecret, 'view'),
    async (request, response) => {
      const data = await loadStatementLetter(pool, request.project.id, {
        capabilities: request.capabilities,
      })
      response.json({ data })
    },
  )

  router.post(
    '/groups/:projectId/statement-letter/approve',
    requireProjectAccess(pool, config.jwtSecret, 'review'),
    async (request, response) => {
      const data = await reviewStatementLetter(pool, {
        projectId: request.project.id,
        actor: request.user,
        decision: 'approve',
        body: request.body,
      })
      response.json({ data })
    },
  )

  router.post(
    '/groups/:projectId/statement-letter/request-revision',
    requireProjectAccess(pool, config.jwtSecret, 'review'),
    async (request, response) => {
      const data = await reviewStatementLetter(pool, {
        projectId: request.project.id,
        actor: request.user,
        decision: 'request_revision',
        body: request.body,
      })
      response.json({ data })
    },
  )

  return router
}
