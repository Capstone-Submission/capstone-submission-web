import { Router } from 'express'
import { z } from 'zod'
import { audit, transaction } from './db.js'
import { HttpError } from './errors.js'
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
    type: z.enum(['rating', 'essay']).optional().default('rating'),
    required: z.boolean().optional().default(true),
    min_score: z.number().int().min(0).max(10).optional(),
    max_score: z.number().int().min(1).max(10).optional(),
    max_length: z.number().int().min(10).max(5000).optional(),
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

const submitPeerReviewSchema = z.strictObject({
  questionnaire_id: idSchema.optional(),
  reviewed_user_id: idSchema,
  scores: z.record(z.string().min(1), z.number().int()).optional().default({}),
  answers: z.record(z.string().min(1), z.string()).optional().default({}),
  comments: z.string().trim().max(2000).optional().default(''),
})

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

export async function loadStudentPeerReviewState(db, { projectId, studentId }) {
  const questionnaire = await getActiveQuestionnaire(db)
  const membersRes = await db.query(
    `SELECT u.id, u.student_staff_id, u.name, pm.is_leader
    FROM project_members pm
    JOIN users u ON u.id = pm.user_id
    WHERE pm.project_id = $1 AND u.id <> $2
    ORDER BY pm.is_leader DESC, u.name`,
    [projectId, studentId],
  )

  if (!questionnaire) {
    return {
      questionnaire: null,
      teammates: membersRes.rows,
      my_responses: [],
    }
  }

  const responsesRes = await db.query(
    `SELECT id, reviewed_user_id, scores, answers, comments, created_at, updated_at
    FROM peer_review_responses
    WHERE questionnaire_id = $1 AND project_id = $2 AND reviewer_id = $3
    ORDER BY id`,
    [questionnaire.id, projectId, studentId],
  )

  return {
    questionnaire,
    teammates: membersRes.rows,
    my_responses: responsesRes.rows.map((row) => ({
      ...row,
      scores: row.scores || {},
      answers: row.answers || {},
    })),
  }
}

export async function submitStudentPeerReview(
  pool,
  { projectId, studentId, body },
) {
  const input = parse(submitPeerReviewSchema, body)
  if (String(input.reviewed_user_id) === String(studentId)) {
    throw new HttpError(
      400,
      'INVALID_REVIEW_TARGET',
      'You cannot submit a peer review for yourself.',
    )
  }

  return transaction(pool, async (client) => {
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
      'SELECT 1 FROM project_members WHERE project_id = $1 AND user_id = $2',
      [projectId, input.reviewed_user_id],
    )
    if (!memberRes.rowCount) {
      throw new HttpError(
        400,
        'INVALID_REVIEW_TARGET',
        'The reviewed user is not a member of your group.',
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
        questionnaire_id, project_id, reviewer_id, reviewed_user_id, scores, answers, comments
      ) VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7)
      ON CONFLICT (questionnaire_id, project_id, reviewer_id, reviewed_user_id)
      DO UPDATE SET
        scores = EXCLUDED.scores,
        answers = EXCLUDED.answers,
        comments = EXCLUDED.comments,
        updated_at = NOW()
      RETURNING id, questionnaire_id, project_id, reviewer_id, reviewed_user_id, scores, answers, comments, created_at, updated_at`,
      [
        questionnaire.id,
        projectId,
        studentId,
        input.reviewed_user_id,
        JSON.stringify(cleanScores),
        JSON.stringify(cleanAnswers),
        input.comments,
      ],
    )

    await audit(
      client,
      studentId,
      'peer_review.submitted',
      `projects/${projectId}`,
      {
        questionnaire_id: questionnaire.id,
        reviewed_user_id: input.reviewed_user_id,
      },
    )

    return {
      ...rows[0],
      scores: rows[0].scores || {},
      answers: rows[0].answers || {},
    }
  })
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
    WHERE pm.project_id = $1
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
    `SELECT pr.id, pr.reviewer_id, r1.name AS reviewer_name,
      pr.reviewed_user_id, r2.name AS reviewed_user_name,
      pr.scores, pr.answers, pr.comments, pr.created_at, pr.updated_at
    FROM peer_review_responses pr
    JOIN users r1 ON r1.id = pr.reviewer_id
    JOIN users r2 ON r2.id = pr.reviewed_user_id
    WHERE pr.questionnaire_id = $1 AND pr.project_id = $2
    ORDER BY pr.updated_at DESC, pr.id DESC`,
    [questionnaire.id, projectId],
  )

  const criteria = normalizeCriteriaList(questionnaire.criteria)
  const ratingCriteria = criteria.filter((c) => c.type !== 'essay')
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
    }
  })

  return {
    questionnaire,
    summary,
    ...(includeRawResponses
      ? {
          responses: responsesRes.rows.map((row) => ({
            ...row,
            scores: row.scores || {},
            answers: row.answers || {},
          })),
        }
      : {}),
  }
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
