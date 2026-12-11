import { HttpError } from './errors.js'
import { audit, transaction } from './db.js'
import { loadProjectAccess } from './permissions.js'
import { loadPeerReviewGateStates } from './peer-review.js'
import { resolveRequiredDocuments } from './document-checklist.js'
import {
  normalizeFormDescription,
  normalizeFormFields,
} from './form-fields.js'

/*
 * Stage engine: the single place for the rules of the configured sequential forms.
 *
 * Rules
 * - A form is unlocked only when the previous ACTIVE form is approved. Inactive forms
 *   (not announced yet) are skipped, so only the announced forms gate each other.
 * - Every group member must review each submitted form before the next active form.
 * - Students may edit or re-upload a form until it is approved.
 * - Submitting after the effective deadline is allowed but marks the form late and
 *   stores a penalty (default 5%). The penalty is decided by the FIRST submission, so
 *   a revision requested by the advisor is never penalized.
 * - An extension moves the deadline for one team and one form. The effective deadline
 *   is the latest of the form default and all extensions.
 * - The project is published only when the last active form is approved.
 */

export const STAGE_STATUS = Object.freeze({
  NOT_STARTED: 'not_started',
  DRAFT: 'draft',
  SUBMITTED: 'submitted',
  REVISION_NEEDED: 'revision_needed',
  APPROVED: 'approved',
})

export const STAGE_ACTION = Object.freeze({
  SAVE_DRAFT: 'save_draft',
  SUBMIT: 'submit',
  APPROVE: 'approve',
  REQUEST_REVISION: 'request_revision',
})

// Normalize statuses retained in records from earlier workflow versions.
const LEGACY_STATUS = {
  under_review: 'submitted',
  resubmitted: 'submitted',
  published: 'approved',
}

export function normalizeStatus(status) {
  if (!status) return STAGE_STATUS.NOT_STARTED
  return LEGACY_STATUS[status] ?? status
}

const TRANSITIONS = {
  not_started: { save_draft: 'draft', submit: 'submitted' },
  draft: { save_draft: 'draft', submit: 'submitted' },
  revision_needed: { save_draft: 'revision_needed', submit: 'submitted' },
  submitted: {
    save_draft: 'submitted',
    approve: 'approved',
    request_revision: 'revision_needed',
  },
  approved: {},
}

/** Returns the next status, or null when the action is not allowed from `current`. */
export function nextStatus(current, action) {
  return TRANSITIONS[normalizeStatus(current)]?.[action] ?? null
}

const toDate = (value) => (value == null ? null : new Date(value))

export const DEFAULT_HARD_DEADLINE_DAYS = 7
const DAY_MS = 24 * 60 * 60 * 1000
const addDays = (date, days) => new Date(date.getTime() + days * DAY_MS)

/** Latest of the form default deadline and all extensions for this team. */
export function effectiveDeadline(defaultDeadline, extensions = []) {
  const base = toDate(defaultDeadline)
  let deadline = base
  let source = base ? 'default' : null
  for (const extension of extensions) {
    const candidate = toDate(extension.new_deadline)
    if (candidate && (!deadline || candidate > deadline)) {
      deadline = candidate
      source = 'extension'
    }
  }
  return { deadline, source }
}

/** Resolves effective soft and hard deadlines (defaults hard deadline to +7 days). */
export function effectiveDeadlines({
  defaultDeadline,
  defaultHardDeadline = null,
  extensions = [],
  graceDays = DEFAULT_HARD_DEADLINE_DAYS,
}) {
  const baseSoft = toDate(defaultDeadline)
  const explicitBaseHard = toDate(defaultHardDeadline)
  const baseHard =
    explicitBaseHard || (baseSoft ? addDays(baseSoft, graceDays) : null)

  let deadline = baseSoft
  let source = baseSoft ? 'default' : null
  let hardDeadline = baseHard
  let hardSource = explicitBaseHard
    ? 'default'
    : baseHard
      ? 'auto'
      : null

  for (const extension of extensions) {
    const candidateSoft = toDate(extension.new_deadline)
    if (candidateSoft && (!deadline || candidateSoft > deadline)) {
      deadline = candidateSoft
      source = 'extension'
    }
    const explicitExtHard = toDate(extension.new_hard_deadline)
    const candidateHard =
      explicitExtHard ||
      (candidateSoft ? addDays(candidateSoft, graceDays) : null)
    if (candidateHard && (!hardDeadline || candidateHard > hardDeadline)) {
      hardDeadline = candidateHard
      hardSource = 'extension'
    }
  }

  if (deadline && hardDeadline && hardDeadline < deadline) {
    hardDeadline = deadline
  }

  return {
    deadline,
    source,
    hard_deadline: hardDeadline,
    hard_deadline_source: hardSource,
  }
}

/**
 * Statement-letter gate. Until the project's statement letter is approved, the
 * group may only work on forms up to `max_stage_no` (admin setting). Forms that
 * were already submitted or reviewed stay untouched so existing work is never
 * stranded; only forms that are still being prepared are locked.
 * `gate` is null when the gate is not evaluated (no gating).
 */
export function isBlockedByStatementLetter(gate, stageNo, status) {
  if (!gate || gate.approved) return false
  const max = Number(gate.max_stage_no)
  if (!Number.isFinite(max) || stageNo <= max) return false
  return status === STAGE_STATUS.NOT_STARTED || status === STAGE_STATUS.DRAFT
}

/** Late means strictly after the deadline. No deadline means never late. */
export function evaluateLateness({ deadline, at, penaltyPercent }) {
  const limit = toDate(deadline)
  const is_late = Boolean(limit) && toDate(at) > limit
  return { is_late, penalty_percent: is_late ? Number(penaltyPercent) : 0 }
}

/**
 * Computes the state of all forms for one project.
 * stages: form_stages rows. submissions: stage_submissions rows of the project.
 * extensions: deadline_extensions rows of the project.
 */
export function computeStageStates({
  stages,
  submissions,
  extensions,
  peerReviews = {},
  statementLetter = null,
  now = new Date(),
}) {
  const ordered = [...stages].sort((a, b) => a.stage_no - b.stage_no)
  const current = toDate(now)
  let previousApproved = true
  let previousActiveStageNo = null

  return ordered.map((stage) => {
    const submission = submissions.find(
      (item) => String(item.stage_id) === String(stage.id),
    )
    const status = normalizeStatus(submission?.status)
    const {
      deadline,
      source,
      hard_deadline: hardDeadline,
      hard_deadline_source: hardSource,
    } = effectiveDeadlines({
      defaultDeadline: stage.default_deadline,
      defaultHardDeadline: stage.hard_deadline,
      extensions: extensions.filter(
        (item) => String(item.stage_id) === String(stage.id),
      ),
    })
    const percent = Number(stage.late_penalty_percent ?? 5)
    const peerReviewBefore =
      previousActiveStageNo == null
        ? null
        : peerReviews[previousActiveStageNo]

    let locked = false
    let lockedReason = null
    if (!stage.is_active) {
      locked = true
      lockedReason = 'NOT_ANNOUNCED'
    } else if (!previousApproved) {
      locked = true
      lockedReason = 'PREVIOUS_FORM_NOT_APPROVED'
    } else if (
      isBlockedByStatementLetter(statementLetter, stage.stage_no, status)
    ) {
      locked = true
      lockedReason = 'STATEMENT_LETTER_NOT_APPROVED'
    } else if (
      peerReviewBefore?.required &&
      !peerReviewBefore.complete &&
      (status === STAGE_STATUS.NOT_STARTED || status === STAGE_STATUS.DRAFT)
    ) {
      locked = true
      lockedReason = 'PEER_REVIEW_INCOMPLETE'
    }
    if (stage.is_active) {
      previousApproved = !locked && status === 'approved'
      previousActiveStageNo = stage.stage_no
    }

    const waiting =
      status === 'not_started' ||
      status === 'draft' ||
      status === 'revision_needed'
    const overdue = Boolean(deadline) && waiting && current > deadline
    const pastHardDeadline =
      Boolean(hardDeadline) &&
      status !== STAGE_STATUS.APPROVED &&
      current > hardDeadline
    const hasSubmitted = Boolean(submission?.submitted_at)
    const canEdit = !locked && status !== 'approved' && !pastHardDeadline

    return {
      stage_id: String(stage.id),
      stage_no: stage.stage_no,
      name: stage.name,
      description: normalizeFormDescription(stage.description, stage.stage_no),
      form_fields: normalizeFormFields(stage.form_fields, stage.stage_no),
      is_active: stage.is_active,
      required_documents: resolveRequiredDocuments(
        stage.stage_no,
        stage.required_documents,
      ),
      status,
      locked,
      locked_reason: lockedReason,
      statement_letter_gate: statementLetter
        ? {
            max_stage_no: statementLetter.max_stage_no,
            approved: Boolean(statementLetter.approved),
            status: statementLetter.status ?? null,
          }
        : null,
      peer_review_before: peerReviewBefore,
      peer_review_after: peerReviews[stage.stage_no] || null,
      has_submitted: hasSubmitted,
      deadline,
      deadline_source: source,
      hard_deadline: hardDeadline,
      hard_deadline_source: hardSource,
      past_hard_deadline: pastHardDeadline,
      can_upload: canEdit,
      late_penalty_percent: percent,
      overdue,
      penalty: hasSubmitted
        ? {
            applied: Boolean(submission.is_late),
            percent: Number(submission.penalty_percent ?? 0),
            deadline_at: toDate(submission.deadline_at),
            projected: false,
          }
        : {
            applied: false,
            percent: overdue ? percent : 0,
            deadline_at: null,
            projected: overdue,
          },
      can_edit: canEdit,
      can_submit: canEdit && waiting,
    }
  })
}

export const DEFAULT_STATEMENT_LETTER_MAX_STAGE_NO = 2

/** Reads the admin setting and the project's statement letter status. */
export async function loadStatementLetterGate(db, projectId) {
  const settings = await db.query(
    'SELECT value FROM system_settings WHERE id = 1',
  )
  const configured = Number(settings.rows[0]?.value?.statement_letter_max_stage_no)
  const maxStageNo = Number.isInteger(configured)
    ? configured
    : DEFAULT_STATEMENT_LETTER_MAX_STAGE_NO
  const letter = await db.query(
    'SELECT status FROM statement_letter_submissions WHERE project_id = $1',
    [projectId],
  )
  const status = letter.rows[0]?.status ?? 'not_started'
  return {
    max_stage_no: maxStageNo,
    status,
    approved: status === 'approved',
  }
}

export function statementLetterLockedError(state) {
  const max = state.statement_letter_gate?.max_stage_no
  return new HttpError(
    409,
    'STATEMENT_LETTER_NOT_APPROVED',
    `Your statement letter must be approved by the Advisor before you can work on Form ${state.stage_no}. Until then, forms are open only up to Form ${max}.`,
    [
      {
        message: `Statement letter status: ${state.statement_letter_gate?.status ?? 'not_started'}.`,
        max_stage_no: max,
        statement_letter_status: state.statement_letter_gate?.status ?? 'not_started',
      },
    ],
  )
}

/** Loads and computes the states of all forms. `db` is a pool or a client. */
export async function loadStageStates(db, projectId, now = new Date()) {
  // Sequential on purpose: `db` can be a single transaction client.
  const stages = await db.query(
    `SELECT fs.id, fs.stage_no,
      COALESCE(pfd.name, fs.name) AS name,
      pfd.description,
      pfd.form_fields,
      CASE WHEN pfd.id IS NOT NULL THEN pfd.deadline ELSE fs.default_deadline END AS default_deadline,
      CASE WHEN pfd.id IS NOT NULL THEN pfd.hard_deadline ELSE fs.hard_deadline END AS hard_deadline,
      COALESCE(pfd.is_active, fs.is_active) AS is_active,
      COALESCE(pfd.late_penalty_percent, fs.late_penalty_percent) AS late_penalty_percent,
      pfd.required_documents
    FROM form_stages fs
    LEFT JOIN projects p ON p.id = $1
    LEFT JOIN period_form_deadlines pfd
      ON pfd.period_id = p.period_id AND pfd.stage_id = fs.id
    WHERE (
      (p.period_id IS NOT NULL AND EXISTS (
        SELECT 1 FROM period_form_deadlines x WHERE x.period_id = p.period_id
      ) AND pfd.id IS NOT NULL)
      OR (
        (p.period_id IS NULL OR NOT EXISTS (
          SELECT 1 FROM period_form_deadlines x WHERE x.period_id = p.period_id
        ))
        AND fs.stage_no <= 5
      )
    )
    ORDER BY fs.stage_no`,
    [projectId],
  )
  const submissions = await db.query(
    `SELECT id, stage_id, status, submitted_at, deadline_at, is_late, penalty_percent
    FROM stage_submissions WHERE project_id = $1`,
    [projectId],
  )
  const extensions = await db.query(
    `SELECT stage_id, new_deadline, new_hard_deadline, reason, created_at, id
    FROM deadline_extensions WHERE project_id = $1 ORDER BY created_at, id`,
    [projectId],
  )
  const stageNos = stages.rows.map((row) => Number(row.stage_no))
  const peerReviews = await loadPeerReviewGateStates(
    db,
    projectId,
    undefined,
    stageNos,
  )
  const statementLetter = await loadStatementLetterGate(db, projectId)
  return computeStageStates({
    stages: stages.rows,
    submissions: submissions.rows,
    extensions: extensions.rows,
    peerReviews: peerReviews.stages,
    statementLetter,
    now,
  })
}

const REVIEW_ACTIONS = [
  STAGE_ACTION.APPROVE,
  STAGE_ACTION.REQUEST_REVISION,
]

// Project-level status follows the LAST active form only.
const PROJECT_STATUS_BY_ACTION = {
  submit: 'submitted',
  request_revision: 'revision_needed',
  approve: 'published',
}

/**
 * Applies one action to one form of one project, inside a transaction.
 * actor is the authenticated user (id, role). Throws HttpError on any rule violation.
 */
export async function transitionStage(
  pool,
  {
    projectId,
    stageNo,
    action,
    actor,
    note = null,
    attachment = null,
    now = new Date(),
  },
) {
  if (!Object.values(STAGE_ACTION).includes(action)) {
    throw new HttpError(400, 'INVALID_ACTION', 'Unknown stage action.')
  }
  const trimmedNote = typeof note === 'string' ? note.trim() : ''
  if (action === STAGE_ACTION.REQUEST_REVISION && !trimmedNote) {
    throw new HttpError(
      400,
      'NOTE_REQUIRED',
      'A note is required when requesting a revision.',
    )
  }

  return transaction(pool, async (client) => {
    // Serialize concurrent actions on the same project.
    const locked = await client.query(
      'SELECT id FROM projects WHERE id = $1 FOR UPDATE',
      [projectId],
    )
    if (!locked.rows[0]) {
      throw new HttpError(404, 'NOT_FOUND', 'The project was not found.')
    }
    const { capabilities } = await loadProjectAccess(client, actor, projectId)

    const allowed =
      action === STAGE_ACTION.SAVE_DRAFT
        ? capabilities.edit_stage
        : action === STAGE_ACTION.SUBMIT
          ? capabilities.submit_stage
          : REVIEW_ACTIONS.includes(action) && capabilities.review
    if (!allowed) {
      throw new HttpError(
        403,
        'FORBIDDEN',
        'You are not allowed to do this on this form.',
      )
    }

    const states = await loadStageStates(client, projectId, now)
    const state = states.find((item) => item.stage_no === stageNo)
    if (!state) {
      throw new HttpError(404, 'NOT_FOUND', 'The form was not found.')
    }
    if (!state.is_active) {
      throw new HttpError(409, 'STAGE_NOT_AVAILABLE', 'This form is not announced yet.')
    }
    if (state.locked) {
      if (state.locked_reason === 'PEER_REVIEW_INCOMPLETE') {
        throw new HttpError(
          409,
          'PEER_REVIEW_INCOMPLETE',
          'Every group member must complete the peer review before proceeding to the next form.',
          [
            {
              message: `${state.peer_review_before.completed_reviewers} of ${state.peer_review_before.total_reviewers} group members completed peer review.`,
              completed_reviewers:
                state.peer_review_before.completed_reviewers,
              total_reviewers: state.peer_review_before.total_reviewers,
            },
          ],
        )
      }
      if (state.locked_reason === 'STATEMENT_LETTER_NOT_APPROVED') {
        throw statementLetterLockedError(state)
      }
      throw new HttpError(
        409,
        'STAGE_LOCKED',
        'Complete and get the previous form approved first.',
      )
    }
    if (
      (action === STAGE_ACTION.SAVE_DRAFT || action === STAGE_ACTION.SUBMIT) &&
      state.past_hard_deadline
    ) {
      throw new HttpError(
        409,
        'HARD_DEADLINE_PASSED',
        'The hard deadline for this form has passed. Uploads and submissions are closed.',
      )
    }
    const target = nextStatus(state.status, action)
    if (!target) {
      throw new HttpError(
        409,
        'INVALID_TRANSITION',
        `Cannot ${action.replace('_', ' ')} a form that is ${state.status.replace('_', ' ')}.`,
      )
    }

    await client.query(
      `INSERT INTO stage_submissions (project_id, stage_id, status)
      VALUES ($1, $2, $3) ON CONFLICT (project_id, stage_id) DO NOTHING`,
      [projectId, state.stage_id, STAGE_STATUS.NOT_STARTED],
    )
    const submission = (
      await client.query(
        `SELECT id, status, submitted_at FROM stage_submissions
        WHERE project_id = $1 AND stage_id = $2 FOR UPDATE`,
        [projectId, state.stage_id],
      )
    ).rows[0]
    const previous = normalizeStatus(submission.status)

    const sets = ['status = $1', 'updated_at = $2']
    const values = [target, now]
    const add = (column, value) => {
      values.push(value)
      sets.push(`${column} = $${values.length}`)
    }

    if (action === STAGE_ACTION.SUBMIT && !submission.submitted_at) {
      const lateness = evaluateLateness({
        deadline: state.deadline,
        at: now,
        penaltyPercent: state.late_penalty_percent,
      })
      add('submitted_at', now)
      add('deadline_at', state.deadline)
      add('is_late', lateness.is_late)
      add('penalty_percent', lateness.penalty_percent)
    }
    if (REVIEW_ACTIONS.includes(action)) {
      add('reviewed_by', actor.id)
      add('reviewed_at', now)
    }
    if (action === STAGE_ACTION.APPROVE) add('approved_at', now)

    values.push(submission.id)
    await client.query(
      `UPDATE stage_submissions SET ${sets.join(', ')} WHERE id = $${values.length}`,
      values,
    )

    if (previous !== target) {
      const history = await client.query(
        `INSERT INTO status_history
          (stage_submission_id, from_status, to_status, changed_by, note, created_at)
        VALUES ($1, $2, $3, $4, $5, $6)
        RETURNING id`,
        [submission.id, previous, target, actor.id, trimmedNote || null, now],
      )
      if (attachment) {
        await client.query(
          `INSERT INTO comments (
            project_id, stage_submission_id, user_id, body, status_history_id,
            attachment_path, attachment_original_name, attachment_mime_type,
            attachment_size_bytes, attachment_sha256
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
          [
            projectId,
            submission.id,
            actor.id,
            trimmedNote || 'Review attachment',
            history.rows[0]?.id,
            attachment.attachment_path,
            attachment.attachment_original_name,
            attachment.attachment_mime_type,
            attachment.attachment_size_bytes,
            attachment.attachment_sha256,
          ],
        )
      }
    }

    const lastActive = Math.max(
      ...states.filter((item) => item.is_active).map((item) => item.stage_no),
    )
    const projectStatus = PROJECT_STATUS_BY_ACTION[action]
    if (state.stage_no === lastActive && projectStatus) {
      await client.query(
        'UPDATE projects SET status = $1, is_published = $2 WHERE id = $3',
        [projectStatus, projectStatus === 'published', projectId],
      )
    }

    await audit(
      client,
      actor.id,
      `stages.${action}`,
      `projects/${projectId}`,
      { stage_no: stageNo, from: previous, to: target, note: trimmedNote || null },
    )

    const after = await loadStageStates(client, projectId, now)
    return after.find((item) => item.stage_no === stageNo)
  })
}
