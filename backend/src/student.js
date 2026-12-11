import { Router } from 'express'
import { z } from 'zod'
import { fileURLToPath } from 'node:url'
import { audit, transaction } from './db.js'
import { HttpError } from './errors.js'
import { loadProjectAccess, requireRole } from './permissions.js'
import { STAGE_ACTION, transitionStage } from './stage-engine.js'
import {
  loadProjectSummary,
  loadProjectWorkflowDetail,
} from './group-details.js'
import { createPdfUploadMiddleware, saveStagePdfUpload } from './documents.js'
import {
  loadStudentPeerReviewState,
  submitStudentPeerReview,
} from './peer-review.js'
import {
  createAttachmentUploadMiddleware,
  discardAttachment,
} from './comment-attachments.js'
import {
  createLeaderReshuffleRequest,
  loadProjectReshuffleState,
} from './reshuffle.js'
import {
  loadStatementLetter,
  saveStatementLetterDraft,
  submitStatementLetter,
  uploadStatementLetterDocument,
} from './statement-letter.js'
import { parse } from './validation.js'
import { validateFormFieldValues } from './form-fields.js'

const stageNoSchema = z.coerce.number().int().min(1).max(20)
const PROJECT_FORM_FIELD_KEYS = [
  'team_name',
  'overview',
  'youtube_url',
  'form4_video_url',
  'github_url',
]
const formTemplates = Object.freeze({
  1: fileURLToPath(
    new URL('../templates/form references/FORM 1.docx', import.meta.url),
  ),
  2: fileURLToPath(
    new URL('../templates/form references/FORM 2.docx', import.meta.url),
  ),
  3: fileURLToPath(
    new URL('../templates/form references/FORM 3.docx', import.meta.url),
  ),
  4: fileURLToPath(
    new URL('../templates/form references/FORM 4.docx', import.meta.url),
  ),
  5: fileURLToPath(
    new URL('../templates/form references/FORM 5.docx', import.meta.url),
  ),
})

const httpUrlSchema = z
  .string()
  .trim()
  .url()
  .max(500)
  .refine(
    (value) => /^https?:\/\//i.test(value),
    'Use an http:// or https:// URL.',
  )

const draftSchema = z.strictObject({
  data: z.record(z.string(), z.unknown()).optional(),
  overview: z.string().trim().max(5000).optional(),
  team_name: z.string().trim().min(1).max(150).optional(),
  youtube_url: httpUrlSchema.nullable().optional(),
  form4_video_url: httpUrlSchema.nullable().optional(),
  github_url: httpUrlSchema.nullable().optional(),
})

const submitSchema = z
  .strictObject({
    note: z.string().trim().max(2000).optional(),
  })
  .optional()

const changeRequestSchema = z.strictObject({
  reason: z.string().trim().min(1).max(2000),
  items: z
    .array(
      z.strictObject({
        target_field: z.string().trim().min(1).max(150),
        new_value: z.string().trim().max(5000).optional(),
      }),
    )
    .max(20)
    .optional(),
})

async function resolveStudentProject(db, userId) {
  const { rows } = await db.query(
    `SELECT pm.id AS member_id, pm.is_leader, p.id AS project_id,
      pe.is_active AS period_is_active
    FROM project_members pm
    JOIN projects p ON p.id = pm.project_id
    JOIN periods pe ON pe.id = p.period_id
    WHERE pm.user_id = $1 AND pm.removed_at IS NULL
    ORDER BY pe.is_active DESC, p.created_at DESC, p.id DESC
    LIMIT 1`,
    [userId],
  )
  if (!rows[0]) {
    throw new HttpError(
      404,
      'PROJECT_NOT_FOUND',
      'You are not assigned to any capstone project.',
    )
  }
  if (!rows[0].period_is_active) {
    throw new HttpError(
      403,
      'ACTIVE_PERIOD_REQUIRED',
      'Your capstone project is outside the active academic period, or no active period has been selected.',
    )
  }
  return {
    projectId: String(rows[0].project_id),
    memberId: String(rows[0].member_id),
    isLeader: Boolean(rows[0].is_leader),
  }
}

export function studentRouter({ pool, config }) {
  const router = Router()
  const uploadPdf = createPdfUploadMiddleware(config.uploadDir)
  const uploadStatementPdf = createPdfUploadMiddleware(
    config.uploadDir,
    'statement-letters',
  )
  const peerReviewAttachmentUpload = createAttachmentUploadMiddleware(
    config.uploadDir,
    'peer-review-attachments',
  )

  router.use(requireRole(pool, config.jwtSecret, 'student'))

  router.get('/project', async (request, response) => {
    const membership = await resolveStudentProject(pool, request.user.id)
    const project = await loadProjectSummary(pool, membership.projectId)
    response.json({
      data: {
        ...project,
        my_membership: {
          member_id: membership.memberId,
          is_leader: membership.isLeader,
        },
      },
    })
  })

  router.get('/project/stages', async (request, response) => {
    const membership = await resolveStudentProject(pool, request.user.id)
    const detail = await loadProjectWorkflowDetail(pool, membership.projectId)
    response.json({
      data: {
        project_id: membership.projectId,
        my_membership: {
          member_id: membership.memberId,
          is_leader: membership.isLeader,
        },
        // Group forms are owned by the leader. Members receive the complete
        // form/checklist view, but the server advertises the same read-only
        // boundary enforced by the write routes below.
        stages: detail.stages.map((stage) => ({
          ...stage,
          can_edit: membership.isLeader && stage.can_edit,
          can_upload: membership.isLeader && stage.can_upload,
          can_submit: membership.isLeader && stage.can_submit,
        })),
        change_requests: detail.change_requests,
        leader_reshuffle: detail.leader_reshuffle,
        statement_letter: {
          ...detail.statement_letter,
          can_edit:
            membership.isLeader &&
            detail.statement_letter.status !== 'approved',
          can_upload:
            membership.isLeader &&
            detail.statement_letter.status !== 'approved',
          can_submit:
            membership.isLeader &&
            ['draft', 'revision_needed'].includes(
              detail.statement_letter.status,
            ) &&
            Boolean(detail.statement_letter.active_document),
        },
        upload_limits: detail.upload_limits,
      },
    })
  })

  router.get('/stages/:stageNo/template', (request, response, next) => {
    const stageNo = parse(stageNoSchema, request.params.stageNo)
    const templatePath = formTemplates[stageNo]
    if (!templatePath) {
      throw new HttpError(
        404,
        'TEMPLATE_NOT_FOUND',
        `No reference template is available for Form ${stageNo}.`,
      )
    }
    response.download(templatePath, `FORM ${stageNo}.docx`, (error) => {
      if (error) next(error)
    })
  })

  router.put('/stages/:stageNo', async (request, response) => {
    const stageNo = parse(stageNoSchema, request.params.stageNo)
    const input = parse(draftSchema, request.body || {})
    const membership = await resolveStudentProject(pool, request.user.id)

    if (!membership.isLeader) {
      throw new HttpError(
        403,
        'FORBIDDEN',
        'Only the group leader can edit a group form.',
      )
    }

    const values = { ...(input.data || {}) }
    for (const key of PROJECT_FORM_FIELD_KEYS) {
      if (input[key] !== undefined) values[key] = input[key]
    }
    const detailBeforeSave = await loadProjectWorkflowDetail(
      pool,
      membership.projectId,
    )
    const configuredStage = detailBeforeSave.stages.find(
      (item) => item.stage_no === stageNo,
    )
    if (!configuredStage) {
      throw new HttpError(404, 'FORM_NOT_FOUND', `Form ${stageNo} was not found.`)
    }
    const configuredFields = configuredStage.form_fields || []
    const allowedKeys = new Set(configuredFields.map((field) => field.key))
    const unknownKeys = Object.keys(values).filter(
      (key) => !allowedKeys.has(key),
    )
    if (unknownKeys.length) {
      throw new HttpError(
        400,
        'UNKNOWN_FORM_FIELD',
        `Unknown form field(s): ${unknownKeys.join(', ')}.`,
      )
    }
    const fieldIssues = validateFormFieldValues(configuredFields, values)
    if (fieldIssues.length) {
      throw new HttpError(
        400,
        'FORM_VALIDATION_ERROR',
        'Correct the invalid form fields before saving.',
        fieldIssues,
      )
    }

    await transitionStage(pool, {
      projectId: membership.projectId,
      stageNo,
      action: STAGE_ACTION.SAVE_DRAFT,
      actor: request.user,
    })

    if (Object.keys(values).length) {
      await transaction(pool, async (client) => {
        await client.query(
          `UPDATE stage_submissions ss
          SET data = COALESCE(ss.data, '{}'::jsonb) || $1::jsonb, updated_at = NOW()
          FROM form_stages fs
          WHERE ss.project_id = $2 AND fs.id = ss.stage_id AND fs.stage_no = $3`,
          [JSON.stringify(values), membership.projectId, stageNo],
        )

        const projectFields = PROJECT_FORM_FIELD_KEYS.filter((key) =>
          Object.hasOwn(values, key),
        )

        if (projectFields.length > 0) {
          const assignments = projectFields
            .map((key, index) => `${key} = $${index + 1}`)
            .join(', ')
          const projectValues = projectFields.map((key) =>
            typeof values[key] === 'string'
              ? values[key]
              : JSON.stringify(values[key]),
          )
          await client.query(
            `UPDATE projects SET ${assignments} WHERE id = $${projectFields.length + 1}`,
            [...projectValues, membership.projectId],
          )
        }
      })
    }

    const detail = await loadProjectWorkflowDetail(pool, membership.projectId)
    const stage = detail.stages.find((item) => item.stage_no === stageNo)
    response.json({ data: stage })
  })

  router.post('/stages/:stageNo/submit', async (request, response) => {
    const stageNo = parse(stageNoSchema, request.params.stageNo)
    const input = parse(submitSchema, request.body)
    const membership = await resolveStudentProject(pool, request.user.id)

    if (!membership.isLeader) {
      throw new HttpError(
        403,
        'FORBIDDEN',
        'Only the group leader can submit a form.',
      )
    }
    const detail = await loadProjectWorkflowDetail(pool, membership.projectId)
    const stage = detail.stages.find((item) => item.stage_no === stageNo)
    if (stage?.can_submit && stage.checklist.complete) {
      const values = { ...(stage.data || {}) }
      for (const field of stage.form_fields || []) {
        if (
          !Object.hasOwn(values, field.key) &&
          PROJECT_FORM_FIELD_KEYS.includes(field.key) &&
          detail.project[field.key] != null
        ) {
          values[field.key] = detail.project[field.key]
        }
      }
      const fieldIssues = validateFormFieldValues(
        stage.form_fields || [],
        values,
        { checkRequired: true },
      )
      if (fieldIssues.length) {
        const missingGithub =
          stage.form_fields?.some(
            (field) =>
              field.key === 'github_url' &&
              field.type === 'url' &&
              field.required,
          ) &&
          fieldIssues.some((issue) => issue.field === 'github_url')
        if (stageNo === 5 && missingGithub) {
          throw new HttpError(
            409,
            'GITHUB_URL_REQUIRED',
            'Provide a valid GitHub / source code URL before submitting Form 5.',
            [
              {
                field: 'github_url',
                message:
                  'GitHub / source code repository URL is required on Form 5.',
              },
            ],
          )
        }
        throw new HttpError(
          409,
          'FORM_FIELDS_INCOMPLETE',
          'Complete all required form fields before submitting.',
          fieldIssues,
        )
      }
    }
    if (stage?.can_submit && !stage.checklist.complete) {
      throw new HttpError(
        409,
        'DOCUMENTS_INCOMPLETE',
        'Upload all required documents before submitting this form.',
        stage.checklist.items
          .filter((item) => !item.complete)
          .map((item) => ({
            field: item.doc_type,
            message: item.member_name
              ? `Missing individual report for ${item.member_name}.`
              : 'Required PDF is missing.',
          })),
      )
    }
    const updated = await transitionStage(pool, {
      projectId: membership.projectId,
      stageNo,
      action: STAGE_ACTION.SUBMIT,
      actor: request.user,
      note: input?.note,
    })

    response.json({
      data: updated,
      message: updated.penalty.applied
        ? `Form ${stageNo} submitted past the deadline. A ${updated.penalty.percent}% late penalty has been applied.`
        : `Form ${stageNo} submitted to your advisor.`,
    })
  })

  router.post(
    '/stages/:stageNo/documents',
    async (request, response, next) => {
      request.studentStageNo = parse(stageNoSchema, request.params.stageNo)
      request.studentMembership = await resolveStudentProject(
        pool,
        request.user.id,
      )
      next()
    },
    uploadPdf,
    async (request, response) => {
      const document = await saveStagePdfUpload(pool, config.uploadDir, {
        projectId: request.studentMembership.projectId,
        stageNo: request.studentStageNo,
        actor: request.user,
        file: request.file,
        body: request.body,
      })
      response.status(201).json({ data: document })
    },
  )

  router.get('/project/change-requests', async (request, response) => {
    const membership = await resolveStudentProject(pool, request.user.id)
    const detail = await loadProjectWorkflowDetail(pool, membership.projectId)
    response.json({ data: detail.change_requests })
  })

  router.post('/project/change-requests', async (request, response) => {
    const input = parse(changeRequestSchema, request.body)
    const membership = await resolveStudentProject(pool, request.user.id)

    const created = await transaction(pool, async (client) => {
      const { project, capabilities } = await loadProjectAccess(
        client,
        request.user,
        membership.projectId,
      )
      if (!capabilities.request_change) {
        throw new HttpError(
          403,
          'FORBIDDEN',
          'Only the group leader can submit a revision request.',
        )
      }
      if (!project.is_published && project.status !== 'approved') {
        throw new HttpError(
          409,
          'PROJECT_NOT_PUBLISHED',
          'Revision requests apply to approved or published projects.',
        )
      }

      const pending = await client.query(
        `SELECT 1 FROM change_requests WHERE project_id = $1 AND status = 'pending' LIMIT 1`,
        [membership.projectId],
      )
      if (pending.rowCount) {
        throw new HttpError(
          409,
          'CHANGE_REQUEST_PENDING',
          'There is already a pending revision request for this project.',
        )
      }

      const { rows } = await client.query(
        `INSERT INTO change_requests (project_id, requested_by, reason, status)
        VALUES ($1, $2, $3, 'pending')
        RETURNING id, project_id, requested_by, reason, status, created_at`,
        [membership.projectId, request.user.id, input.reason],
      )
      const changeRequest = rows[0]

      if (input.items?.length) {
        for (const item of input.items) {
          await client.query(
            `INSERT INTO change_request_items (change_request_id, target_field, new_value)
            VALUES ($1, $2, $3)`,
            [changeRequest.id, item.target_field, item.new_value ?? null],
          )
        }
      }

      await audit(
        client,
        request.user.id,
        'change_requests.created',
        `projects/${membership.projectId}`,
        { change_request_id: changeRequest.id, reason: input.reason },
      )
      return changeRequest
    })

    response.status(201).json({ data: created })
  })

  router.get('/peer-review', async (request, response) => {
    const stageNo = parse(stageNoSchema, request.query.stage_no)
    const membership = await resolveStudentProject(pool, request.user.id)
    const state = await loadStudentPeerReviewState(pool, {
      projectId: membership.projectId,
      studentId: request.user.id,
      stageNo,
    })
    response.json({ data: state })
  })

  router.post(
    '/peer-review',
    peerReviewAttachmentUpload,
    async (request, response) => {
      try {
        const membership = await resolveStudentProject(pool, request.user.id)
        const saved = await submitStudentPeerReview(pool, {
          projectId: membership.projectId,
          studentId: request.user.id,
          body: request.body,
          file: request.file,
          uploadDir: config.uploadDir,
        })
        response.status(201).json({ data: saved })
      } catch (error) {
        await discardAttachment(request.file)
        throw error
      }
    },
  )

  router.get('/project/reshuffle', async (request, response) => {
    const membership = await resolveStudentProject(pool, request.user.id)
    const state = await loadProjectReshuffleState(pool, membership.projectId)
    response.json({ data: state })
  })

  router.post('/project/reshuffle', async (request, response) => {
    const membership = await resolveStudentProject(pool, request.user.id)
    const created = await createLeaderReshuffleRequest(pool, {
      projectId: membership.projectId,
      actor: request.user,
      body: request.body,
    })
    response.status(201).json({ data: created })
  })

  router.get('/statement-letter', async (request, response) => {
    const membership = await resolveStudentProject(pool, request.user.id)
    const { capabilities } = await loadProjectAccess(
      pool,
      request.user,
      membership.projectId,
    )
    const data = await loadStatementLetter(pool, membership.projectId, {
      capabilities,
    })
    response.json({ data })
  })

  router.put('/statement-letter', async (request, response) => {
    const membership = await resolveStudentProject(pool, request.user.id)
    const data = await saveStatementLetterDraft(pool, {
      projectId: membership.projectId,
      actor: request.user,
      body: request.body,
    })
    response.json({ data })
  })

  router.post(
    '/statement-letter/document',
    uploadStatementPdf,
    async (request, response) => {
      try {
        const membership = await resolveStudentProject(pool, request.user.id)
        const data = await uploadStatementLetterDocument(
          pool,
          config.uploadDir,
          {
            projectId: membership.projectId,
            actor: request.user,
            file: request.file,
          },
        )
        response.status(201).json({ data })
      } catch (error) {
        await discardAttachment(request.file)
        throw error
      }
    },
  )

  router.post('/statement-letter/submit', async (request, response) => {
    const membership = await resolveStudentProject(pool, request.user.id)
    const data = await submitStatementLetter(pool, {
      projectId: membership.projectId,
      actor: request.user,
      body: request.body,
    })
    response.json({ data })
  })

  return router
}
