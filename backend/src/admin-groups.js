import { Router } from 'express'
import { z } from 'zod'
import { audit, transaction } from './db.js'
import { HttpError } from './errors.js'
import { listProjectGroups, loadProjectWorkflowDetail } from './group-details.js'
import { loadGroupPeerReviewSummary } from './peer-review.js'
import {
  DEFAULT_HARD_DEADLINE_DAYS,
  effectiveDeadlines,
  loadStageStates,
} from './stage-engine.js'
import {
  idSchema,
  pageResponse,
  paginationShape,
  parse,
} from './validation.js'

const adminGroupsQuerySchema = z.strictObject({
  ...paginationShape,
  advisor_id: idSchema.optional(),
  period_id: idSchema.optional(),
  status: z.string().trim().min(1).max(50).optional(),
  keyword: z.string().trim().max(255).optional(),
})

const extensionSchema = z
  .strictObject({
    new_deadline: z
      .string()
      .datetime({ offset: true })
      .transform((value) => new Date(value)),
    new_hard_deadline: z
      .string()
      .datetime({ offset: true })
      .transform((value) => new Date(value))
      .nullable()
      .optional(),
    reason: z.string().trim().min(1).max(2000),
  })
  .refine(
    (data) => !data.new_hard_deadline || data.new_hard_deadline >= data.new_deadline,
    'The hard deadline must be on or after the soft deadline.',
  )

const stageNoSchema = z.coerce.number().int().min(1).max(20)

const changeRequestsQuerySchema = z.strictObject({
  ...paginationShape,
  status: z.enum(['pending', 'approved', 'rejected']).optional(),
})

export function adminGroupsRouter(pool) {
  const router = Router()

  router.get('/groups', async (request, response) => {
    const input = parse(adminGroupsQuerySchema, request.query)
    const { rows, total } = await listProjectGroups(pool, {
      advisorId: input.advisor_id,
      periodId: input.period_id,
      status: input.status,
      keyword: input.keyword,
      page: input.page,
      limit: input.limit,
    })
    pageResponse(response, rows, total, input)
  })

  router.get('/groups/:projectId', async (request, response) => {
    const projectId = parse(idSchema, request.params.projectId)
    const [detail, peerReview] = await Promise.all([
      loadProjectWorkflowDetail(pool, projectId, {
        includeHiddenComments: true,
      }),
      loadGroupPeerReviewSummary(pool, {
        projectId,
        includeRawResponses: true,
      }),
    ])
    response.json({
      data: {
        ...detail,
        peer_review: peerReview,
      },
    })
  })

  router.post(
    '/groups/:projectId/stages/:stageNo/extension',
    async (request, response) => {
      const projectId = parse(idSchema, request.params.projectId)
      const stageNo = parse(stageNoSchema, request.params.stageNo)
      const input = parse(extensionSchema, request.body)

      const result = await transaction(pool, async (client) => {
        const projectRes = await client.query(
          'SELECT id FROM projects WHERE id = $1 FOR UPDATE',
          [projectId],
        )
        if (!projectRes.rows[0]) {
          throw new HttpError(404, 'NOT_FOUND', 'The project was not found.')
        }

        const stageRes = await client.query(
          `SELECT fs.id, fs.stage_no,
            CASE WHEN pfd.id IS NOT NULL THEN pfd.deadline ELSE fs.default_deadline END AS default_deadline,
            CASE WHEN pfd.id IS NOT NULL THEN pfd.hard_deadline ELSE fs.hard_deadline END AS default_hard_deadline
          FROM form_stages fs
          JOIN projects p ON p.id = $1
          LEFT JOIN period_form_deadlines pfd
            ON pfd.period_id = p.period_id AND pfd.stage_id = fs.id
          WHERE fs.stage_no = $2
            AND (
              (EXISTS (
                SELECT 1 FROM period_form_deadlines x WHERE x.period_id = p.period_id
              ) AND pfd.id IS NOT NULL)
              OR (
                NOT EXISTS (
                  SELECT 1 FROM period_form_deadlines x WHERE x.period_id = p.period_id
                )
                AND fs.stage_no <= 5
              )
            )`,
          [projectId, stageNo],
        )
        const stage = stageRes.rows[0]
        if (!stage) {
          throw new HttpError(404, 'NOT_FOUND', 'The form was not found.')
        }

        const existingExtensions = (
          await client.query(
            `SELECT new_deadline, new_hard_deadline FROM deadline_extensions
            WHERE project_id = $1 AND stage_id = $2
            ORDER BY created_at, id`,
            [projectId, stage.id],
          )
        ).rows

        const {
          deadline: currentDeadline,
          hard_deadline: currentHardDeadline,
        } = effectiveDeadlines({
          defaultDeadline: stage.default_deadline,
          defaultHardDeadline: stage.default_hard_deadline,
          extensions: existingExtensions,
        })
        if (currentDeadline && input.new_deadline < currentDeadline) {
          throw new HttpError(
            400,
            'INVALID_DEADLINE',
            'The extended soft deadline cannot be earlier than the currently applicable deadline.',
          )
        }

        const resolvedHardDeadline =
          input.new_hard_deadline ||
          new Date(
            input.new_deadline.getTime() +
              DEFAULT_HARD_DEADLINE_DAYS * 24 * 60 * 60 * 1000,
          )

        const softAdvanced =
          !currentDeadline || input.new_deadline > currentDeadline
        const hardAdvanced =
          !currentHardDeadline || resolvedHardDeadline > currentHardDeadline
        if (!softAdvanced && !hardAdvanced) {
          throw new HttpError(
            400,
            'INVALID_DEADLINE',
            'The extended soft deadline or hard deadline must be later than the currently applicable deadline.',
          )
        }

        const inserted = (
          await client.query(
            `INSERT INTO deadline_extensions (
              project_id, stage_id, new_deadline, new_hard_deadline, reason, granted_by
            )
            VALUES ($1, $2, $3, $4, $5, $6)
            RETURNING id, project_id, stage_id, new_deadline, new_hard_deadline, reason, granted_by, created_at`,
            [
              projectId,
              stage.id,
              input.new_deadline.toISOString(),
              resolvedHardDeadline.toISOString(),
              input.reason,
              request.user.id,
            ],
          )
        ).rows[0]

        await audit(
          client,
          request.user.id,
          'deadlines.extended',
          `projects/${projectId}`,
          {
            stage_no: stageNo,
            previous_deadline: currentDeadline
              ? currentDeadline.toISOString()
              : null,
            new_deadline: input.new_deadline.toISOString(),
            previous_hard_deadline: currentHardDeadline
              ? currentHardDeadline.toISOString()
              : null,
            new_hard_deadline: resolvedHardDeadline.toISOString(),
            reason: input.reason,
          },
        )

        const states = await loadStageStates(client, projectId)
        return {
          extension: inserted,
          stage: states.find((item) => item.stage_no === stageNo),
        }
      })

      response.status(201).json({ data: result })
    },
  )

  router.get('/groups/:projectId/peer-review', async (request, response) => {
    const projectId = parse(idSchema, request.params.projectId)
    await loadProjectWorkflowDetail(pool, projectId)
    const data = await loadGroupPeerReviewSummary(pool, {
      projectId,
      includeRawResponses: true,
    })
    response.json({ data })
  })

  router.get('/change-requests', async (request, response) => {
    const input = parse(changeRequestsQuerySchema, request.query)
    const values = [input.status || null]
    const where = 'WHERE ($1::text IS NULL OR cr.status = $1)'
    const total = await pool.query(
      `SELECT COUNT(*) FROM change_requests cr ${where}`,
      values,
    )
    const { rows } = await pool.query(
      `SELECT cr.id, cr.project_id, p.title AS project_title, p.team_name,
        cr.requested_by, req.name AS requested_by_name, cr.reason, cr.status,
        cr.reviewed_by, rev.name AS reviewed_by_name, cr.review_note,
        cr.reviewed_at, cr.created_at
      FROM change_requests cr
      JOIN projects p ON p.id = cr.project_id
      JOIN users req ON req.id = cr.requested_by
      LEFT JOIN users rev ON rev.id = cr.reviewed_by
      ${where}
      ORDER BY cr.created_at DESC, cr.id DESC
      LIMIT $2 OFFSET $3`,
      [...values, input.limit, (input.page - 1) * input.limit],
    )
    pageResponse(response, rows, total.rows[0].count, input)
  })

  return router
}
