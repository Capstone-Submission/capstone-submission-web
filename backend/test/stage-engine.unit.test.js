import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  computeStageStates,
  DEFAULT_HARD_DEADLINE_DAYS,
  effectiveDeadline,
  effectiveDeadlines,
  evaluateLateness,
  nextStatus,
  normalizeStatus,
} from '../src/stage-engine.js'
import { loadPeerReviewGateStates } from '../src/peer-review.js'
import { capabilitiesFor } from '../src/permissions.js'

const stages = (overrides = {}) =>
  [1, 2, 3, 4, 5].map((n) => ({
    id: n,
    stage_no: n,
    name: `Form ${n}`,
    default_deadline: null,
    is_active: true,
    late_penalty_percent: '5.00',
    ...(overrides[n] || {}),
  }))
const states = (args) =>
  computeStageStates({ stages: stages(), submissions: [], extensions: [], ...args })

test('legacy project-level statuses map to stage statuses', () => {
  assert.equal(normalizeStatus('published'), 'approved')
  assert.equal(normalizeStatus('resubmitted'), 'submitted')
  assert.equal(normalizeStatus('under_review'), 'submitted')
  assert.equal(normalizeStatus(null), 'not_started')
})

test('status transitions follow the form workflow', () => {
  assert.equal(nextStatus('not_started', 'submit'), 'submitted')
  assert.equal(nextStatus('draft', 'save_draft'), 'draft')
  assert.equal(nextStatus('submitted', 'save_draft'), 'submitted')
  assert.equal(nextStatus('submitted', 'approve'), 'approved')
  assert.equal(nextStatus('submitted', 'request_revision'), 'revision_needed')
  assert.equal(nextStatus('revision_needed', 'submit'), 'submitted')
  assert.equal(nextStatus('draft', 'approve'), null)
  assert.equal(nextStatus('approved', 'save_draft'), null)
  assert.equal(nextStatus('approved', 'request_revision'), null)
})

test('effective deadline is the latest of the default and the extensions', () => {
  const none = effectiveDeadline(null, [])
  assert.equal(none.deadline, null)
  assert.equal(none.source, null)

  const base = effectiveDeadline('2026-12-01T00:00:00Z', [])
  assert.equal(base.source, 'default')

  const extended = effectiveDeadline('2026-12-01T00:00:00Z', [
    { new_deadline: '2026-12-05T00:00:00Z' },
    { new_deadline: '2026-12-03T00:00:00Z' },
  ])
  assert.equal(extended.source, 'extension')
  assert.equal(extended.deadline.toISOString(), '2026-12-05T00:00:00.000Z')

  const earlier = effectiveDeadline('2026-12-10T00:00:00Z', [
    { new_deadline: '2026-12-05T00:00:00Z' },
  ])
  assert.equal(earlier.source, 'default')
})

test('lateness is strictly after the deadline and uses the configured percent', () => {
  const deadline = '2026-12-01T00:00:00Z'
  assert.deepEqual(
    evaluateLateness({ deadline, at: '2026-12-01T00:00:00Z', penaltyPercent: '5.00' }),
    { is_late: false, penalty_percent: 0 },
  )
  assert.deepEqual(
    evaluateLateness({ deadline, at: '2026-12-01T00:00:01Z', penaltyPercent: '5.00' }),
    { is_late: true, penalty_percent: 5 },
  )
  assert.deepEqual(
    evaluateLateness({ deadline: null, at: '2030-01-01T00:00:00Z', penaltyPercent: 5 }),
    { is_late: false, penalty_percent: 0 },
  )
})

test('forms unlock one after another', () => {
  let result = states()
  assert.equal(result[0].locked, false)
  for (const form of result.slice(1)) {
    assert.equal(form.locked, true)
    assert.equal(form.locked_reason, 'PREVIOUS_FORM_NOT_APPROVED')
  }

  result = states({
    submissions: [{ stage_id: 1, status: 'approved' }, { stage_id: 2, status: 'submitted' }],
  })
  assert.deepEqual(
    result.map((form) => form.locked),
    [false, false, true, true, true],
  )
})

test('every group member must finish peer review before the next active form unlocks', () => {
  const submissions = [{ stage_id: 1, status: 'approved' }]
  const incomplete = states({
    submissions,
    peerReviews: {
      1: {
        required: true,
        complete: false,
        completed_reviewers: 1,
        total_reviewers: 2,
      },
    },
  })
  assert.equal(incomplete[1].locked, true)
  assert.equal(incomplete[1].locked_reason, 'PEER_REVIEW_INCOMPLETE')

  const complete = states({
    submissions,
    peerReviews: {
      1: {
        required: true,
        complete: true,
        completed_reviewers: 2,
        total_reviewers: 2,
      },
    },
  })
  assert.equal(complete[1].locked, false)
  assert.equal(complete[2].locked, true)
})

test('each form uses its own peer-review gate for the following form', () => {
  const result = states({
    submissions: [
      { stage_id: 1, status: 'approved' },
      { stage_id: 2, status: 'approved' },
    ],
    peerReviews: {
      1: { required: true, complete: true },
      2: { required: true, complete: false },
    },
  })
  assert.equal(result[1].locked, false)
  assert.equal(result[2].locked, true)
  assert.equal(result[2].locked_reason, 'PEER_REVIEW_INCOMPLETE')
  assert.equal(result[0].peer_review_after.complete, true)
  assert.equal(result[1].peer_review_after.complete, false)
})

test('a missing active questionnaire does not bypass the peer-review gate', async () => {
  const db = {
    async query(sql) {
      if (
        sql.includes('FROM peer_review_questionnaires') &&
        sql.includes('is_active = TRUE')
      ) {
        return { rows: [], rowCount: 0 }
      }
      if (sql === 'SELECT user_id FROM project_members WHERE project_id = $1 AND removed_at IS NULL') {
        return { rows: [{ user_id: '1' }, { user_id: '2' }], rowCount: 2 }
      }
      throw new Error(`Unexpected query: ${sql}`)
    },
  }
  const states = await loadPeerReviewGateStates(db, '10')
  assert.deepEqual(states.stages[1], {
    stage_no: 1,
    required: true,
    complete: false,
    completed_reviewers: 0,
    total_reviewers: 2,
  })
})

test('peer review does not relock forms that were already submitted or approved', () => {
  const result = states({
    submissions: stages().map((stage) => ({
      stage_id: stage.id,
      status: 'approved',
    })),
    peerReviews: {
      1: {
        required: true,
        complete: false,
        completed_reviewers: 0,
        total_reviewers: 2,
      },
    },
  })
  assert.equal(result.some((form) => form.locked), false)
})

test('a submitted but not yet approved form keeps the next form locked', () => {
  const result = states({ submissions: [{ stage_id: 1, status: 'submitted' }] })
  assert.equal(result[1].locked, true)
})

test('forms that are not announced yet are skipped when unlocking', () => {
  const result = computeStageStates({
    stages: stages({
      1: { is_active: false },
      2: { is_active: false },
      3: { is_active: false },
      4: { is_active: false },
    }),
    submissions: [],
    extensions: [],
  })
  assert.equal(result[0].locked_reason, 'NOT_ANNOUNCED')
  assert.equal(result[3].locked_reason, 'NOT_ANNOUNCED')
  assert.equal(result[4].locked, false)
})

test('overdue forms project the penalty until the form is submitted', () => {
  const now = '2026-12-02T00:00:00Z'
  const overdue = computeStageStates({
    stages: stages({ 1: { default_deadline: '2026-12-01T00:00:00Z' } }),
    submissions: [{ stage_id: 1, status: 'draft' }],
    extensions: [],
    now,
  })[0]
  assert.equal(overdue.overdue, true)
  assert.deepEqual(
    { applied: overdue.penalty.applied, percent: overdue.penalty.percent, projected: overdue.penalty.projected },
    { applied: false, percent: 5, projected: true },
  )

  const extended = computeStageStates({
    stages: stages({ 1: { default_deadline: '2026-12-01T00:00:00Z' } }),
    submissions: [{ stage_id: 1, status: 'draft' }],
    extensions: [{ stage_id: 1, new_deadline: '2026-12-10T00:00:00Z' }],
    now,
  })[0]
  assert.equal(extended.overdue, false)
  assert.equal(extended.deadline_source, 'extension')
  assert.equal(extended.penalty.percent, 0)
})

test('a stored penalty is shown after submission and an approved form cannot be edited', () => {
  const form = computeStageStates({
    stages: stages({ 1: { default_deadline: '2026-12-01T00:00:00Z' } }),
    submissions: [
      {
        stage_id: 1,
        status: 'approved',
        submitted_at: '2026-12-02T00:00:00Z',
        deadline_at: '2026-12-01T00:00:00Z',
        is_late: true,
        penalty_percent: '5.00',
      },
    ],
    extensions: [],
    now: '2026-12-20T00:00:00Z',
  })[0]
  assert.equal(form.penalty.applied, true)
  assert.equal(form.penalty.percent, 5)
  assert.equal(form.can_edit, false)
  assert.equal(form.overdue, false)
})

test('permission matrix: who can do what on one project', () => {
  const project = { id: '1', advisor_id: '10' }
  const as = (user, membership = null) => capabilitiesFor(user, project, membership)
  const leader = as({ id: '1', role: 'student' }, { id: '1', is_leader: true })
  const member = as({ id: '2', role: 'student' }, { id: '2', is_leader: false })
  const outsider = as({ id: '3', role: 'student' }, null)
  const advisor = as({ id: '10', role: 'staff' })
  const staff = as({ id: '11', role: 'staff' })
  const admin = as({ id: '99', role: 'super_admin' })

  assert.equal(leader.submit_stage, true)
  assert.equal(leader.request_change, true)
  assert.equal(member.submit_stage, false)
  assert.equal(member.edit_stage, true)
  assert.equal(outsider.view, false)
  assert.equal(outsider.download_files, false)
  assert.equal(outsider.edit_stage, false)

  assert.equal(advisor.review, true)
  assert.equal(advisor.take_down, true)
  assert.equal(advisor.manage_deadlines, false)
  assert.equal(staff.view, true)
  assert.equal(staff.download_files, true)
  assert.equal(staff.review, false)
  assert.equal(staff.comment, true)

  assert.equal(admin.review, true)
  assert.equal(admin.manage_deadlines, true)
  assert.equal(admin.reassign_advisor, true)
  assert.equal(admin.edit_stage, false)
  assert.equal(admin.submit_stage, false)
})

test('supports 6 sequential forms with custom required_documents on Form 6', () => {
  const sixStages = [
    ...stages(),
    {
      id: 6,
      stage_no: 6,
      name: 'Form 6 — Final Reports',
      default_deadline: '2026-12-30T00:00:00Z',
      is_active: true,
      late_penalty_percent: '5.00',
      required_documents: ['group_report', 'individual_report'],
    },
  ]
  const approvedFive = [1, 2, 3, 4, 5].map((id) => ({
    stage_id: id,
    status: 'approved',
  }))
  const result = computeStageStates({
    stages: sixStages,
    submissions: approvedFive,
    extensions: [],
  })
  assert.equal(result.length, 6)
  assert.equal(result[5].stage_no, 6)
  assert.equal(result[5].locked, false)
  assert.deepEqual(result[5].required_documents, [
    'group_report',
    'individual_report',
  ])
})

test('effectiveDeadlines defaults hard deadline to +7 days and blocks upload/edit/submit once past hard deadline', () => {
  assert.equal(DEFAULT_HARD_DEADLINE_DAYS, 7)
  const soft = '2026-12-01T00:00:00.000Z'
  const resolved = effectiveDeadlines({ defaultDeadline: soft })
  assert.equal(resolved.deadline.toISOString(), soft)
  assert.equal(resolved.hard_deadline.toISOString(), '2026-12-08T00:00:00.000Z')
  assert.equal(resolved.hard_deadline_source, 'auto')

  const betweenSoftAndHard = computeStageStates({
    stages: stages({ 1: { default_deadline: soft } }),
    submissions: [{ stage_id: 1, status: 'draft' }],
    extensions: [],
    now: '2026-12-05T00:00:00.000Z',
  })[0]
  assert.equal(betweenSoftAndHard.overdue, true)
  assert.equal(betweenSoftAndHard.past_hard_deadline, false)
  assert.equal(betweenSoftAndHard.can_upload, true)
  assert.equal(betweenSoftAndHard.can_edit, true)
  assert.equal(betweenSoftAndHard.can_submit, true)

  const afterHard = computeStageStates({
    stages: stages({ 1: { default_deadline: soft } }),
    submissions: [{ stage_id: 1, status: 'draft' }],
    extensions: [],
    now: '2026-12-09T00:00:00.000Z',
  })[0]
  assert.equal(afterHard.overdue, true)
  assert.equal(afterHard.past_hard_deadline, true)
  assert.equal(afterHard.can_upload, false)
  assert.equal(afterHard.can_edit, false)
  assert.equal(afterHard.can_submit, false)

  const afterExtension = computeStageStates({
    stages: stages({ 1: { default_deadline: soft } }),
    submissions: [{ stage_id: 1, status: 'draft' }],
    extensions: [
      {
        stage_id: 1,
        new_deadline: '2026-12-06T00:00:00.000Z',
        new_hard_deadline: '2026-12-15T00:00:00.000Z',
      },
    ],
    now: '2026-12-09T00:00:00.000Z',
  })[0]
  assert.equal(afterExtension.past_hard_deadline, false)
  assert.equal(afterExtension.can_upload, true)
  assert.equal(afterExtension.hard_deadline_source, 'extension')
})

test('statement letter gate locks forms after the configured form until approved', () => {
  const gate = (over = {}) => ({
    max_stage_no: 2,
    status: 'submitted',
    approved: false,
    ...over,
  })
  const run = (statementLetter, submissions = []) =>
    states({
      statementLetter,
      submissions: [1, 2].map((n) => ({
        stage_id: n,
        status: 'approved',
        submitted_at: '2026-01-01',
      })).concat(submissions),
    })

  const blocked = run(gate())
  assert.equal(blocked[2].locked, true)
  assert.equal(blocked[2].locked_reason, 'STATEMENT_LETTER_NOT_APPROVED')
  assert.equal(blocked[2].can_submit, false)
  assert.equal(blocked[2].can_upload, false)
  assert.equal(blocked[1].locked, false)

  for (const status of ['not_started', 'draft', 'revision_needed']) {
    const s = run(gate({ status }))
    assert.equal(s[2].locked_reason, 'STATEMENT_LETTER_NOT_APPROVED')
  }

  assert.equal(run(gate({ status: 'approved', approved: true }))[2].locked, false)
  assert.equal(run(gate({ max_stage_no: 3 }))[2].locked, false)
  const none = states({ statementLetter: gate({ max_stage_no: 0 }) })
  assert.equal(none[0].locked_reason, 'STATEMENT_LETTER_NOT_APPROVED')
  assert.equal(run(null)[2].locked, false)
})

test('statement letter gate does not strand forms that are already submitted', () => {
  const s = states({
    statementLetter: { max_stage_no: 2, status: 'draft', approved: false },
    submissions: [1, 2, 3].map((n) => ({
      stage_id: n,
      status: n === 3 ? 'submitted' : 'approved',
      submitted_at: '2026-01-01',
    })),
  })
  assert.equal(s[2].locked, false)
})
