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

export function advisorRouter({ pool, config }) {
  const router = Router()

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
    async (request, response) => {
      const stageSubmissionId = parse(idSchema, request.params.stageSubmissionId)
      const input = parse(approveSchema, request.body)
      const target = await resolveSubmissionTarget(pool, stageSubmissionId)

      const updated = await transitionStage(pool, {
        projectId: target.projectId,
        stageNo: target.stageNo,
        action: STAGE_ACTION.APPROVE,
        actor: request.user,
        note: input?.note,
      })

      response.json({ data: updated })
    },
  )

  router.post(
    '/stages/:stageSubmissionId/request-revision',
    async (request, response) => {
      const stageSubmissionId = parse(idSchema, request.params.stageSubmissionId)
      const input = parse(requestRevisionSchema, request.body)
      const target = await resolveSubmissionTarget(pool, stageSubmissionId)

      const updated = await transitionStage(pool, {
        projectId: target.projectId,
        stageNo: target.stageNo,
        action: STAGE_ACTION.REQUEST_REVISION,
        actor: request.user,
        note: input.note,
      })

      response.json({ data: updated })
    },
  )

  router.post(
    '/stages/:stageSubmissionId/comments',
    async (request, response) => {
      const stageSubmissionId = parse(idSchema, request.params.stageSubmissionId)
      const input = parse(commentSchema, request.body)
      const target = await resolveSubmissionTarget(pool, stageSubmissionId)

      const { capabilities } = await loadProjectAccess(
        pool,
        request.user,
        target.projectId,
      )
      if (!capabilities.comment) {
        throw new HttpError(403, 'FORBIDDEN', 'You cannot comment on this project.')
      }

      const { rows } = await pool.query(
        `INSERT INTO comments (project_id, stage_submission_id, user_id, body)
        VALUES ($1, $2, $3, $4)
        RETURNING id, project_id, stage_submission_id, user_id, body, is_hidden, created_at`,
        [target.projectId, target.submissionId, request.user.id, input.body],
      )
      await audit(
        pool,
        request.user.id,
        'comments.created',
        `projects/${target.projectId}`,
        { comment_id: rows[0].id, stage_no: target.stageNo },
      )
      response.status(201).json({
        data: { ...rows[0], author_name: request.user.name },
      })
    },
  )

  router.post(
    '/groups/:projectId/comments',
    requireProjectAccess(pool, config.jwtSecret, 'comment'),
    async (request, response) => {
      const input = parse(commentSchema, request.body)
      const { rows } = await pool.query(
        `INSERT INTO comments (project_id, user_id, body)
        VALUES ($1, $2, $3)
        RETURNING id, project_id, stage_submission_id, user_id, body, is_hidden, created_at`,
        [request.project.id, request.user.id, input.body],
      )
      await audit(
        pool,
        request.user.id,
        'comments.created',
        `projects/${request.project.id}`,
        { comment_id: rows[0].id },
      )
      response.status(201).json({
        data: { ...rows[0], author_name: request.user.name },
      })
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

  return router
}
