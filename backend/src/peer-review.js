import { Router } from 'express'
import { z } from 'zod'
import { audit, transaction } from './db.js'
import { HttpError } from './errors.js'
import { requireAuth } from './auth.js'
import { loadProjectAccess } from './permissions.js'
import {
  discardAttachment,
  prepareAttachment,
  sendProtectedAttachment,
} from './comment-attachments.js'
import { idSchema, parse, requireRow } from './validation.js'

const criterionBaseSchema = z
  .strictObject({
    key: z
      .string()
      .trim()
      .min(1)
      .max(50)
      .regex(/^[a-z0-9_]+$/),
    label: z.string().trim().min(1).max(200),
    description: z.string().trim().max(500).optional(),
    type: z.enum(['rating', 'essay', 'yes_no']).optional().default('rating'),
    required: z.boolean().optional().default(true),
    min_score: z.number().int().min(0).max(10).optional(),
    max_score: z.number().int().min(1).max(10).optional(),
    max_length: z.number().int().min(10).max(5000).optional(),
    yes_label: z.string().trim().min(1).max(300).optional(),
    no_label: z.string().trim().min(1).max(500).optional(),
  })
  .superRefine((c, ctx) => {
    if (c.type === 'rating') {
      const min = c.min_score ?? 1
      const max = c.max_score ?? 5
      if (max <= min) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'max_score must exceed min_score.',
        })
      }
    }
  })
  .transform((c) => {
    if (c.type === 'essay') {
      return {
        key: c.key,
        label: c.label,
        ...(c.description ? { description: c.description } : {}),
        type: 'essay',
        required: c.required ?? true,
        max_length: c.max_length ?? 2000,
      }
    }
    if (c.type === 'yes_no') {
      return {
        key: c.key,
        label: c.label,
        ...(c.description ? { description: c.description } : {}),
        type: 'yes_no',
        required: c.required ?? true,
        yes_label: c.yes_label ?? 'Yes',
        no_label: c.no_label ?? 'No',
      }
    }
    return {
      key: c.key,
      label: c.label,
      ...(c.description ? { description: c.description } : {}),
      type: 'rating',
      required: c.required ?? true,
      min_score: c.min_score ?? 1,
      max_score: c.max_score ?? 5,
    }
  })

const createQuestionnaireSchema = z.strictObject({
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().max(2000).optional().default(''),
  criteria: z
    .array(criterionBaseSchema)
    .min(1)
    .max(20)
    .refine(
      (list) => new Set(list.map((c) => c.key)).size === list.length,
      'Criterion keys must be unique.',
    ),
  is_active: z.boolean().optional().default(true),
})

const updateQuestionnaireSchema = z
  .strictObject({
    title: z.string().trim().min(1).max(200).optional(),
    description: z.string().trim().max(2000).optional(),
    criteria: z
      .array(criterionBaseSchema)
      .min(1)
      .max(20)
      .refine(
        (list) => new Set(list.map((c) => c.key)).size === list.length,
        'Criterion keys must be unique.',
      )
      .optional(),
    is_active: z.boolean().optional(),
  })
  .refine(
    (data) => Object.keys(data).length > 0,
    'Provide at least one field to update.',
  )

const jsonRecord = (valueSchema) =>
  z.preprocess((value) => {
    if (typeof value === 'string') {
      try {
        return JSON.parse(value)
      } catch {
        return value
      }
    }
    return value
  }, z.record(z.string().min(1), valueSchema))

const submitPeerReviewSchema = z.strictObject({
  questionnaire_id: idSchema.optional(),
  stage_no: z.coerce.number().int().min(1).max(20),
  reviewed_user_id: idSchema,
  scores: jsonRecord(z.number().int()).optional().default({}),
  answers: jsonRecord(z.string()).optional().default({}),
  comments: z.string().trim().max(2000).optional().default(''),
})

function formatPeerReviewResponseRow(row) {
  const {
    attachment_path: attachmentPath,
    attachment_original_name: attachmentName,
    attachment_mime_type: attachmentMime,
    attachment_size_bytes: attachmentSize,
    ...safeRow
  } = row
  return {
    ...safeRow,
    scores: safeRow.scores || {},
    answers: safeRow.answers || {},
    attachment: attachmentPath
      ? {
          original_name: attachmentName,
          mime_type: attachmentMime,
          size_bytes: attachmentSize == null ? null : Number(attachmentSize),
        }
      : null,
  }
}

function normalizeCriteriaList(criteria) {
  return (criteria || []).map((item) => ({
    ...item,
    type: item.type || 'rating',
  }))
}

export async function getActiveQuestionnaire(db) {
  const { rows } = await db.query(
    `SELECT id, title, description, criteria, is_active, created_at, updated_at
    FROM peer_review_questionnaires
    WHERE is_active = TRUE
    ORDER BY updated_at DESC, id DESC
    LIMIT 1`,
  )
  if (!rows[0]) return null
  return {
    ...rows[0],
    criteria: normalizeCriteriaList(rows[0].criteria),
  }
}

export async function loadPeerReviewGateStates(
  db,
  projectId,
  activeQuestionnaire,
  stageNumbers = null,
) {
  const questionnaire =
    activeQuestionnaire === undefined
      ? await getActiveQuestionnaire(db)
      : activeQuestionnaire
  const membersRes = await db.query(
    'SELECT user_id FROM project_members WHERE project_id = $1 AND removed_at IS NULL',
    [projectId],
  )
  const memberIds = membersRes.rows.map((row) => String(row.user_id))
  const responsesByStage = new Map()

  if (questionnaire) {
    const responsesRes = await db.query(
      `SELECT stage_no, reviewer_id, reviewed_user_id
      FROM peer_review_responses
      WHERE questionnaire_id = $1 AND project_id = $2 AND updated_at >= $3`,
      [questionnaire.id, projectId, questionnaire.updated_at],
    )
    for (const response of responsesRes.rows) {
      const stageNo = Number(response.stage_no)
      if (!responsesByStage.has(stageNo)) {
        responsesByStage.set(stageNo, new Map())
      }
      const responsesByReviewer = responsesByStage.get(stageNo)
      const reviewerId = String(response.reviewer_id)
      if (!responsesByReviewer.has(reviewerId)) {
        responsesByReviewer.set(reviewerId, new Set())
      }
      responsesByReviewer.get(reviewerId).add(String(response.reviewed_user_id))
    }
  }

  const stageNoSet = new Set([1, 2, 3, 4, 5])
  for (const stageNo of responsesByStage.keys()) stageNoSet.add(stageNo)
  if (Array.isArray(stageNumbers)) {
    for (const stageNo of stageNumbers) {
      const n = Number(stageNo)
      if (Number.isInteger(n) && n >= 1) stageNoSet.add(n)
    }
  }
  const orderedStageNos = [...stageNoSet].sort((a, b) => a - b)

  const stages = Object.fromEntries(
    orderedStageNos.map((stageNo) => {
      const responsesByReviewer = responsesByStage.get(stageNo) || new Map()
      const completedReviewers = memberIds.filter((reviewerId) => {
        const reviewedIds = responsesByReviewer.get(reviewerId) || new Set()
        return memberIds.every(
          (memberId) => memberId === reviewerId || reviewedIds.has(memberId),
        )
      }).length
      const required = memberIds.length > 1
      return [
        stageNo,
        {
          stage_no: stageNo,
          required,
          complete:
            !required ||
            (Boolean(questionnaire) &&
              completedReviewers === memberIds.length),
          completed_reviewers: completedReviewers,
          total_reviewers: memberIds.length,
        },
      ]
    }),
  )

  return {
    questionnaire,
    stages,
  }
}

export async function loadStudentPeerReviewState(
  db,
  { projectId, studentId, stageNo },
) {
  const questionnaire = await getActiveQuestionnaire(db)
  const peerReviewStates = await loadPeerReviewGateStates(
    db,
    projectId,
    questionnaire,
    [stageNo],
  )
  const membersRes = await db.query(
    `SELECT u.id, u.student_staff_id, u.name, pm.is_leader
    FROM project_members pm
    JOIN users u ON u.id = pm.user_id
    WHERE pm.project_id = $1 AND pm.removed_at IS NULL AND u.id <> $2
    ORDER BY pm.is_leader DESC, u.name`,
    [projectId, studentId],
  )
  const stageRes = await db.query(
    `SELECT ss.status, ss.submitted_at
    FROM form_stages fs
    LEFT JOIN stage_submissions ss
      ON ss.stage_id = fs.id AND ss.project_id = $1
    WHERE fs.stage_no = $2`,
    [projectId, stageNo],
  )
  const submission = stageRes.rows[0]

  if (!questionnaire) {
    const requiredReviews = membersRes.rows.length
    const gateState = peerReviewStates.stages[stageNo]
    return {
      questionnaire: null,
      teammates: membersRes.rows,
      my_responses: [],
      stage: {
        stage_no: stageNo,
        status: submission?.status || 'not_started',
        submitted_at: submission?.submitted_at || null,
        available: Boolean(submission?.submitted_at),
      },
      completion: {
        ...gateState,
        my_complete: requiredReviews === 0,
        group_complete: gateState.complete,
        completed_reviews: 0,
        required_reviews: requiredReviews,
      },
    }
  }

  const responsesRes = await db.query(
    `SELECT id, stage_no, reviewed_user_id, scores, answers, comments,
      attachment_path, attachment_original_name, attachment_mime_type,
      attachment_size_bytes, created_at, updated_at
    FROM peer_review_responses
    WHERE questionnaire_id = $1 AND project_id = $2 AND reviewer_id = $3
      AND stage_no = $4 AND updated_at >= $5
    ORDER BY id`,
    [
      questionnaire.id,
      projectId,
      studentId,
      stageNo,
      questionnaire.updated_at,
    ],
  )
  const gateState = peerReviewStates.stages[stageNo]
  const reviewedIds = new Set(
    responsesRes.rows.map((row) => String(row.reviewed_user_id)),
  )
  const myComplete = membersRes.rows.every((member) =>
    reviewedIds.has(String(member.id)),
  )

  return {
    questionnaire,
    teammates: membersRes.rows,
    stage: {
      stage_no: stageNo,
      status: submission?.status || 'not_started',
      submitted_at: submission?.submitted_at || null,
      available: Boolean(submission?.submitted_at),
    },
    my_responses: responsesRes.rows.map(formatPeerReviewResponseRow),
    completion: {
      ...gateState,
      my_complete: myComplete,
      group_complete: gateState.complete,
      completed_reviews: reviewedIds.size,
      required_reviews: membersRes.rows.length,
    },
  }
}

export async function submitStudentPeerReview(
  pool,
  { projectId, studentId, body, file = null, uploadDir = null },
) {
  let attachment = null
  try {
    const input = parse(submitPeerReviewSchema, body)
    if (String(input.reviewed_user_id) === String(studentId)) {
      throw new HttpError(
        400,
        'INVALID_REVIEW_TARGET',
        'You cannot submit a peer review for yourself.',
      )
    }

    attachment = await prepareAttachment(file, uploadDir)

    return await transaction(pool, async (client) => {
      const stageSubmission = await client.query(
        `SELECT ss.submitted_at
        FROM stage_submissions ss
        JOIN form_stages fs ON fs.id = ss.stage_id
        WHERE ss.project_id = $1 AND fs.stage_no = $2`,
        [projectId, input.stage_no],
      )
      if (!stageSubmission.rows[0]?.submitted_at) {
        throw new HttpError(
          409,
          'FORM_NOT_SUBMITTED',
          `Form ${input.stage_no} must be submitted before its peer review.`,
        )
      }

      const questionnaire = input.questionnaire_id
        ? (
            await client.query(
              'SELECT * FROM peer_review_questionnaires WHERE id = $1 AND is_active = TRUE',
              [input.questionnaire_id],
            )
          ).rows[0]
        : await getActiveQuestionnaire(client)

      if (!questionnaire) {
        throw new HttpError(
          404,
          'QUESTIONNAIRE_NOT_FOUND',
          'No active peer-review questionnaire was found.',
        )
      }

      const memberRes = await client.query(
        'SELECT 1 FROM project_members WHERE project_id = $1 AND user_id = $2 AND removed_at IS NULL',
        [projectId, input.reviewed_user_id],
      )
      if (!memberRes.rowCount) {
        throw new HttpError(
          400,
          'INVALID_REVIEW_TARGET',
          'The reviewed user is not a member of your group.',
        )
      }

      const existingResponse = await client.query(
        `SELECT id FROM peer_review_responses
        WHERE questionnaire_id = $1 AND project_id = $2 AND stage_no = $3
          AND reviewer_id = $4 AND reviewed_user_id = $5 AND updated_at >= $6
        LIMIT 1`,
        [
          questionnaire.id,
          projectId,
          input.stage_no,
          studentId,
          input.reviewed_user_id,
          questionnaire.updated_at,
        ],
      )
      if (existingResponse.rowCount) {
        throw new HttpError(
          409,
          'PEER_REVIEW_ALREADY_SUBMITTED',
          'This peer review has already been submitted and cannot be changed.',
        )
      }

      const criteria = normalizeCriteriaList(questionnaire.criteria)
      const cleanScores = {}
      const cleanAnswers = {}
      for (const criterion of criteria) {
        if (criterion.type === 'essay') {
          const rawText = input.answers?.[criterion.key]
          const text = typeof rawText === 'string' ? rawText.trim() : ''
          const required = criterion.required !== false
          const maxLength = Number(criterion.max_length ?? 2000)
          if (required && !text) {
            throw new HttpError(
              400,
              'VALIDATION_ERROR',
              `Response for essay question "${criterion.label}" is required.`,
            )
          }
          if (text.length > maxLength) {
            throw new HttpError(
              400,
              'VALIDATION_ERROR',
              `Response for "${criterion.label}" must be at most ${maxLength} characters.`,
            )
          }
          if (text) cleanAnswers[criterion.key] = text
          continue
        }

        if (criterion.type === 'yes_no') {
          const answer = input.answers?.[criterion.key]
          const explanationKey = `${criterion.key}_reason`
          if (
            criterion.required !== false &&
            answer !== 'yes' &&
            answer !== 'no'
          ) {
            throw new HttpError(
              400,
              'VALIDATION_ERROR',
              `Answer for "${criterion.label}" must be Yes or No.`,
            )
          }
          if (answer !== undefined && answer !== 'yes' && answer !== 'no') {
            throw new HttpError(
              400,
              'VALIDATION_ERROR',
              `Answer for "${criterion.label}" must be Yes or No.`,
            )
          }
          if (answer !== undefined) cleanAnswers[criterion.key] = answer
          if (answer === 'no') {
            const explanation = input.answers?.[explanationKey]?.trim() || ''
            if (explanation.length < 100) {
              throw new HttpError(
                400,
                'VALIDATION_ERROR',
                `Explanation for "${criterion.label}" must be at least 100 characters when answering No.`,
              )
            }
            if (explanation.length > 2000) {
              throw new HttpError(
                400,
                'VALIDATION_ERROR',
                `Explanation for "${criterion.label}" must be at most 2000 characters.`,
              )
            }
            cleanAnswers[explanationKey] = explanation
          }
          continue
        }

        const minScore = Number(criterion.min_score ?? 1)
        const maxScore = Number(criterion.max_score ?? 5)
        const score = input.scores?.[criterion.key]
        if (score === undefined && criterion.required === false) continue
        if (
          typeof score !== 'number' ||
          !Number.isInteger(score) ||
          score < minScore ||
          score > maxScore
        ) {
          throw new HttpError(
            400,
            'VALIDATION_ERROR',
            `Score for "${criterion.label}" must be an integer between ${minScore} and ${maxScore}.`,
          )
        }
        cleanScores[criterion.key] = score
      }

      const { rows } = await client.query(
        `INSERT INTO peer_review_responses (
          questionnaire_id, project_id, stage_no, reviewer_id, reviewed_user_id,
          scores, answers, comments,
          attachment_path, attachment_original_name, attachment_mime_type,
          attachment_size_bytes, attachment_sha256
        ) VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8, $9, $10, $11, $12, $13)
        ON CONFLICT (questionnaire_id, project_id, stage_no, reviewer_id, reviewed_user_id)
        DO UPDATE SET
          scores = EXCLUDED.scores,
          answers = EXCLUDED.answers,
          comments = EXCLUDED.comments,
          attachment_path = EXCLUDED.attachment_path,
          attachment_original_name = EXCLUDED.attachment_original_name,
          attachment_mime_type = EXCLUDED.attachment_mime_type,
          attachment_size_bytes = EXCLUDED.attachment_size_bytes,
          attachment_sha256 = EXCLUDED.attachment_sha256,
          updated_at = NOW()
        WHERE peer_review_responses.updated_at < $14
        RETURNING id, questionnaire_id, project_id, stage_no, reviewer_id,
          reviewed_user_id, scores, answers, comments,
          attachment_path, attachment_original_name, attachment_mime_type,
          attachment_size_bytes, created_at, updated_at`,
        [
          questionnaire.id,
          projectId,
          input.stage_no,
          studentId,
          input.reviewed_user_id,
          JSON.stringify(cleanScores),
          JSON.stringify(cleanAnswers),
          input.comments,
          attachment?.attachment_path || null,
          attachment?.attachment_original_name || null,
          attachment?.attachment_mime_type || null,
          attachment?.attachment_size_bytes || null,
          attachment?.attachment_sha256 || null,
          questionnaire.updated_at,
        ],
      )
      if (!rows[0]) {
        throw new HttpError(
          409,
          'PEER_REVIEW_ALREADY_SUBMITTED',
          'This peer review has already been submitted and cannot be changed.',
        )
      }

      await audit(
        client,
        studentId,
        'peer_review.submitted',
        `projects/${projectId}`,
        {
          questionnaire_id: questionnaire.id,
          stage_no: input.stage_no,
          reviewed_user_id: input.reviewed_user_id,
          has_attachment: Boolean(attachment),
        },
      )

      return formatPeerReviewResponseRow(rows[0])
    })
  } catch (error) {
    await discardAttachment(file)
    throw error
  }
}

export async function loadGroupPeerReviewSummary(
  db,
  { projectId, includeRawResponses = false },
) {
  const questionnaire = await getActiveQuestionnaire(db)
  const membersRes = await db.query(
    `SELECT u.id, u.student_staff_id, u.name, pm.is_leader
    FROM project_members pm
    JOIN users u ON u.id = pm.user_id
    WHERE pm.project_id = $1 AND pm.removed_at IS NULL
    ORDER BY pm.is_leader DESC, u.name`,
    [projectId],
  )

  if (!questionnaire) {
    return {
      questionnaire: null,
      summary: [],
      ...(includeRawResponses ? { responses: [] } : {}),
    }
  }

  const responsesRes = await db.query(
    `SELECT pr.id, pr.stage_no, pr.reviewer_id, r1.name AS reviewer_name,
      pr.reviewed_user_id, r2.name AS reviewed_user_name,
      pr.scores, pr.answers, pr.comments,
      pr.attachment_path, pr.attachment_original_name, pr.attachment_mime_type,
      pr.attachment_size_bytes, pr.created_at, pr.updated_at
    FROM peer_review_responses pr
    JOIN users r1 ON r1.id = pr.reviewer_id
    JOIN users r2 ON r2.id = pr.reviewed_user_id
    WHERE pr.questionnaire_id = $1 AND pr.project_id = $2
    ORDER BY pr.stage_no, pr.updated_at DESC, pr.id DESC`,
    [questionnaire.id, projectId],
  )

  const criteria = normalizeCriteriaList(questionnaire.criteria)
  const ratingCriteria = criteria.filter((c) => c.type === 'rating')
  const yesNoCriteria = criteria.filter((c) => c.type === 'yes_no')
  const summary = membersRes.rows.map((member) => {
    const received = responsesRes.rows.filter(
      (row) => String(row.reviewed_user_id) === String(member.id),
    )
    const criteriaAverages = {}
    let totalScoreSum = 0
    let totalScoreCount = 0

    for (const criterion of ratingCriteria) {
      const vals = received
        .map((row) => row.scores?.[criterion.key])
        .filter((val) => val !== undefined && val !== null)
        .map(Number)
        .filter((val) => Number.isFinite(val))
      const avg = vals.length
        ? Number((vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(2))
        : null
      criteriaAverages[criterion.key] = avg
      if (avg !== null) {
        totalScoreSum += avg
        totalScoreCount += 1
      }
    }

    const yesNoCounts = {}
    for (const criterion of yesNoCriteria) {
      yesNoCounts[criterion.key] = {
        yes: received.filter(
          (row) => row.answers?.[criterion.key] === 'yes',
        ).length,
        no: received.filter(
          (row) => row.answers?.[criterion.key] === 'no',
        ).length,
      }
    }

    return {
      user_id: String(member.id),
      student_staff_id: member.student_staff_id,
      name: member.name,
      is_leader: member.is_leader,
      response_count: received.length,
      overall_average: totalScoreCount
        ? Number((totalScoreSum / totalScoreCount).toFixed(2))
        : null,
      criteria_averages: criteriaAverages,
      yes_no_counts: yesNoCounts,
    }
  })

  return {
    questionnaire,
    summary,
    ...(includeRawResponses
      ? {
          responses: responsesRes.rows.map(formatPeerReviewResponseRow),
        }
      : {}),
  }
}

export function peerReviewAttachmentsDeliveryRouter({ pool, config }) {
  const router = Router()
  router.use(requireAuth(pool, config.jwtSecret))

  router.get('/:id/file', async (request, response) => {
    const id = parse(idSchema, request.params.id)
    const { rows } = await pool.query(
      `SELECT id, project_id, reviewer_id, attachment_path,
        attachment_original_name, attachment_mime_type
      FROM peer_review_responses
      WHERE id = $1 AND attachment_path IS NOT NULL`,
      [id],
    )
    const item = rows[0]
    if (!item) {
      throw new HttpError(
        404,
        'NOT_FOUND',
        'The peer review attachment was not found.',
      )
    }

    const { membership, capabilities } = await loadProjectAccess(
      pool,
      request.user,
      item.project_id,
    )
    const isReviewer = String(item.reviewer_id) === String(request.user.id)
    if (!capabilities.review && !isReviewer) {
      if (request.user.role === 'student' && !membership) {
        throw new HttpError(
          404,
          'NOT_FOUND',
          'The peer review attachment was not found.',
        )
      }
      throw new HttpError(
        403,
        'FORBIDDEN',
        'You are not allowed to download this peer review attachment.',
      )
    }

    await audit(
      pool,
      request.user.id,
      'peer_review.attachment_downloaded',
      `peer_review_responses/${item.id}`,
      { project_id: String(item.project_id) },
    )

    await sendProtectedAttachment({
      response,
      uploadDir: config.uploadDir,
      relativePath: item.attachment_path,
      originalName: item.attachment_original_name,
      mimeType: item.attachment_mime_type,
      fallbackName: `peer-review-${item.id}`,
    })
  })

  return router
}

export function adminPeerReviewRouter(pool) {
  const router = Router()

  router.get('/peer-reviews/questionnaires', async (request, response) => {
    const { rows } = await pool.query(
      `SELECT id, title, description, criteria, is_active, created_by, created_at, updated_at
      FROM peer_review_questionnaires
      ORDER BY is_active DESC, updated_at DESC, id DESC`,
    )
    response.json({
      data: rows.map((row) => ({
        ...row,
        criteria: normalizeCriteriaList(row.criteria),
      })),
    })
  })

  router.post('/peer-reviews/questionnaires', async (request, response) => {
    const input = parse(createQuestionnaireSchema, request.body)
    const created = await transaction(pool, async (client) => {
      if (input.is_active) {
        await client.query(
          'UPDATE peer_review_questionnaires SET is_active = FALSE WHERE is_active = TRUE',
        )
      }
      const { rows } = await client.query(
        `INSERT INTO peer_review_questionnaires (title, description, criteria, is_active, created_by)
        VALUES ($1, $2, $3::jsonb, $4, $5)
        RETURNING id, title, description, criteria, is_active, created_by, created_at, updated_at`,
        [
          input.title,
          input.description,
          JSON.stringify(input.criteria),
          input.is_active,
          request.user.id,
        ],
      )
      await audit(
        client,
        request.user.id,
        'peer_review_questionnaires.created',
        `peer_review_questionnaires/${rows[0].id}`,
        { title: rows[0].title, is_active: rows[0].is_active },
      )
      return {
        ...rows[0],
        criteria: normalizeCriteriaList(rows[0].criteria),
      }
    })
    response.status(201).json({ data: created })
  })

  router.patch('/peer-reviews/questionnaires/:id', async (request, response) => {
    const id = parse(idSchema, request.params.id)
    const input = parse(updateQuestionnaireSchema, request.body)
    const updated = await transaction(pool, async (client) => {
      const before = requireRow(
        await client.query(
          'SELECT id, title, description, criteria, is_active FROM peer_review_questionnaires WHERE id = $1 FOR UPDATE',
          [id],
        ),
      )
      if (input.is_active) {
        await client.query(
          'UPDATE peer_review_questionnaires SET is_active = FALSE WHERE id <> $1 AND is_active = TRUE',
          [id],
        )
      }
      const fields = Object.keys(input)
      const assignments = fields.map((field, index) =>
        field === 'criteria'
          ? `criteria = $${index + 1}::jsonb`
          : `${field} = $${index + 1}`,
      )
      assignments.push('updated_at = NOW()')
      const { rows } = await client.query(
        `UPDATE peer_review_questionnaires SET ${assignments.join(', ')}
        WHERE id = $${fields.length + 1}
        RETURNING id, title, description, criteria, is_active, created_by, created_at, updated_at`,
        [
          ...fields.map((field) =>
            field === 'criteria' ? JSON.stringify(input[field]) : input[field],
          ),
          id,
        ],
      )
      await audit(
        client,
        request.user.id,
        'peer_review_questionnaires.updated',
        `peer_review_questionnaires/${id}`,
        { before, after: rows[0] },
      )
      return {
        ...rows[0],
        criteria: normalizeCriteriaList(rows[0].criteria),
      }
    })
    response.json({ data: updated })
  })

  return router
}
