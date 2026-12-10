import { HttpError } from './errors.js'
import { computeStageStates, loadStageStates } from './stage-engine.js'
import { documentChecklist, uploadLimits } from './document-checklist.js'
import { loadProjectReshuffleState } from './reshuffle.js'
import { loadStatementLetter } from './statement-letter.js'

const projectSummarySql = `
  SELECT p.id, p.title, p.overview, p.team_name, p.status, p.is_published,
    p.thumbnail_url, p.youtube_url, p.form4_video_url, p.github_url, p.created_at,
    jsonb_build_object(
      'id', pe.id::text,
      'academic_year', pe.academic_year
    ) AS period,
    CASE WHEN a.id IS NOT NULL THEN jsonb_build_object(
      'id', a.id::text,
      'name', a.name,
      'student_staff_id', a.student_staff_id,
      'is_active', a.is_active
    ) END AS advisor,
    COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id', c.id::text, 'name', c.name) ORDER BY c.name)
      FROM project_categories pc JOIN categories c ON c.id = pc.category_id
      WHERE pc.project_id = p.id
    ), '[]'::jsonb) AS categories,
    COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'member_id', pm.id::text,
        'user_id', u.id::text,
        'student_staff_id', u.student_staff_id,
        'name', u.name,
        'is_leader', pm.is_leader,
        'study_program', CASE WHEN sp.id IS NOT NULL THEN jsonb_build_object('id', sp.id::text, 'name', sp.name) END
      ) ORDER BY pm.is_leader DESC, u.name)
      FROM project_members pm
      JOIN users u ON u.id = pm.user_id
      LEFT JOIN study_programs sp ON sp.id = pm.study_program_id
      WHERE pm.project_id = p.id AND pm.removed_at IS NULL
    ), '[]'::jsonb) AS members
  FROM projects p
  JOIN periods pe ON pe.id = p.period_id
  LEFT JOIN users a ON a.id = p.advisor_id
  WHERE p.id = $1
`

export async function loadProjectSummary(db, projectId) {
  const { rows } = await db.query(projectSummarySql, [projectId])
  if (!rows[0]) {
    throw new HttpError(404, 'NOT_FOUND', 'The project was not found.')
  }
  return rows[0]
}

export async function loadProjectWorkflowDetail(
  db,
  projectId,
  { now = new Date(), includeHiddenComments = false } = {},
) {
  const project = await loadProjectSummary(db, projectId)
  const states = await loadStageStates(db, projectId, now)
  const settings = await db.query(
    'SELECT value FROM system_settings WHERE id = 1',
  )

  const submissionsResult = await db.query(
    `SELECT ss.id, ss.stage_id, ss.status, ss.data, ss.submitted_at,
      ss.reviewed_by, r.name AS reviewed_by_name, ss.reviewed_at,
      ss.approved_at, ss.deadline_at, ss.is_late, ss.penalty_percent,
      ss.created_at, ss.updated_at
    FROM stage_submissions ss
    LEFT JOIN users r ON r.id = ss.reviewed_by
    WHERE ss.project_id = $1`,
    [projectId],
  )
  const documentsResult = await db.query(
    `SELECT d.id, d.stage_submission_id, d.member_id, d.doc_type,
      d.original_name, d.size_bytes, d.mime_type, d.sha256, d.scan_status,
      d.version, d.status, d.uploaded_by, u.name AS uploaded_by_name,
      d.created_at
    FROM documents d
    JOIN stage_submissions ss ON ss.id = d.stage_submission_id
    LEFT JOIN users u ON u.id = d.uploaded_by
    WHERE ss.project_id = $1
    ORDER BY d.version DESC, d.created_at DESC, d.id DESC`,
    [projectId],
  )
  const extensionsResult = await db.query(
    `SELECT de.id, de.stage_id, de.new_deadline, de.new_hard_deadline, de.reason, de.granted_by,
      u.name AS granted_by_name, de.created_at
    FROM deadline_extensions de
    LEFT JOIN users u ON u.id = de.granted_by
    WHERE de.project_id = $1
    ORDER BY de.created_at DESC, de.id DESC`,
    [projectId],
  )
  const historyResult = await db.query(
    `SELECT sh.id, sh.stage_submission_id, fs.stage_no, sh.from_status,
      sh.to_status, sh.changed_by, u.name AS changed_by_name,
      u.role AS changed_by_role, sh.note,
      sh.created_at
    FROM status_history sh
    JOIN stage_submissions ss ON ss.id = sh.stage_submission_id
    JOIN form_stages fs ON fs.id = ss.stage_id
    LEFT JOIN users u ON u.id = sh.changed_by
    WHERE ss.project_id = $1
    ORDER BY sh.created_at DESC, sh.id DESC`,
    [projectId],
  )
  const commentsResult = await db.query(
    `SELECT c.id, c.stage_submission_id, c.status_history_id, c.user_id, u.name AS author_name,
      u.role AS author_role, c.body, c.is_hidden, c.created_at,
      c.attachment_path, c.attachment_original_name, c.attachment_mime_type,
      c.attachment_size_bytes
    FROM comments c
    JOIN users u ON u.id = c.user_id
    WHERE c.project_id = $1 ${includeHiddenComments ? '' : 'AND NOT c.is_hidden'}
    ORDER BY c.created_at DESC, c.id DESC`,
    [projectId],
  )
  const comments = commentsResult.rows.map((comment) => {
    const {
      attachment_path: attachmentPath,
      attachment_original_name: attachmentName,
      attachment_mime_type: attachmentMime,
      attachment_size_bytes: attachmentSize,
      ...safeComment
    } = comment
    return {
      ...safeComment,
    attachment: attachmentPath
      ? {
          original_name: attachmentName,
          mime_type: attachmentMime,
          size_bytes:
            attachmentSize == null
              ? null
              : Number(attachmentSize),
        }
      : null,
    }
  })
  const changeRequestsResult = await db.query(
    `SELECT cr.id, cr.project_id, cr.requested_by, req.name AS requested_by_name,
      cr.reason, cr.status, cr.reviewed_by, rev.name AS reviewed_by_name,
      cr.review_note, cr.reviewed_at, cr.created_at
    FROM change_requests cr
    JOIN users req ON req.id = cr.requested_by
    LEFT JOIN users rev ON rev.id = cr.reviewed_by
    WHERE cr.project_id = $1
    ORDER BY cr.created_at DESC, cr.id DESC`,
    [projectId],
  )

  const stages = states.map((state) => {
    const submission = submissionsResult.rows.find(
      (row) => String(row.stage_id) === String(state.stage_id),
    )
    const submissionId = submission ? String(submission.id) : null
    const allDocs = submissionId
      ? documentsResult.rows
          .filter((doc) => String(doc.stage_submission_id) === submissionId)
          .map((doc) => ({
            ...doc,
            size_bytes: doc.size_bytes == null ? null : Number(doc.size_bytes),
          }))
      : []

    return {
      ...state,
      submission_id: submissionId,
      data: submission?.data || {},
      submitted_at: submission?.submitted_at || null,
      reviewed_by: submission?.reviewed_by
        ? String(submission.reviewed_by)
        : null,
      reviewed_by_name: submission?.reviewed_by_name || null,
      reviewed_at: submission?.reviewed_at || null,
      approved_at: submission?.approved_at || null,
      documents: allDocs.filter((doc) => doc.status === 'active'),
      checklist: documentChecklist(
        state.stage_no,
        allDocs,
        project.members,
        state.required_documents,
      ),
      archived_documents: allDocs.filter((doc) => doc.status !== 'active'),
      extensions: extensionsResult.rows.filter(
        (ext) => String(ext.stage_id) === String(state.stage_id),
      ),
      history: submissionId
        ? historyResult.rows.filter(
            (entry) => String(entry.stage_submission_id) === submissionId,
          )
        : [],
      comments: submissionId
        ? comments.filter(
            (comment) => String(comment.stage_submission_id) === submissionId,
          )
        : [],
    }
  })

  const [leaderReshuffle, statementLetter] = await Promise.all([
    loadProjectReshuffleState(db, projectId, states),
    loadStatementLetter(db, projectId),
  ])

  return {
    project,
    stages,
    upload_limits: uploadLimits(settings.rows[0]?.value),
    history: historyResult.rows,
    comments,
    change_requests: changeRequestsResult.rows,
    leader_reshuffle: leaderReshuffle,
    statement_letter: statementLetter,
  }
}

export async function listProjectGroups(
  db,
  {
    advisorId = null,
    periodId = null,
    status = null,
    keyword = '',
    page = 1,
    limit = 20,
    activePeriodOnly = false,
    now = new Date(),
  } = {},
) {
  const values = []
  const conditions = []
  const add = (value) => {
    values.push(value)
    return `$${values.length}`
  }

  if (advisorId) conditions.push(`p.advisor_id = ${add(advisorId)}`)
  if (periodId) conditions.push(`p.period_id = ${add(periodId)}`)
  if (activePeriodOnly) {
    conditions.push(
      'EXISTS (SELECT 1 FROM periods active_period WHERE active_period.id = p.period_id AND active_period.is_active)',
    )
  }
  if (status) conditions.push(`p.status = ${add(status)}`)
  if (keyword.trim()) {
    const pattern = add(`%${keyword.trim().replace(/[\\%_]/g, '\\$&')}%`)
    conditions.push(
      `(p.title ILIKE ${pattern} OR p.team_name ILIKE ${pattern})`,
    )
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''
  const totalResult = await db.query(
    `SELECT COUNT(*) FROM projects p ${where}`,
    values,
  )
  const limitParam = add(limit)
  const offsetParam = add((page - 1) * limit)

  const { rows: projects } = await db.query(
    `SELECT p.id, p.title, p.team_name, p.status, p.is_published, p.created_at,
      jsonb_build_object(
        'id', pe.id::text,
        'academic_year', pe.academic_year
      ) AS period,
      CASE WHEN a.id IS NOT NULL THEN jsonb_build_object(
        'id', a.id::text,
        'name', a.name,
        'is_active', a.is_active
      ) END AS advisor,
      COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
          'id', u.id::text,
          'name', u.name,
          'is_leader', pm.is_leader
        ) ORDER BY pm.is_leader DESC, u.name)
        FROM project_members pm JOIN users u ON u.id = pm.user_id
        WHERE pm.project_id = p.id AND pm.removed_at IS NULL
      ), '[]'::jsonb) AS members
    FROM projects p
    JOIN periods pe ON pe.id = p.period_id
    LEFT JOIN users a ON a.id = p.advisor_id
    ${where}
    ORDER BY p.created_at DESC, p.id DESC
    LIMIT ${limitParam} OFFSET ${offsetParam}`,
    values,
  )

  if (!projects.length) {
    return { rows: [], total: Number(totalResult.rows[0].count) }
  }

  const projectIds = projects.map((project) => project.id)
  const periodIds = [...new Set(projects.map((project) => project.period.id))]
  const [stagesRes, periodDeadlinesRes, subsRes, extRes] = await Promise.all([
    db.query(
      'SELECT id, stage_no, name, default_deadline, hard_deadline, is_active, late_penalty_percent FROM form_stages ORDER BY stage_no',
    ),
    db.query(
      `SELECT period_id, stage_id, name, deadline, hard_deadline, is_active, late_penalty_percent, required_documents
      FROM period_form_deadlines WHERE period_id = ANY($1::bigint[])`,
      [periodIds],
    ),
    db.query(
      `SELECT id, project_id, stage_id, status, submitted_at, deadline_at, is_late, penalty_percent
      FROM stage_submissions WHERE project_id = ANY($1::bigint[])`,
      [projectIds],
    ),
    db.query(
      `SELECT id, project_id, stage_id, new_deadline, new_hard_deadline, reason, created_at
      FROM deadline_extensions WHERE project_id = ANY($1::bigint[]) ORDER BY created_at, id`,
      [projectIds],
    ),
  ])

  const rows = projects.map((project) => {
    const periodDeadlines = periodDeadlinesRes.rows.filter(
      (row) => String(row.period_id) === String(project.period.id),
    )
    const periodStages =
      periodDeadlines.length > 0
        ? periodDeadlines
            .map((override) => {
              const base = stagesRes.rows.find(
                (stage) => String(stage.id) === String(override.stage_id),
              )
              if (!base) return null
              return {
                ...base,
                name: override.name || base.name,
                default_deadline: override.deadline,
                hard_deadline: override.hard_deadline,
                is_active: override.is_active,
                late_penalty_percent: override.late_penalty_percent,
                required_documents: override.required_documents,
              }
            })
            .filter(Boolean)
            .sort((a, b) => a.stage_no - b.stage_no)
        : stagesRes.rows.filter((stage) => stage.stage_no <= 5)
    const stages = computeStageStates({
      stages: periodStages,
      submissions: subsRes.rows.filter(
        (sub) => String(sub.project_id) === String(project.id),
      ),
      extensions: extRes.rows.filter(
        (ext) => String(ext.project_id) === String(project.id),
      ),
      now,
    })
    const lateCount = stages.filter((stage) => stage.penalty.applied).length
    const overdueCount = stages.filter((stage) => stage.overdue).length
    const totalPenalty = stages.reduce(
      (sum, stage) => sum + (stage.penalty.applied ? stage.penalty.percent : 0),
      0,
    )
    return {
      ...project,
      stages,
      late_summary: {
        late_count: lateCount,
        overdue_count: overdueCount,
        total_penalty_percent: totalPenalty,
      },
    }
  })

  return { rows, total: Number(totalResult.rows[0].count) }
}
