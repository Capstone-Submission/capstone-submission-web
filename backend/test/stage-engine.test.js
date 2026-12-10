import { before, after, test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import express from 'express'
import jwt from 'jsonwebtoken'
import { createPool } from '../src/db.js'
import { errorHandler } from '../src/errors.js'
import { migrate } from '../scripts/migrate.js'
import { seed } from '../scripts/seed.js'
import { requireProjectAccess, requireRole } from '../src/permissions.js'
import { loadStageStates, transitionStage } from '../src/stage-engine.js'
import '../src/config.js'

const connectionString =
  process.env.TEST_DATABASE_URL ||
  'postgres://capstone:capstone@localhost:5432/capstone'
const schema = `test_stage_engine_${process.pid}_${Date.now()}`
const setup = createPool(connectionString)
const pool = createPool(connectionString, {
  options: `-c search_path=${schema}`,
})
const secret = 'stage-engine-test-secret'
let samples
let server
let baseUrl
let counter = 0

const sign = (id) =>
  jwt.sign({}, secret, {
    subject: String(id),
    algorithm: 'HS256',
    expiresIn: '15m',
  })

async function makeUser(role, name) {
  counter += 1
  const { rows } = await pool.query(
    `INSERT INTO users (student_staff_id, name, role) VALUES ($1, $2, $3) RETURNING id`,
    [`TEST-${role}-${counter}`, name, role],
  )
  return { id: String(rows[0].id), role }
}

// A project with a leader, one more member, and the seeded advisor.
async function makeProject({ advisorKey = 'DUMMY-STAFF-1' } = {}) {
  const leader = await makeUser('student', 'Leader')
  const member = await makeUser('student', 'Member')
  const advisor = { id: String(samples.users[advisorKey]), role: 'staff' }
  const { rows } = await pool.query(
    `INSERT INTO projects (title, advisor_id, period_id, status, is_published)
    VALUES ($1, $2, $3, 'draft', FALSE) RETURNING id`,
    [`Engine test ${counter}`, advisor.id, samples.periods[0]],
  )
  const projectId = String(rows[0].id)
  await pool.query(
    `INSERT INTO project_members (project_id, user_id, is_leader)
    VALUES ($1, $2, TRUE), ($1, $3, FALSE)`,
    [projectId, leader.id, member.id],
  )
  return {
    projectId,
    leader,
    member,
    advisor,
    staff: { id: String(samples.users['DUMMY-STAFF-2']), role: 'staff' },
    admin: { id: String(samples.users['DUMMY-ADMIN']), role: 'super_admin' },
  }
}

async function completePeerReview(fixture, stageNo) {
  const questionnaire = (
    await pool.query(
      'SELECT id FROM peer_review_questionnaires WHERE is_active = TRUE ORDER BY id DESC LIMIT 1',
    )
  ).rows[0]
  const answers = JSON.stringify({
    communication: 'yes',
    professional_responsibility: 'yes',
    role_effectiveness: 'yes',
  })
  for (const [reviewer, reviewed] of [
    [fixture.leader, fixture.member],
    [fixture.member, fixture.leader],
  ]) {
    await pool.query(
      `INSERT INTO peer_review_responses
        (questionnaire_id, project_id, stage_no, reviewer_id, reviewed_user_id, answers)
      VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
      [
        questionnaire.id,
        fixture.projectId,
        stageNo,
        reviewer.id,
        reviewed.id,
        answers,
      ],
    )
  }
}

// Reset every form to: announced, no deadline, 5% penalty. Then apply overrides.
async function configureStages({ deadlines = {}, inactive = [] } = {}) {
  await pool.query('DELETE FROM period_form_deadlines')
  await pool.query(
    'UPDATE form_stages SET is_active = TRUE, default_deadline = NULL, late_penalty_percent = 5',
  )
  for (const [no, date] of Object.entries(deadlines)) {
    await pool.query(
      'UPDATE form_stages SET default_deadline = $1 WHERE stage_no = $2',
      [date, Number(no)],
    )
  }
  for (const no of inactive) {
    await pool.query('UPDATE form_stages SET is_active = FALSE WHERE stage_no = $1', [no])
  }
}

const NOW = new Date('2026-12-01T09:00:00Z')
const act = (fixture, who, stageNo, action, extra = {}) =>
  transitionStage(pool, {
    projectId: fixture.projectId,
    stageNo,
    action,
    actor: fixture[who],
    now: NOW,
    ...extra,
  })
const rejects = (promise, status, code) =>
  assert.rejects(promise, (error) => {
    assert.equal(error.status, status)
    assert.equal(error.code, code)
    return true
  })

before(async () => {
  await setup.query(`CREATE SCHEMA ${schema}`)
  await migrate(pool)
  samples = await seed(pool)
  await pool.query('UPDATE periods SET is_active = FALSE')
  await pool.query('UPDATE periods SET is_active = TRUE WHERE id = $1', [
    samples.periods[0],
  ])

  const app = express()
  const view = requireProjectAccess(pool, secret, 'view')
  const ok = (request, response) => response.json({ ok: true })
  app.get('/projects/:projectId/view', view, ok)
  app.post('/projects/:projectId/review', requireProjectAccess(pool, secret, 'review'), ok)
  app.post('/projects/:projectId/submit', requireProjectAccess(pool, secret, 'submit_stage'), ok)
  app.post(
    '/projects/:projectId/deadlines',
    requireProjectAccess(pool, secret, 'manage_deadlines'),
    ok,
  )
  app.get('/staff-area', requireRole(pool, secret, 'staff', 'super_admin'), ok)
  app.use(errorHandler)
  server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  baseUrl = `http://127.0.0.1:${server.address().port}`
})

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve))
  await pool.end()
  await setup.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`)
  await setup.end()
})

test('migration 002 keeps one submission per form and allows group-level documents', async () => {
  const fixture = await makeProject()
  const stage = (await pool.query('SELECT id FROM form_stages WHERE stage_no = 1')).rows[0].id
  await pool.query(
    `INSERT INTO stage_submissions (project_id, stage_id, status) VALUES ($1, $2, 'draft')`,
    [fixture.projectId, stage],
  )
  await assert.rejects(
    pool.query(
      `INSERT INTO stage_submissions (project_id, stage_id, status) VALUES ($1, $2, 'draft')`,
      [fixture.projectId, stage],
    ),
    { code: '23505' },
  )
  const submissionId = (
    await pool.query(
      'SELECT id FROM stage_submissions WHERE project_id = $1 AND stage_id = $2',
      [fixture.projectId, stage],
    )
  ).rows[0].id
  await assert.rejects(
    pool.query(
      `UPDATE stage_submissions SET status = 'under_review' WHERE id = $1`,
      [submissionId],
    ),
    { code: '23514' },
  )
  await assert.rejects(
    pool.query(
      `UPDATE projects SET status = 'under_review' WHERE id = $1`,
      [fixture.projectId],
    ),
    { code: '23514' },
  )
  const submission = (
    await pool.query('SELECT id FROM stage_submissions WHERE project_id = $1', [fixture.projectId])
  ).rows[0].id
  await pool.query(
    `INSERT INTO documents (stage_submission_id, member_id, doc_type, file_path, status, size_bytes, mime_type)
    VALUES ($1, NULL, 'group_report', 'x/y.pdf', 'active', 1024, 'application/pdf')`,
    [submission],
  )
  await assert.rejects(
    pool.query(`UPDATE stage_submissions SET status = 'bogus' WHERE id = $1`, [submission]),
    { code: '23514' },
  )
  await assert.rejects(
    pool.query(
      `INSERT INTO documents (stage_submission_id, doc_type, file_path, status) VALUES ($1, 'poster', 'p.pdf', 'weird')`,
      [submission],
    ),
    { code: '23514' },
  )
})

test('forms unlock in order and only the leader can submit', async () => {
  await configureStages()
  const fixture = await makeProject()

  let states = await loadStageStates(pool, fixture.projectId, NOW)
  assert.equal(states[0].locked, false)
  assert.equal(states[1].locked, true)

  await rejects(act(fixture, 'leader', 2, 'submit'), 409, 'STAGE_LOCKED')
  await rejects(act(fixture, 'member', 1, 'submit'), 403, 'FORBIDDEN')
  const draft = await act(fixture, 'member', 1, 'save_draft')
  assert.equal(draft.status, 'draft')

  const submitted = await act(fixture, 'leader', 1, 'submit')
  assert.equal(submitted.status, 'submitted')
  assert.equal(submitted.penalty.applied, false)

  states = await loadStageStates(pool, fixture.projectId, NOW)
  assert.equal(states[1].locked, true, 'submitted is not enough, approval is required')

  await rejects(act(fixture, 'leader', 1, 'approve'), 403, 'FORBIDDEN')
  await rejects(act(fixture, 'staff', 1, 'approve'), 403, 'FORBIDDEN')
  const approved = await act(fixture, 'advisor', 1, 'approve')
  assert.equal(approved.status, 'approved')

  states = await loadStageStates(pool, fixture.projectId, NOW)
  assert.equal(states[1].locked, true)
  assert.equal(states[1].locked_reason, 'PEER_REVIEW_INCOMPLETE')
  assert.equal(states[2].locked, true)
  await rejects(
    act(fixture, 'leader', 2, 'submit'),
    409,
    'PEER_REVIEW_INCOMPLETE',
  )

  await completePeerReview(fixture, 1)
  states = await loadStageStates(pool, fixture.projectId, NOW)
  assert.equal(states[1].locked, false)
})

test('a super admin can review any project', async () => {
  await configureStages()
  const fixture = await makeProject()
  await act(fixture, 'leader', 1, 'submit')
  const approved = await act(fixture, 'admin', 1, 'approve')
  assert.equal(approved.status, 'approved')
})

test('late submission stores a 5% penalty and an extension removes it for that team only', async () => {
  await configureStages({ deadlines: { 1: '2026-11-30T00:00:00Z' } })
  const late = await makeProject()
  const extended = await makeProject()

  const before = (await loadStageStates(pool, late.projectId, NOW))[0]
  assert.equal(before.overdue, true)
  assert.equal(before.penalty.projected, true)
  assert.equal(before.penalty.percent, 5)

  await pool.query(
    `INSERT INTO deadline_extensions (project_id, stage_id, new_deadline, reason, granted_by)
    SELECT $1, id, '2026-12-20T00:00:00Z', 'Sick leave', $2 FROM form_stages WHERE stage_no = 1`,
    [extended.projectId, extended.admin.id],
  )
  const extendedState = (await loadStageStates(pool, extended.projectId, NOW))[0]
  assert.equal(extendedState.deadline_source, 'extension')
  assert.equal(extendedState.overdue, false)
  assert.equal((await loadStageStates(pool, late.projectId, NOW))[0].overdue, true)

  const lateResult = await act(late, 'leader', 1, 'submit')
  assert.equal(lateResult.penalty.applied, true)
  assert.equal(lateResult.penalty.percent, 5)
  const onTime = await act(extended, 'leader', 1, 'submit')
  assert.equal(onTime.penalty.applied, false)
  assert.equal(onTime.penalty.percent, 0)

  const stored = (
    await pool.query(
      `SELECT is_late, penalty_percent, deadline_at FROM stage_submissions WHERE project_id = $1`,
      [late.projectId],
    )
  ).rows[0]
  assert.equal(stored.is_late, true)
  assert.equal(Number(stored.penalty_percent), 5)
  assert.equal(stored.deadline_at.toISOString(), '2026-11-30T00:00:00.000Z')
})

test('a revision keeps the first penalty decision and every change is recorded', async () => {
  await configureStages({ deadlines: { 1: '2026-11-30T00:00:00Z' } })
  const fixture = await makeProject()
  await act(fixture, 'leader', 1, 'submit')

  await rejects(act(fixture, 'advisor', 1, 'request_revision'), 400, 'NOTE_REQUIRED')
  const revision = await act(fixture, 'advisor', 1, 'request_revision', {
    note: 'Please fix the abstract.',
  })
  assert.equal(revision.status, 'revision_needed')

  const later = new Date('2026-12-05T09:00:00Z')
  const resubmitted = await act(fixture, 'leader', 1, 'submit', { now: later })
  assert.equal(resubmitted.status, 'submitted')
  assert.equal(resubmitted.penalty.percent, 5)

  const { rows } = await pool.query(
    `SELECT sh.from_status, sh.to_status, sh.note, sh.created_at
    FROM status_history sh JOIN stage_submissions ss ON ss.id = sh.stage_submission_id
    WHERE ss.project_id = $1 ORDER BY sh.id`,
    [fixture.projectId],
  )
  assert.deepEqual(
    rows.map((row) => `${row.from_status}>${row.to_status}`),
    ['not_started>submitted', 'submitted>revision_needed', 'revision_needed>submitted'],
  )
  assert.equal(rows[1].note, 'Please fix the abstract.')
  assert(rows.every((row) => row.created_at instanceof Date))
})

test('forms can be edited until approved and an approved form is final', async () => {
  await configureStages()
  const fixture = await makeProject()
  await act(fixture, 'leader', 1, 'submit')
  const edited = await act(fixture, 'member', 1, 'save_draft')
  assert.equal(edited.status, 'submitted')
  await act(fixture, 'advisor', 1, 'approve')
  await rejects(act(fixture, 'member', 1, 'save_draft'), 409, 'INVALID_TRANSITION')
  await rejects(act(fixture, 'advisor', 1, 'approve'), 409, 'INVALID_TRANSITION')
})

test('approving a draft is not allowed', async () => {
  await configureStages()
  const fixture = await makeProject()
  await act(fixture, 'leader', 1, 'save_draft')
  await rejects(act(fixture, 'advisor', 1, 'approve'), 409, 'INVALID_TRANSITION')
})

test('the project is published only when the last form is approved', async () => {
  await configureStages()
  const fixture = await makeProject()
  for (let no = 1; no <= 5; no += 1) {
    await act(fixture, 'leader', no, 'submit')
    await act(fixture, 'advisor', no, 'approve')
    await completePeerReview(fixture, no)
    const project = (
      await pool.query('SELECT status, is_published FROM projects WHERE id = $1', [fixture.projectId])
    ).rows[0]
    assert.equal(project.is_published, no === 5)
    assert.equal(project.status, no === 5 ? 'published' : 'draft')
  }
})

test('forms that are not announced are skipped, so the announced form is open', async () => {
  await configureStages({ inactive: [1, 2, 3, 4] })
  const fixture = await makeProject()
  const states = await loadStageStates(pool, fixture.projectId, NOW)
  assert.equal(states[0].locked_reason, 'NOT_ANNOUNCED')
  assert.equal(states[4].locked, false)

  await rejects(act(fixture, 'leader', 1, 'submit'), 409, 'STAGE_NOT_AVAILABLE')
  await act(fixture, 'leader', 5, 'submit')
  await act(fixture, 'advisor', 5, 'approve')
  const project = (
    await pool.query('SELECT is_published FROM projects WHERE id = $1', [fixture.projectId])
  ).rows[0]
  assert.equal(project.is_published, true)
})

test('permission middleware enforces the role and project matrix', async () => {
  const fixture = await makeProject()
  const outsider = await makeUser('student', 'Outsider')
  const call = async (method, path, who) => {
    const response = await fetch(baseUrl + path, {
      method,
      headers: who ? { Authorization: `Bearer ${sign(who.id)}` } : {},
    })
    return response.status
  }
  const p = fixture.projectId

  assert.equal(await call('GET', `/projects/${p}/view`, null), 401)
  assert.equal(await call('GET', `/projects/${p}/view`, fixture.leader), 200)
  assert.equal(await call('GET', `/projects/${p}/view`, fixture.member), 200)
  assert.equal(await call('GET', `/projects/${p}/view`, outsider), 404)
  assert.equal(await call('GET', `/projects/${p}/view`, fixture.staff), 200)
  assert.equal(await call('GET', `/projects/${p}/view`, fixture.admin), 200)
  assert.equal(await call('GET', `/projects/999999999/view`, fixture.admin), 404)
  assert.equal(await call('GET', `/projects/abc/view`, fixture.admin), 400)

  assert.equal(await call('POST', `/projects/${p}/review`, fixture.advisor), 200)
  assert.equal(await call('POST', `/projects/${p}/review`, fixture.admin), 200)
  assert.equal(await call('POST', `/projects/${p}/review`, fixture.staff), 403)
  assert.equal(await call('POST', `/projects/${p}/review`, fixture.leader), 403)
  assert.equal(await call('POST', `/projects/${p}/review`, outsider), 404)

  assert.equal(await call('POST', `/projects/${p}/submit`, fixture.leader), 200)
  assert.equal(await call('POST', `/projects/${p}/submit`, fixture.member), 403)
  assert.equal(await call('POST', `/projects/${p}/submit`, fixture.advisor), 403)

  assert.equal(await call('POST', `/projects/${p}/deadlines`, fixture.admin), 200)
  assert.equal(await call('POST', `/projects/${p}/deadlines`, fixture.advisor), 403)

  assert.equal(await call('GET', '/staff-area', fixture.advisor), 200)
  assert.equal(await call('GET', '/staff-area', fixture.admin), 200)
  assert.equal(await call('GET', '/staff-area', fixture.leader), 403)
  assert.equal(await call('GET', '/staff-area', null), 401)
})
