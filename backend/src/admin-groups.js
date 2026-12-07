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

const studentIdsSchema = z
  .array(idSchema)
  .max(100)
  .refine((ids) => new Set(ids).size === ids.length, {
    message: 'Choose each student only once.',
  })

const createGroupSchema = z
  .strictObject({
    title: z.string().trim().min(1).max(255),
    team_name: z.string().trim().min(1).max(150),
    period_id: idSchema,
    advisor_id: idSchema.nullable().optional(),
    student_ids: studentIdsSchema.default([]),
    leader_id: idSchema.nullable().optional(),
  })
  .refine(
    ({ student_ids, leader_id }) =>
      student_ids.length === 0
        ? leader_id == null
        : student_ids.includes(leader_id),
    {
      path: ['leader_id'],
      message:
        'Choose a leader from the selected students, or leave the group empty.',
    },
  )

const addGroupMembersSchema = z
  .strictObject({
    student_ids: studentIdsSchema.default([]),
    remove_student_ids: studentIdsSchema.default([]),
    leader_id: idSchema.nullable().optional(),
  })
  .superRefine(({ student_ids, remove_student_ids, leader_id }, context) => {
    if (student_ids.some((id) => remove_student_ids.includes(id))) {
      context.addIssue({
        code: 'custom',
        path: ['remove_student_ids'],
        message: 'A student cannot be added and unassigned in the same update.',
      })
    }
    if (
      student_ids.length === 0 &&
      remove_student_ids.length === 0 &&
      leader_id == null
    ) {
      context.addIssue({
        code: 'custom',
        path: ['student_ids'],
        message: 'Add or unassign students, or choose a group leader to update.',
      })
    }
  })

const groupCandidatesQuerySchema = z.strictObject({
  ...paginationShape,
  period_id: idSchema,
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

async function lockActiveStudents(client, studentIds) {
  const { rows } = await client.query(
    `SELECT id, study_program_id FROM users
    WHERE id = ANY($1::bigint[]) AND role = 'student' AND is_active
    ORDER BY id FOR UPDATE`,
    [studentIds],
  )
  if (rows.length !== studentIds.length) {
    throw new HttpError(
      400,
      'INVALID_STUDENTS',
      'Choose active student accounts that exist.',
    )
  }
  if (rows.some((student) => student.study_program_id == null)) {
    throw new HttpError(
      400,
      'STUDENT_PROGRAM_REQUIRED',
      'Every selected student must have a study program.',
    )
  }
  return rows
}

async function ensureStudentsAvailable(client, periodId, studentIds) {
  const { rows } = await client.query(
    `SELECT pm.user_id, p.id AS project_id, p.team_name
    FROM project_members pm
    JOIN projects p ON p.id = pm.project_id
    WHERE pm.removed_at IS NULL
      AND p.period_id = $1 AND pm.user_id = ANY($2::bigint[])
    ORDER BY pm.user_id FOR UPDATE OF pm`,
    [periodId, studentIds],
  )
  if (rows.length) {
    throw new HttpError(
      409,
      'STUDENT_ALREADY_ASSIGNED',
      'One or more selected students are already assigned to a group in this academic period.',
      rows.map((row) => ({
        student_id: String(row.user_id),
        project_id: String(row.project_id),
        team_name: row.team_name,
      })),
    )
  }
}

export function adminGroupsRouter(pool) {
  const router = Router()

  router.get('/groups/candidates', async (request, response) => {
    const input = parse(groupCandidatesQuerySchema, request.query)
    const keyword = input.keyword
      ? `%${input.keyword.replace(/[\\%_]/g, '\\$&')}%`
      : null
    const values = [input.period_id, keyword]
    const where = `WHERE u.role = 'student' AND u.is_active
      AND u.study_program_id IS NOT NULL
      AND ($2::text IS NULL OR u.name ILIKE $2 OR u.student_staff_id ILIKE $2)
      AND NOT EXISTS (
        SELECT 1 FROM project_members pm
        JOIN projects p ON p.id = pm.project_id
        WHERE pm.user_id = u.id AND pm.removed_at IS NULL
          AND p.period_id = $1
      )`
    const total = await pool.query(
      `SELECT COUNT(*) FROM users u ${where}`,
      values,
    )
    const { rows } = await pool.query(
      `SELECT u.id::text, u.student_staff_id, u.name,
        sp.name AS study_program
      FROM users u
      LEFT JOIN study_programs sp ON sp.id = u.study_program_id
      ${where}
      ORDER BY u.name, u.id LIMIT $3 OFFSET $4`,
      [...values, input.limit, (input.page - 1) * input.limit],
    )
    pageResponse(response, rows, total.rows[0].count, input)
  })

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

  router.post('/groups', async (request, response) => {
    const input = parse(createGroupSchema, request.body)
    const data = await transaction(pool, async (client) => {
      const period = await client.query(
        'SELECT id FROM periods WHERE id = $1 FOR SHARE',
        [input.period_id],
      )
      if (!period.rows[0]) {
        throw new HttpError(
          400,
          'INVALID_PERIOD',
          'Choose an existing academic period.',
        )
      }

      const students = input.student_ids.length
        ? await lockActiveStudents(client, input.student_ids)
        : []
      if (students.length) {
        await ensureStudentsAvailable(client, input.period_id, input.student_ids)
      }

      if (input.advisor_id) {
        const advisor = await client.query(
          "SELECT id FROM users WHERE id = $1 AND role = 'staff' AND is_active FOR SHARE",
          [input.advisor_id],
        )
        if (!advisor.rows[0]) {
          throw new HttpError(
            400,
            'INVALID_ADVISOR',
            'Choose an active staff member as the advisor.',
          )
        }
      }

      const project = (
        await client.query(
          `INSERT INTO projects (
            title, team_name, advisor_id, period_id, status, is_published
          ) VALUES ($1, $2, $3, $4, 'draft', FALSE)
          RETURNING id, title, team_name, advisor_id, period_id, status`,
          [
            input.title,
            input.team_name,
            input.advisor_id || null,
            input.period_id,
          ],
        )
      ).rows[0]

      const members = []
      for (const student of students) {
        const member = (
          await client.query(
            `INSERT INTO project_members (
              project_id, user_id, study_program_id, is_leader
            ) VALUES ($1, $2, $3, $4)
            RETURNING user_id, is_leader`,
            [
              project.id,
              student.id,
              student.study_program_id,
              input.leader_id != null &&
                String(student.id) === input.leader_id,
            ],
          )
        ).rows[0]
        members.push({
          user_id: String(member.user_id),
          is_leader: member.is_leader,
        })
      }

      await audit(
        client,
        request.user.id,
        'groups.created',
        `projects/${project.id}`,
        {
          team_name: input.team_name,
          period_id: input.period_id,
          student_ids: input.student_ids,
          leader_id: input.leader_id || null,
        },
      )

      return {
        ...project,
        id: String(project.id),
        period_id: String(project.period_id),
        advisor_id: project.advisor_id ? String(project.advisor_id) : null,
        members,
      }
    })
    response.status(201).json({ data })
  })

  router.post('/groups/:projectId/members', async (request, response) => {
    const projectId = parse(idSchema, request.params.projectId)
    const input = parse(addGroupMembersSchema, request.body)
    const data = await transaction(pool, async (client) => {
      const project = await client.query(
        'SELECT id, period_id FROM projects WHERE id = $1 FOR UPDATE',
        [projectId],
      )
      if (!project.rows[0]) {
        throw new HttpError(404, 'NOT_FOUND', 'The group was not found.')
      }

      const students = input.student_ids.length
        ? await lockActiveStudents(client, input.student_ids)
        : []
      if (students.length) {
        await ensureStudentsAvailable(
          client,
          project.rows[0].period_id,
          input.student_ids,
        )
      }

      const currentMembers = await client.query(
        `SELECT user_id, is_leader FROM project_members
        WHERE project_id = $1 AND removed_at IS NULL FOR UPDATE`,
        [projectId],
      )
      const currentLeader = currentMembers.rows.find(
        (member) => member.is_leader,
      )
      const removeStudentIds = new Set(input.remove_student_ids)
      const remainingMembers = currentMembers.rows.filter(
        (member) => !removeStudentIds.has(String(member.user_id)),
      )
      if (
        currentMembers.rows.length - remainingMembers.length !==
        input.remove_student_ids.length
      ) {
        throw new HttpError(
          400,
          'INVALID_GROUP_MEMBERS',
          'Only current group members can be unassigned.',
        )
      }
      const leaderWasRemoved =
        currentLeader &&
        removeStudentIds.has(String(currentLeader.user_id))
      const resultingMemberCount = remainingMembers.length + students.length
      if (
        input.leader_id &&
        !input.student_ids.includes(input.leader_id) &&
        !remainingMembers.some(
          (member) => String(member.user_id) === input.leader_id,
        )
      ) {
        throw new HttpError(
          400,
          'INVALID_GROUP_LEADER',
          'Choose a current group member or a student being added as the leader.',
        )
      }
      if (leaderWasRemoved && resultingMemberCount > 0 && !input.leader_id) {
        throw new HttpError(
          400,
          'GROUP_LEADER_REQUIRED',
          'Choose a replacement leader before unassigning the current leader.',
        )
      }
      const leaderId = input.leader_id
        ? input.leader_id
        : currentLeader && !leaderWasRemoved
          ? String(currentLeader.user_id)
          : currentLeader
            ? null
            : input.student_ids[0] || null

      if (input.remove_student_ids.length) {
        await client.query(
          `UPDATE project_members
          SET removed_at = NOW(), is_leader = FALSE
          WHERE project_id = $1 AND user_id = ANY($2::bigint[])
            AND removed_at IS NULL`,
          [projectId, input.remove_student_ids],
        )
      }

      const members = []
      for (const student of students) {
        const member = (
          await client.query(
            `INSERT INTO project_members (
              project_id, user_id, study_program_id, is_leader
            ) VALUES ($1, $2, $3, FALSE)
            RETURNING user_id, is_leader`,
            [projectId, student.id, student.study_program_id],
          )
        ).rows[0]
        members.push({
          user_id: String(member.user_id),
          is_leader: String(member.user_id) === leaderId,
        })
      }

      if (leaderId) {
        await client.query(
          `UPDATE project_members SET is_leader = (user_id = $2)
          WHERE project_id = $1 AND removed_at IS NULL`,
          [projectId, leaderId],
        )
      }

      await audit(
        client,
        request.user.id,
        'groups.members_updated',
        `projects/${projectId}`,
        {
          student_ids: input.student_ids,
          removed_student_ids: input.remove_student_ids,
          leader_id: leaderId,
        },
      )
      return {
        project_id: projectId,
        members,
        removed_user_ids: input.remove_student_ids,
        leader_id: leaderId,
      }
    })
    response.status(201).json({ data })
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
