import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import jwt from 'jsonwebtoken'
import { createApp } from '../src/app.js'

const JWT_SECRET = 'workflow-unit-secret'

function createWorkflowMockPool() {
  const state = {
    users: [
      { id: '1', student_staff_id: 'ADM-1', name: 'Admin', role: 'super_admin', study_program_id: null, email: 'admin@example.invalid', is_active: true },
      { id: '2', student_staff_id: 'ADV-1', name: 'Advisor One', role: 'staff', study_program_id: null, email: 'adv1@example.invalid', is_active: true },
      { id: '3', student_staff_id: 'STF-2', name: 'Other Staff', role: 'staff', study_program_id: null, email: 'stf2@example.invalid', is_active: true },
      { id: '4', student_staff_id: 'STU-1', name: 'Leader Student', role: 'student', study_program_id: '1', email: 'stu1@example.invalid', is_active: true },
      { id: '5', student_staff_id: 'STU-2', name: 'Member Student', role: 'student', study_program_id: '1', email: 'stu2@example.invalid', is_active: true },
      { id: '6', student_staff_id: 'STU-3', name: 'Outsider Student', role: 'student', study_program_id: '1', email: 'stu3@example.invalid', is_active: true },
      { id: '7', student_staff_id: 'STU-P2-1', name: 'Period 2 Leader', role: 'student', study_program_id: '1', email: 'stup21@example.invalid', is_active: true },
      { id: '8', student_staff_id: 'STU-P2-2', name: 'Period 2 Member', role: 'student', study_program_id: '1', email: 'stup22@example.invalid', is_active: true },
    ],
    periods: [
      { id: '1', academic_year: '2025/2026', is_active: true },
      { id: '2', academic_year: '2026/2027', is_active: true },
    ],
    studyPrograms: [{ id: '1', name: 'Informatika' }],
    categories: [{ id: '1', name: 'AI' }],
    projects: [
      {
        id: '10',
        title: 'Capstone Alpha',
        overview: 'Initial overview',
        team_name: 'Team Alpha',
        advisor_id: '2',
        period_id: '1',
        status: 'draft',
        is_published: false,
        thumbnail_url: null,
        youtube_url: null,
        form4_video_url: null,
        github_url: null,
        created_at: new Date().toISOString(),
      },
      {
        id: '20',
        title: 'Capstone Beta 2026',
        overview: 'Period 2 project',
        team_name: 'Team Beta',
        advisor_id: '2',
        period_id: '2',
        status: 'draft',
        is_published: false,
        thumbnail_url: null,
        youtube_url: null,
        form4_video_url: null,
        github_url: null,
        created_at: new Date().toISOString(),
      },
    ],
    projectMembers: [
      { id: '101', project_id: '10', user_id: '4', study_program_id: '1', is_leader: true },
      { id: '102', project_id: '10', user_id: '5', study_program_id: '1', is_leader: false },
      { id: '201', project_id: '20', user_id: '7', study_program_id: '1', is_leader: true },
      { id: '202', project_id: '20', user_id: '8', study_program_id: '1', is_leader: false },
    ],
    formStages: [
      { id: '1', stage_no: 1, name: 'Form 1', default_deadline: '2030-01-10T00:00:00.000Z', hard_deadline: '2030-01-17T00:00:00.000Z', is_active: true, late_penalty_percent: '5.00' },
      { id: '2', stage_no: 2, name: 'Form 2', default_deadline: '2020-01-10T00:00:00.000Z', hard_deadline: '2020-01-17T00:00:00.000Z', is_active: true, late_penalty_percent: '5.00' },
      { id: '3', stage_no: 3, name: 'Form 3', default_deadline: '2030-02-10T00:00:00.000Z', hard_deadline: '2030-02-17T00:00:00.000Z', is_active: true, late_penalty_percent: '5.00' },
      { id: '4', stage_no: 4, name: 'Form 4', default_deadline: '2030-03-10T00:00:00.000Z', hard_deadline: '2030-03-17T00:00:00.000Z', is_active: true, late_penalty_percent: '5.00' },
      { id: '5', stage_no: 5, name: 'Form 5', default_deadline: '2030-04-10T00:00:00.000Z', hard_deadline: '2030-04-17T00:00:00.000Z', is_active: true, late_penalty_percent: '5.00' },
    ],
    periodFormDeadlines: [],
    stageSubmissions: [],
    documents: [],
    extensions: [],
    statusHistory: [],
    comments: [],
    changeRequests: [],
    changeRequestItems: [],
    auditLogs: [],
    settings: {
      total_project_mb: 300,
      max_pdfs_per_form: 3,
      document_limits: {
        individual_report: { extensions: ['pdf'], max_mb: 20 },
        group_report: { extensions: ['pdf'], max_mb: 30 },
        defense_clearance: { extensions: ['pdf', 'jpg', 'png'], max_mb: 5 },
        turnitin_result: { extensions: ['pdf'], max_mb: 10 },
        validated_consultation_sheet: { extensions: ['pdf', 'jpg', 'png'], max_mb: 10 },
        chatgpt_zero_result: { extensions: ['pdf', 'png'], max_mb: 10 },
        ppt_defense: { extensions: ['pptx', 'pdf'], max_mb: 50 },
        poster: { extensions: ['pdf', 'png', 'jpg'], max_mb: 20 },
        installation_guide: { extensions: ['pdf'], max_mb: 20 },
        user_guide_manual: { extensions: ['pdf'], max_mb: 20 },
      },
    },
    questionnaires: [
      {
        id: '1',
        title: 'Peer Eval Dummy',
        description: 'Demo',
        criteria: [
          { key: 'contribution', label: 'Contribution', type: 'rating', min_score: 1, max_score: 5, required: true },
          { key: 'feedback', label: 'Feedback Essay', type: 'essay', required: false, max_length: 1000 },
        ],
        is_active: true,
        created_by: '1',
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
    ],
    peerResponses: [],
    seq: 500,
  }

  const nextId = () => String(++state.seq)

  function query(sql, params = []) {
    const q = sql.replace(/\s+/g, ' ').trim()

    if (q === 'BEGIN' || q === 'COMMIT' || q === 'ROLLBACK') {
      return Promise.resolve({ rows: [], rowCount: 0 })
    }

    if (q.includes('FROM users WHERE id = $1 AND is_active')) {
      const user = state.users.find((u) => u.id === String(params[0]) && u.is_active)
      return Promise.resolve({ rows: user ? [{ ...user }] : [], rowCount: user ? 1 : 0 })
    }

    if (q.includes('FROM form_stages fs LEFT JOIN projects p ON p.id = $1 LEFT JOIN period_form_deadlines pfd')) {
      const project = state.projects.find((p) => p.id === String(params[0]))
      const periodOverrides = project
        ? state.periodFormDeadlines.filter((r) => r.period_id === project.period_id)
        : []
      const rows =
        periodOverrides.length > 0
          ? periodOverrides
              .map((ov) => {
                const stage = state.formStages.find((s) => s.id === ov.stage_id)
                if (!stage) return null
                return {
                  id: stage.id,
                  stage_no: stage.stage_no,
                  name: ov.name || stage.name,
                  description: ov.description,
                  form_fields: ov.form_fields,
                  default_deadline: ov.deadline,
                  hard_deadline: ov.hard_deadline ?? null,
                  is_active: ov.is_active,
                  late_penalty_percent: ov.late_penalty_percent,
                  required_documents: ov.required_documents ?? null,
                }
              })
              .filter(Boolean)
              .sort((a, b) => a.stage_no - b.stage_no)
          : [...state.formStages]
              .filter((s) => s.stage_no <= 5)
              .sort((a, b) => a.stage_no - b.stage_no)
              .map((stage) => ({
                id: stage.id,
                stage_no: stage.stage_no,
                name: stage.name,
                description: null,
                form_fields: null,
                default_deadline: stage.default_deadline,
                hard_deadline: stage.hard_deadline ?? null,
                is_active: stage.is_active,
                late_penalty_percent: stage.late_penalty_percent,
                required_documents: null,
              }))
      return Promise.resolve({ rows, rowCount: rows.length })
    }

    if (q.startsWith('SELECT fs.id AS stage_id, fs.stage_no,')) {
      const periodId = String(params[0])
      const periodOverrides = state.periodFormDeadlines.filter((r) => r.period_id === periodId)
      const rows =
        periodOverrides.length > 0
          ? periodOverrides
              .map((ov) => {
                const stage = state.formStages.find((s) => s.id === ov.stage_id)
                if (!stage) return null
                return {
                  stage_id: stage.id,
                  stage_no: stage.stage_no,
                  name: ov.name || stage.name,
                  deadline: ov.deadline,
                  hard_deadline: ov.hard_deadline ?? null,
                  is_active: ov.is_active,
                  late_penalty_percent: ov.late_penalty_percent,
                  required_documents: ov.required_documents ?? null,
                  is_customized: true,
                }
              })
              .filter(Boolean)
              .sort((a, b) => a.stage_no - b.stage_no)
          : [...state.formStages]
              .filter((s) => s.stage_no <= 5)
              .sort((a, b) => a.stage_no - b.stage_no)
              .map((stage) => ({
                stage_id: stage.id,
                stage_no: stage.stage_no,
                name: stage.name,
                deadline: stage.default_deadline,
                hard_deadline: stage.hard_deadline ?? null,
                is_active: stage.is_active,
                late_penalty_percent: stage.late_penalty_percent,
                required_documents: null,
                is_customized: false,
              }))
      return Promise.resolve({ rows, rowCount: rows.length })
    }

    if (q.startsWith('SELECT COUNT(*) FROM period_form_deadlines WHERE period_id = $1')) {
      const count = state.periodFormDeadlines.filter((r) => r.period_id === String(params[0])).length
      return Promise.resolve({ rows: [{ count: String(count) }], rowCount: 1 })
    }

    if (q.includes('FROM form_stages WHERE stage_no <= 5')) {
      const rows = [...state.formStages]
        .filter((s) => s.stage_no <= 5)
        .sort((a, b) => a.stage_no - b.stage_no)
      return Promise.resolve({ rows, rowCount: rows.length })
    }

    if (q.includes('FROM form_stages WHERE stage_no = $1')) {
      const st = state.formStages.find((s) => s.stage_no === Number(params[0]))
      return Promise.resolve({ rows: st ? [{ ...st }] : [], rowCount: st ? 1 : 0 })
    }

    if (q.startsWith('INSERT INTO form_stages')) {
      const existing = state.formStages.find((s) => s.stage_no === Number(params[0]))
      if (existing) return Promise.resolve({ rows: [], rowCount: 0 })
      const row = {
        id: nextId(),
        stage_no: Number(params[0]),
        name: params[1],
        default_deadline: null,
        hard_deadline: null,
        is_active: false,
        late_penalty_percent: '5.00',
      }
      state.formStages.push(row)
      return Promise.resolve({ rows: [{ ...row }], rowCount: 1 })
    }

    if (q.startsWith('SELECT id, academic_year FROM periods WHERE id = $1') || q.startsWith('SELECT id FROM periods WHERE id = $1')) {
      const pe = state.periods.find((p) => p.id === String(params[0]))
      return Promise.resolve({ rows: pe ? [{ ...pe }] : [], rowCount: pe ? 1 : 0 })
    }

    if (q.startsWith("SELECT COUNT(*) FROM users u WHERE u.role = 'student'")) {
      const periodId = String(params[0])
      const term = String(params[1] || '').replace(/^%|%$/g, '').toLowerCase()
      const rows = state.users.filter((user) => {
        const assigned = state.projectMembers.some((member) => {
          const project = state.projects.find((item) => item.id === member.project_id)
          return (
            member.removed_at == null &&
            member.user_id === user.id &&
            project?.period_id === periodId
          )
        })
        return (
          user.role === 'student' &&
          user.is_active &&
          user.study_program_id != null &&
          !assigned &&
          (!term ||
            user.name.toLowerCase().includes(term) ||
            user.student_staff_id.toLowerCase().includes(term))
        )
      })
      return Promise.resolve({ rows: [{ count: String(rows.length) }], rowCount: 1 })
    }

    if (q.startsWith('SELECT u.id::text, u.student_staff_id, u.name, sp.name AS study_program FROM users u')) {
      const periodId = String(params[0])
      const term = String(params[1] || '').replace(/^%|%$/g, '').toLowerCase()
      const rows = state.users
        .filter((user) => {
          const assigned = state.projectMembers.some((member) => {
            const project = state.projects.find((item) => item.id === member.project_id)
            return (
              member.removed_at == null &&
              member.user_id === user.id &&
              project?.period_id === periodId
            )
          })
          return (
            user.role === 'student' &&
            user.is_active &&
            user.study_program_id != null &&
            !assigned &&
            (!term ||
              user.name.toLowerCase().includes(term) ||
              user.student_staff_id.toLowerCase().includes(term))
          )
        })
        .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
        .slice(Number(params[3]), Number(params[3]) + Number(params[2]))
        .map((user) => ({
          id: user.id,
          student_staff_id: user.student_staff_id,
          name: user.name,
          study_program: state.studyPrograms.find(
            (program) => program.id === user.study_program_id,
          )?.name,
        }))
      return Promise.resolve({ rows, rowCount: rows.length })
    }

    if (q.startsWith('SELECT id, study_program_id FROM users WHERE id = ANY($1::bigint[])')) {
      const ids = params[0].map(String)
      const rows = state.users
        .filter((user) => ids.includes(user.id) && user.role === 'student' && user.is_active)
        .sort((a, b) => a.id.localeCompare(b.id))
        .map(({ id, study_program_id }) => ({ id, study_program_id }))
      return Promise.resolve({ rows, rowCount: rows.length })
    }

    if (q.startsWith('SELECT id, period_id FROM projects WHERE id = $1 FOR UPDATE')) {
      const project = state.projects.find((item) => item.id === String(params[0]))
      return Promise.resolve({
        rows: project ? [{ id: project.id, period_id: project.period_id }] : [],
        rowCount: project ? 1 : 0,
      })
    }

    if (q.startsWith('SELECT pm.user_id, p.id AS project_id, p.team_name FROM project_members pm JOIN projects p')) {
      const periodId = String(params[0])
      const ids = params[1].map(String)
      const rows = state.projectMembers
        .filter((member) => {
          const project = state.projects.find((item) => item.id === member.project_id)
          return (
            member.removed_at == null &&
            ids.includes(member.user_id) &&
            project?.period_id === periodId
          )
        })
        .map((member) => {
          const project = state.projects.find((item) => item.id === member.project_id)
          return {
            user_id: member.user_id,
            project_id: project.id,
            team_name: project.team_name,
          }
        })
      return Promise.resolve({ rows, rowCount: rows.length })
    }

    if (q.startsWith('SELECT user_id, is_leader FROM project_members WHERE project_id = $1 AND removed_at IS NULL FOR UPDATE')) {
      const rows = state.projectMembers
        .filter(
          (member) =>
            member.project_id === String(params[0]) &&
            member.removed_at == null,
        )
        .map((member) => ({
          user_id: member.user_id,
          is_leader: member.is_leader,
        }))
      return Promise.resolve({ rows, rowCount: rows.length })
    }

    if (q.startsWith('UPDATE project_members SET removed_at = NOW(), is_leader = FALSE')) {
      const ids = params[1].map(String)
      const members = state.projectMembers.filter(
        (member) =>
          member.project_id === String(params[0]) &&
          ids.includes(member.user_id) &&
          member.removed_at == null,
      )
      for (const member of members) {
        member.removed_at = new Date()
        member.is_leader = false
      }
      return Promise.resolve({ rows: [], rowCount: members.length })
    }

    if (q.startsWith('UPDATE project_members SET is_leader = (user_id = $2) WHERE project_id = $1')) {
      const members = state.projectMembers.filter(
        (member) =>
          member.project_id === String(params[0]) &&
          member.removed_at == null,
      )
      for (const member of members) {
        member.is_leader = member.user_id === String(params[1])
      }
      return Promise.resolve({ rows: [], rowCount: members.length })
    }

    if (q.startsWith('INSERT INTO projects ( title, team_name, advisor_id, period_id, status, is_published')) {
      const row = {
        id: nextId(),
        title: params[0],
        team_name: params[1],
        advisor_id: params[2],
        period_id: String(params[3]),
        status: 'draft',
        is_published: false,
      }
      state.projects.push(row)
      return Promise.resolve({ rows: [{ ...row }], rowCount: 1 })
    }

    if (q.startsWith('INSERT INTO project_members ( project_id, user_id, study_program_id, is_leader')) {
      const row = {
        id: nextId(),
        project_id: String(params[0]),
        user_id: String(params[1]),
        study_program_id: String(params[2]),
        is_leader: params[3] === undefined ? false : params[3],
      }
      state.projectMembers.push(row)
      return Promise.resolve({ rows: [{ user_id: row.user_id, is_leader: row.is_leader }], rowCount: 1 })
    }

    if (q.startsWith('SELECT id, academic_year, is_active FROM periods ORDER BY')) {
      return Promise.resolve({ rows: [...state.periods].reverse(), rowCount: state.periods.length })
    }

    if (q.includes('FROM period_form_deadlines WHERE required_documents ? $1')) {
      const found = state.periodFormDeadlines.some(
        (r) =>
          Array.isArray(r.required_documents) &&
          r.required_documents.includes(String(params[0])),
      )
      return Promise.resolve({
        rows: found ? [{ '?column?': 1 }] : [],
        rowCount: found ? 1 : 0,
      })
    }

    if (q.startsWith('SELECT 1 FROM documents WHERE doc_type = $1')) {
      const found = state.documents.some((d) => d.doc_type === String(params[0]))
      return Promise.resolve({
        rows: found ? [{ '?column?': 1 }] : [],
        rowCount: found ? 1 : 0,
      })
    }

    if (q.startsWith('SELECT period_id, stage_id, name, description, form_fields, deadline,')) {
      return Promise.resolve({ rows: state.periodFormDeadlines, rowCount: state.periodFormDeadlines.length })
    }

    if (q.includes('WHERE period_id = ANY($1::bigint[])') && q.includes('period_form_deadlines')) {
      const ids = (params[0] || []).map(String)
      const rows = state.periodFormDeadlines.filter((r) => ids.includes(r.period_id))
      return Promise.resolve({ rows, rowCount: rows.length })
    }

    if (q.startsWith('SELECT stage_id, name, description, form_fields, deadline,') && q.includes('FROM period_form_deadlines WHERE period_id = $1 FOR UPDATE')) {
      const rows = state.periodFormDeadlines.filter((r) => r.period_id === String(params[0]))
      return Promise.resolve({ rows, rowCount: rows.length })
    }

    if (q.startsWith('SELECT name, description, form_fields, deadline,') && q.includes('FROM period_form_deadlines WHERE period_id = $1 AND stage_id = $2')) {
      const row = state.periodFormDeadlines.find(
        (r) => r.period_id === String(params[0]) && r.stage_id === String(params[1]),
      )
      return Promise.resolve({ rows: row ? [{ ...row }] : [], rowCount: row ? 1 : 0 })
    }

    if (q.includes('FROM period_form_deadlines pfd JOIN form_stages fs ON fs.id = pfd.stage_id WHERE pfd.period_id = $1')) {
      const rows = state.periodFormDeadlines
        .filter((r) => r.period_id === String(params[0]))
        .map((r) => {
          const st = state.formStages.find((s) => s.id === r.stage_id)
          return {
            stage_id: r.stage_id,
            stage_no: st?.stage_no,
            name: r.name || st?.name,
            description: r.description,
            form_fields: r.form_fields,
          }
        })
      return Promise.resolve({ rows, rowCount: rows.length })
    }

    if (q.includes('FROM stage_submissions ss JOIN projects p ON p.id = ss.project_id WHERE p.period_id = $1 AND ss.stage_id = $2')) {
      const found = state.stageSubmissions.some((ss) => {
        const proj = state.projects.find((p) => p.id === ss.project_id)
        return proj && proj.period_id === String(params[0]) && ss.stage_id === String(params[1])
      })
      return Promise.resolve({ rows: found ? [{ '?column?': 1 }] : [], rowCount: found ? 1 : 0 })
    }

    if (q.startsWith('DELETE FROM period_form_deadlines WHERE period_id = $1 AND stage_id = $2')) {
      const idx = state.periodFormDeadlines.findIndex(
        (r) => r.period_id === String(params[0]) && r.stage_id === String(params[1]),
      )
      if (idx >= 0) state.periodFormDeadlines.splice(idx, 1)
      return Promise.resolve({ rows: [], rowCount: idx >= 0 ? 1 : 0 })
    }

    if (q.startsWith('INSERT INTO period_form_deadlines')) {
      let periodId
      let stageId
      let name
      let description
      let formFieldsJson
      let deadline
      let hardDeadline
      let isActive
      let penalty
      let reqDocsJson
      if (params.length === 7) {
        [
          periodId,
          stageId,
          name,
          description,
          formFieldsJson,
          penalty,
          reqDocsJson,
        ] = params
        deadline = null
        hardDeadline = null
        isActive = true
      } else {
        [
          periodId,
          stageId,
          name,
          description,
          formFieldsJson,
          deadline,
          hardDeadline,
          isActive,
          penalty,
          reqDocsJson,
        ] = params
      }
      const formFields =
        typeof formFieldsJson === 'string'
          ? JSON.parse(formFieldsJson)
          : formFieldsJson
      const reqDocs = typeof reqDocsJson === 'string' ? JSON.parse(reqDocsJson) : reqDocsJson
      const existing = state.periodFormDeadlines.find(
        (r) => r.period_id === String(periodId) && r.stage_id === String(stageId),
      )
      if (existing) {
        if (!q.includes('DO NOTHING')) {
          existing.name = name
          existing.description = description
          existing.form_fields = formFields
          existing.deadline = deadline
          existing.hard_deadline = hardDeadline
          existing.is_active = isActive
          existing.late_penalty_percent = String(penalty)
          existing.required_documents = reqDocs
        }
        return Promise.resolve({ rows: [{ ...existing }], rowCount: 1 })
      }
      const row = {
        id: nextId(),
        period_id: String(periodId),
        stage_id: String(stageId),
        name,
        description,
        form_fields: formFields,
        deadline,
        hard_deadline: hardDeadline,
        is_active: isActive,
        late_penalty_percent: String(penalty),
        required_documents: reqDocs,
      }
      state.periodFormDeadlines.push(row)
      return Promise.resolve({ rows: [{ ...row }], rowCount: 1 })
    }

    if (q.includes('FROM form_stages ORDER BY stage_no')) {
      return Promise.resolve({
        rows: [...state.formStages].sort((a, b) => a.stage_no - b.stage_no),
        rowCount: state.formStages.length,
      })
    }

    if (q.includes('FROM form_stages WHERE id = $1')) {
      const stage = state.formStages.find((s) => s.id === String(params[0]))
      return Promise.resolve({ rows: stage ? [{ ...stage }] : [], rowCount: stage ? 1 : 0 })
    }

    if (q.startsWith('UPDATE form_stages SET')) {
      const id = String(params[params.length - 1])
      const stage = state.formStages.find((s) => s.id === id)
      if (!stage) return Promise.resolve({ rows: [], rowCount: 0 })
      const setMatch = q.match(/SET (.+) WHERE id =/)
      const assignments = setMatch[1].split(',').map((part) => part.trim())
      assignments.forEach((assign, idx) => {
        const col = assign.split('=')[0].trim()
        stage[col] = col === 'late_penalty_percent' ? String(params[idx]) : params[idx]
      })
      return Promise.resolve({ rows: [{ ...stage }], rowCount: 1 })
    }

    if (q.includes('FROM project_members pm JOIN projects p ON p.id = pm.project_id') && q.includes('WHERE pm.user_id = $1')) {
      const pm = state.projectMembers.find(
        (m) => m.user_id === String(params[0]) && m.removed_at == null,
      )
      if (!pm) return Promise.resolve({ rows: [], rowCount: 0 })
      return Promise.resolve({
        rows: [{
          member_id: pm.id,
          is_leader: pm.is_leader,
          project_id: pm.project_id,
          period_is_active: state.periods.find(
            (period) =>
              period.id ===
              state.projects.find((project) => project.id === pm.project_id)
                ?.period_id,
          )?.is_active,
        }],
        rowCount: 1,
      })
    }

    if (q.includes('FROM projects p JOIN periods pe ON pe.id = p.period_id LEFT JOIN users a ON a.id = p.advisor_id WHERE p.id = $1')) {
      const p = state.projects.find((item) => item.id === String(params[0]))
      if (!p) return Promise.resolve({ rows: [], rowCount: 0 })
      const pe = state.periods.find((item) => item.id === p.period_id) || state.periods[0]
      const a = state.users.find((u) => u.id === p.advisor_id)
      const members = state.projectMembers
        .filter((m) => m.project_id === p.id && m.removed_at == null)
        .map((m) => {
          const u = state.users.find((usr) => usr.id === m.user_id)
          return {
            member_id: m.id,
            user_id: u.id,
            student_staff_id: u.student_staff_id,
            name: u.name,
            is_leader: m.is_leader,
            study_program: { id: '1', name: 'Informatika' },
          }
        })
      return Promise.resolve({
        rows: [{
          ...p,
          period: { id: pe.id, academic_year: pe.academic_year },
          advisor: a ? { id: a.id, name: a.name, student_staff_id: a.student_staff_id, is_active: a.is_active } : null,
          categories: [{ id: '1', name: 'AI' }],
          members,
        }],
        rowCount: 1,
      })
    }

    if (q.startsWith('SELECT id FROM projects WHERE id = $1')) {
      const p = state.projects.find((item) => item.id === String(params[0]))
      return Promise.resolve({ rows: p ? [{ id: p.id }] : [], rowCount: p ? 1 : 0 })
    }

    if (q.includes('FROM projects p LEFT JOIN project_members pm ON pm.project_id = p.id')) {
      const p = state.projects.find((item) => item.id === String(params[0]))
      if (!p) return Promise.resolve({ rows: [], rowCount: 0 })
      const pm = state.projectMembers.find(
        (m) =>
          m.project_id === p.id &&
          m.user_id === String(params[1]) &&
          m.removed_at == null,
      )
      return Promise.resolve({
        rows: [{
          id: p.id,
          advisor_id: p.advisor_id,
          status: p.status,
          is_published: p.is_published,
          member_id: pm ? pm.id : null,
          is_leader: pm ? pm.is_leader : null,
        }],
        rowCount: 1,
      })
    }

    if (q.endsWith('FROM stage_submissions WHERE project_id = $1')) {
      const rows = state.stageSubmissions.filter((s) => s.project_id === String(params[0]))
      return Promise.resolve({ rows, rowCount: rows.length })
    }

    if (q.startsWith('SELECT ss.submitted_at FROM stage_submissions ss JOIN form_stages fs ON fs.id = ss.stage_id')) {
      const stage = state.formStages.find((item) => item.stage_no === Number(params[1]))
      const submission = state.stageSubmissions.find(
        (item) =>
          item.project_id === String(params[0]) &&
          item.stage_id === String(stage?.id),
      )
      return Promise.resolve({
        rows: submission ? [{ submitted_at: submission.submitted_at }] : [],
        rowCount: submission ? 1 : 0,
      })
    }

    if (q.startsWith('SELECT ss.status, ss.submitted_at FROM form_stages fs LEFT JOIN stage_submissions ss')) {
      const stage = state.formStages.find((item) => item.stage_no === Number(params[1]))
      const submission = state.stageSubmissions.find(
        (item) =>
          item.project_id === String(params[0]) &&
          item.stage_id === String(stage?.id),
      )
      return Promise.resolve({
        rows: [{ status: submission?.status || null, submitted_at: submission?.submitted_at || null }],
        rowCount: 1,
      })
    }

    if (q.includes('FROM stage_submissions ss LEFT JOIN users r')) {
      const rows = state.stageSubmissions
        .filter((s) => s.project_id === String(params[0]))
        .map((s) => {
          const rev = state.users.find((u) => u.id === s.reviewed_by)
          return { ...s, reviewed_by_name: rev?.name || null }
        })
      return Promise.resolve({ rows, rowCount: rows.length })
    }

    if (q.includes('FROM deadline_extensions WHERE project_id = $1 AND stage_id = $2')) {
      const rows = state.extensions.filter(
        (e) => e.project_id === String(params[0]) && e.stage_id === String(params[1]),
      )
      return Promise.resolve({ rows, rowCount: rows.length })
    }

    if (q.includes('FROM deadline_extensions WHERE project_id = $1')) {
      const rows = state.extensions.filter((e) => e.project_id === String(params[0]))
      return Promise.resolve({ rows, rowCount: rows.length })
    }

    if (q.includes('FROM deadline_extensions de LEFT JOIN users u')) {
      const rows = state.extensions
        .filter((e) => e.project_id === String(params[0]))
        .map((e) => ({
          ...e,
          granted_by_name: state.users.find((u) => u.id === e.granted_by)?.name || null,
        }))
      return Promise.resolve({ rows, rowCount: rows.length })
    }

    if (q.startsWith('INSERT INTO stage_submissions')) {
      const existing = state.stageSubmissions.find(
        (s) => s.project_id === String(params[0]) && s.stage_id === String(params[1]),
      )
      if (!existing) {
        state.stageSubmissions.push({
          id: nextId(),
          project_id: String(params[0]),
          stage_id: String(params[1]),
          status: params[2],
          data: {},
          submitted_at: null,
          reviewed_by: null,
          reviewed_at: null,
          approved_at: null,
          deadline_at: null,
          is_late: false,
          penalty_percent: 0,
          created_at: new Date(),
          updated_at: new Date(),
        })
      }
      return Promise.resolve({ rows: [], rowCount: existing ? 0 : 1 })
    }

    if (q.startsWith('SELECT id, status, submitted_at FROM stage_submissions WHERE project_id = $1 AND stage_id = $2') ||
        q.startsWith('SELECT id, status FROM stage_submissions WHERE project_id = $1 AND stage_id = $2')) {
      const sub = state.stageSubmissions.find(
        (s) => s.project_id === String(params[0]) && s.stage_id === String(params[1]),
      )
      return Promise.resolve({ rows: sub ? [{ ...sub }] : [], rowCount: sub ? 1 : 0 })
    }

    if (q.startsWith('SELECT ss.id, ss.project_id, fs.stage_no FROM stage_submissions ss JOIN form_stages fs ON fs.id = ss.stage_id WHERE ss.id = $1')) {
      const sub = state.stageSubmissions.find((s) => s.id === String(params[0]))
      if (!sub) return Promise.resolve({ rows: [], rowCount: 0 })
      const stage = state.formStages.find((st) => st.id === sub.stage_id)
      return Promise.resolve({
        rows: [{ id: sub.id, project_id: sub.project_id, stage_no: stage.stage_no }],
        rowCount: 1,
      })
    }

    if (q.startsWith('UPDATE stage_submissions SET status = $1')) {
      const id = String(params[params.length - 1])
      const sub = state.stageSubmissions.find((s) => s.id === id)
      if (!sub) return Promise.resolve({ rows: [], rowCount: 0 })
      const setPart = q.match(/SET (.+) WHERE id =/)[1]
      setPart.split(',').forEach((part, idx) => {
        const col = part.split('=')[0].trim()
        if (params[idx] !== undefined && !part.includes('NOW()')) sub[col] = params[idx]
      })
      return Promise.resolve({ rows: [{ ...sub }], rowCount: 1 })
    }

    if (q.startsWith('UPDATE stage_submissions ss SET data =')) {
      const stage = state.formStages.find((fs) => fs.stage_no === Number(params[2]))
      const sub = state.stageSubmissions.find(
        (s) => s.project_id === String(params[1]) && s.stage_id === stage.id,
      )
      if (sub) {
        sub.data = { ...(sub.data || {}), ...JSON.parse(params[0]) }
      }
      return Promise.resolve({ rows: [], rowCount: sub ? 1 : 0 })
    }

    if (q.startsWith('UPDATE projects SET')) {
      const id = String(params[params.length - 1])
      const p = state.projects.find((item) => item.id === id)
      if (!p) return Promise.resolve({ rows: [], rowCount: 0 })
      const setPart = q.match(/SET (.+) WHERE id =/)[1]
      setPart.split(',').forEach((part, idx) => {
        const col = part.split('=')[0].trim()
        p[col] = params[idx]
      })
      return Promise.resolve({ rows: [{ ...p }], rowCount: 1 })
    }

    if (q.startsWith('INSERT INTO status_history')) {
      const history = {
        id: nextId(),
        stage_submission_id: String(params[0]),
        from_status: params[1],
        to_status: params[2],
        changed_by: String(params[3]),
        note: params[4] || null,
        created_at: params[5] || new Date(),
      }
      state.statusHistory.push(history)
      return Promise.resolve({
        rows: q.includes('RETURNING id') ? [{ id: history.id }] : [],
        rowCount: 1,
      })
    }

    if (q.startsWith('SELECT value FROM system_settings WHERE id = 1')) {
      return Promise.resolve({ rows: [{ value: state.settings }], rowCount: 1 })
    }

    if (q.startsWith('UPDATE system_settings SET value = $1')) {
      state.settings = typeof params[0] === 'string' ? JSON.parse(params[0]) : params[0]
      return Promise.resolve({
        rows: [{ updated_at: new Date().toISOString() }],
        rowCount: 1,
      })
    }

    if (q.startsWith("SELECT COUNT(*) FROM documents WHERE stage_submission_id = $1 AND status = 'active'")) {
      const excluded = Array.isArray(params[1]) ? params[1] : []
      const count = state.documents.filter(
        (d) =>
          d.stage_submission_id === String(params[0]) &&
          d.status === 'active' &&
          !excluded.includes(d.doc_type),
      ).length
      return Promise.resolve({ rows: [{ count: String(count) }], rowCount: 1 })
    }

    if (q.startsWith('SELECT COALESCE(SUM(d.size_bytes), 0) AS total_bytes FROM documents d')) {
      const subIds = state.stageSubmissions
        .filter((s) => s.project_id === String(params[0]))
        .map((s) => s.id)
      const total = state.documents
        .filter((d) => subIds.includes(d.stage_submission_id) && d.status === 'active')
        .reduce((sum, d) => sum + Number(d.size_bytes || 0), 0)
      return Promise.resolve({ rows: [{ total_bytes: String(total) }], rowCount: 1 })
    }

    if (q.startsWith('SELECT COALESCE(MAX(version), 0) AS max_version FROM documents')) {
      const versions = state.documents
        .filter(
          (d) =>
            d.stage_submission_id === String(params[0]) && d.doc_type === params[1] && d.member_id === (params[2] == null ? null : String(params[2])),
        )
        .map((d) => d.version)
      return Promise.resolve({
        rows: [{ max_version: versions.length ? Math.max(...versions) : 0 }],
        rowCount: 1,
      })
    }

    if (q.startsWith('SELECT id, size_bytes, doc_type, member_id FROM documents WHERE id = $1 AND stage_submission_id = $2')) {
      const doc = state.documents.find(
        (d) =>
          d.id === String(params[0]) &&
          d.stage_submission_id === String(params[1]) &&
          d.status === 'active',
      )
      return Promise.resolve({ rows: doc ? [{ ...doc }] : [], rowCount: doc ? 1 : 0 })
    }

    if (q.startsWith('SELECT id FROM documents WHERE stage_submission_id = $1 AND doc_type = $2')) {
      const doc = state.documents.find((d) => d.stage_submission_id === String(params[0]) && d.doc_type === params[1] && d.status === 'active' && d.member_id === (params[2] == null ? null : String(params[2])))
      return Promise.resolve({ rows: doc ? [{ id: doc.id }] : [], rowCount: doc ? 1 : 0 })
    }

    if (q.startsWith("UPDATE documents SET status = 'archived' WHERE id = $1")) {
      const doc = state.documents.find((d) => d.id === String(params[0]))
      if (doc) doc.status = 'archived'
      return Promise.resolve({ rows: [], rowCount: doc ? 1 : 0 })
    }

    if (q.startsWith('INSERT INTO documents')) {
      const row = {
        id: nextId(),
        stage_submission_id: String(params[0]),
        member_id: params[1],
        doc_type: params[2],
        file_path: params[3],
        original_name: params[4],
        size_bytes: params[5],
        mime_type: 'application/pdf',
        sha256: params[6],
        scan_status: 'pending',
        version: params[7],
        status: 'active',
        uploaded_by: String(params[8]),
        created_at: new Date(),
      }
      state.documents.push(row)
      return Promise.resolve({ rows: [{ ...row }], rowCount: 1 })
    }

    if (q.includes('FROM documents d JOIN stage_submissions ss ON ss.id = d.stage_submission_id WHERE d.id = $1')) {
      const doc = state.documents.find((d) => d.id === String(params[0]))
      if (!doc) return Promise.resolve({ rows: [], rowCount: 0 })
      const sub = state.stageSubmissions.find((s) => s.id === doc.stage_submission_id)
      return Promise.resolve({
        rows: [{ ...doc, project_id: sub.project_id }],
        rowCount: 1,
      })
    }

    if (q.includes('FROM documents d JOIN stage_submissions ss ON ss.id = d.stage_submission_id LEFT JOIN users u')) {
      const subIds = state.stageSubmissions
        .filter((s) => s.project_id === String(params[0]))
        .map((s) => s.id)
      const rows = state.documents
        .filter((d) => subIds.includes(d.stage_submission_id))
        .map((d) => ({
          ...d,
          uploaded_by_name: state.users.find((u) => u.id === d.uploaded_by)?.name || null,
        }))
      return Promise.resolve({ rows, rowCount: rows.length })
    }

    if (q.includes('FROM status_history sh JOIN stage_submissions ss')) {
      const subIds = state.stageSubmissions
        .filter((s) => s.project_id === String(params[0]))
        .map((s) => s.id)
      const rows = state.statusHistory
        .filter((h) => subIds.includes(h.stage_submission_id))
        .map((h) => {
          const sub = state.stageSubmissions.find((s) => s.id === h.stage_submission_id)
          const st = state.formStages.find((f) => f.id === sub.stage_id)
          return {
            ...h,
            stage_no: st.stage_no,
            changed_by_name: state.users.find((u) => u.id === h.changed_by)?.name || null,
          }
        })
      return Promise.resolve({ rows, rowCount: rows.length })
    }

    if (q.includes('FROM comments c JOIN users u')) {
      const rows = state.comments
        .filter((c) => c.project_id === String(params[0]))
        .map((c) => {
          const u = state.users.find((usr) => usr.id === c.user_id)
          return { ...c, author_name: u.name, author_role: u.role }
        })
      return Promise.resolve({ rows, rowCount: rows.length })
    }

    if (q.startsWith('INSERT INTO comments (')) {
      const columns = q.slice(0, q.indexOf(') VALUES'))
      const withStage = columns.includes('stage_submission_id')
      const withHistory = columns.includes('status_history_id')
      const bodyIndex = withStage ? 3 : 2
      const historyIndex = withHistory ? bodyIndex + 1 : null
      const attachmentIndex = historyIndex === null ? bodyIndex + 1 : historyIndex + 1
      const row = {
        id: nextId(),
        project_id: String(params[0]),
        stage_submission_id: withStage ? String(params[1]) : null,
        user_id: String(params[withStage ? 2 : 1]),
        body: params[bodyIndex],
        status_history_id: withHistory ? String(params[historyIndex]) : null,
        is_hidden: false,
        created_at: new Date(),
        attachment_path: params[attachmentIndex] || null,
        attachment_original_name: params[attachmentIndex + 1] || null,
        attachment_mime_type: params[attachmentIndex + 2] || null,
        attachment_size_bytes: params[attachmentIndex + 3] || null,
        attachment_sha256: params[attachmentIndex + 4] || null,
      }
      state.comments.push(row)
      return Promise.resolve({ rows: [row], rowCount: 1 })
    }

    if (q.startsWith('SELECT id, project_id, attachment_path')) {
      const comment = state.comments.find((item) => item.id === String(params[0]))
      return Promise.resolve({ rows: comment ? [{ ...comment }] : [], rowCount: comment ? 1 : 0 })
    }

    if (q.includes('FROM change_requests cr JOIN users req')) {
      const rows = state.changeRequests
        .filter((cr) => cr.project_id === String(params[0]))
        .map((cr) => ({
          ...cr,
          requested_by_name: state.users.find((u) => u.id === cr.requested_by)?.name || null,
          reviewed_by_name: state.users.find((u) => u.id === cr.reviewed_by)?.name || null,
        }))
      return Promise.resolve({ rows, rowCount: rows.length })
    }

    if (q.startsWith('SELECT COUNT(*) FROM projects p')) {
      return Promise.resolve({ rows: [{ count: String(state.projects.length) }], rowCount: 1 })
    }

    if (q.includes('FROM projects p JOIN periods pe ON pe.id = p.period_id LEFT JOIN users a ON a.id = p.advisor_id') && q.includes('LIMIT')) {
      const rows = state.projects.map((p) => {
        const pe = state.periods.find((item) => item.id === p.period_id) || state.periods[0]
        const a = state.users.find((u) => u.id === p.advisor_id)
        return {
          ...p,
          period: { id: pe.id, academic_year: pe.academic_year },
          advisor: a ? { id: a.id, name: a.name, is_active: a.is_active } : null,
          members: state.projectMembers
            .filter((m) => m.project_id === p.id)
            .map((m) => ({
              id: m.user_id,
              name: state.users.find((u) => u.id === m.user_id).name,
              is_leader: m.is_leader,
            })),
        }
      })
      return Promise.resolve({ rows, rowCount: rows.length })
    }

    if (q.includes('WHERE project_id = ANY($1::bigint[])') && q.includes('stage_submissions')) {
      return Promise.resolve({ rows: state.stageSubmissions, rowCount: state.stageSubmissions.length })
    }

    if (q.includes('WHERE project_id = ANY($1::bigint[])') && q.includes('deadline_extensions')) {
      return Promise.resolve({ rows: state.extensions, rowCount: state.extensions.length })
    }

    if (q.includes('FROM form_stages fs JOIN projects p ON p.id = $1 LEFT JOIN period_form_deadlines pfd')) {
      const project = state.projects.find((p) => p.id === String(params[0]))
      const stage = state.formStages.find((s) => s.stage_no === Number(params[1]))
      if (!project || !stage) return Promise.resolve({ rows: [], rowCount: 0 })
      const periodOverrides = state.periodFormDeadlines.filter(
        (r) => r.period_id === project.period_id,
      )
      const ov = periodOverrides.find((r) => r.stage_id === stage.id)
      if (periodOverrides.length > 0 && !ov) {
        return Promise.resolve({ rows: [], rowCount: 0 })
      }
      if (periodOverrides.length === 0 && stage.stage_no > 5) {
        return Promise.resolve({ rows: [], rowCount: 0 })
      }
      return Promise.resolve({
        rows: [{
          id: stage.id,
          stage_no: stage.stage_no,
          default_deadline: ov ? ov.deadline : stage.default_deadline,
          default_hard_deadline: ov ? ov.hard_deadline : stage.hard_deadline,
        }],
        rowCount: 1,
      })
    }

    if (q.startsWith('INSERT INTO deadline_extensions')) {
      const row = {
        id: nextId(),
        project_id: String(params[0]),
        stage_id: String(params[1]),
        new_deadline: params[2],
        new_hard_deadline: params[3],
        reason: params[4],
        granted_by: String(params[5]),
        created_at: new Date(),
      }
      state.extensions.push(row)
      return Promise.resolve({ rows: [row], rowCount: 1 })
    }

    if (q.startsWith('SELECT id, status, is_published FROM projects WHERE id = $1')) {
      const p = state.projects.find((item) => item.id === String(params[0]))
      return Promise.resolve({ rows: p ? [{ id: p.id, status: p.status, is_published: p.is_published }] : [], rowCount: p ? 1 : 0 })
    }

    if (q.includes('ORDER BY fs.stage_no DESC, ss.id DESC LIMIT 1 FOR UPDATE OF ss')) {
      const subs = state.stageSubmissions.filter((s) => s.project_id === String(params[0]))
      if (!subs.length) return Promise.resolve({ rows: [], rowCount: 0 })
      const sorted = [...subs].sort((a, b) => Number(b.stage_id) - Number(a.stage_id))
      return Promise.resolve({ rows: [{ id: sorted[0].id, status: sorted[0].status }], rowCount: 1 })
    }

    if (q.startsWith('SELECT 1 FROM change_requests WHERE project_id = $1 AND status = \'pending\'')) {
      const found = state.changeRequests.some(
        (cr) => cr.project_id === String(params[0]) && cr.status === 'pending',
      )
      return Promise.resolve({ rows: found ? [{ '?column?': 1 }] : [], rowCount: found ? 1 : 0 })
    }

    if (q.startsWith('INSERT INTO change_requests')) {
      const row = {
        id: nextId(),
        project_id: String(params[0]),
        requested_by: String(params[1]),
        reason: params[2],
        status: 'pending',
        reviewed_by: null,
        review_note: null,
        reviewed_at: null,
        created_at: new Date(),
      }
      state.changeRequests.push(row)
      return Promise.resolve({ rows: [row], rowCount: 1 })
    }

    if (q.startsWith('SELECT id, project_id, reason, status FROM change_requests WHERE id = $1')) {
      const cr = state.changeRequests.find((item) => item.id === String(params[0]))
      return Promise.resolve({ rows: cr ? [{ ...cr }] : [], rowCount: cr ? 1 : 0 })
    }

    if (q.startsWith('UPDATE change_requests SET status = $1')) {
      const cr = state.changeRequests.find((item) => item.id === String(params[3]))
      if (cr) {
        cr.status = params[0]
        cr.reviewed_by = String(params[1])
        cr.review_note = params[2]
        cr.reviewed_at = new Date()
      }
      return Promise.resolve({ rows: cr ? [{ ...cr }] : [], rowCount: cr ? 1 : 0 })
    }

    if (
      q ===
      'SELECT * FROM peer_review_questionnaires WHERE id = $1 AND is_active = TRUE'
    ) {
      const item = state.questionnaires.find(
        (questionnaire) =>
          questionnaire.id === String(params[0]) && questionnaire.is_active,
      )
      return Promise.resolve({ rows: item ? [item] : [], rowCount: item ? 1 : 0 })
    }

    if (q.includes('FROM peer_review_questionnaires WHERE is_active = TRUE')) {
      const active = state.questionnaires.find((item) => item.is_active)
      return Promise.resolve({ rows: active ? [active] : [], rowCount: active ? 1 : 0 })
    }

    if (q === 'SELECT user_id FROM project_members WHERE project_id = $1 AND removed_at IS NULL') {
      const rows = state.projectMembers
        .filter(
          (member) =>
            member.project_id === String(params[0]) &&
            member.removed_at == null,
        )
        .map((member) => ({ user_id: member.user_id }))
      return Promise.resolve({ rows, rowCount: rows.length })
    }

    if (
      q.startsWith(
        'SELECT stage_no, reviewer_id, reviewed_user_id FROM peer_review_responses WHERE questionnaire_id = $1 AND project_id = $2 AND updated_at >= $3',
      )
    ) {
      const rows = state.peerResponses.filter(
        (response) =>
          response.questionnaire_id === String(params[0]) &&
          response.project_id === String(params[1]) &&
          new Date(response.updated_at) >= new Date(params[2]),
      )
      return Promise.resolve({ rows, rowCount: rows.length })
    }

    if (q.includes('FROM peer_review_questionnaires ORDER BY')) {
      return Promise.resolve({ rows: state.questionnaires, rowCount: state.questionnaires.length })
    }

    if (q.startsWith('SELECT id, title, description, criteria, is_active FROM peer_review_questionnaires WHERE id = $1')) {
      const item = state.questionnaires.find((qn) => qn.id === String(params[0]))
      return Promise.resolve({ rows: item ? [{ ...item }] : [], rowCount: item ? 1 : 0 })
    }

    if (q.startsWith('UPDATE peer_review_questionnaires SET is_active = FALSE')) {
      state.questionnaires.forEach((item) => {
        if (!q.includes('WHERE id <> $1') || item.id !== String(params[0])) {
          item.is_active = false
        }
      })
      return Promise.resolve({ rows: [], rowCount: 1 })
    }

    if (q.startsWith('UPDATE peer_review_questionnaires SET')) {
      const id = String(params[params.length - 1])
      const item = state.questionnaires.find((qn) => qn.id === id)
      if (!item) return Promise.resolve({ rows: [], rowCount: 0 })
      const setPart = q.match(/SET (.+) WHERE id =/)[1]
      let pIdx = 0
      setPart.split(',').forEach((part) => {
        const col = part.split('=')[0].trim()
        if (part.includes('NOW()')) {
          item[col] = new Date()
        } else {
          item[col] = col === 'criteria' ? JSON.parse(params[pIdx]) : params[pIdx]
          pIdx += 1
        }
      })
      return Promise.resolve({ rows: [{ ...item }], rowCount: 1 })
    }

    if (q.startsWith('INSERT INTO peer_review_questionnaires')) {
      const row = {
        id: nextId(),
        title: params[0],
        description: params[1],
        criteria: JSON.parse(params[2]),
        is_active: params[3],
        created_by: String(params[4]),
        created_at: new Date(),
        updated_at: new Date(),
      }
      state.questionnaires.push(row)
      return Promise.resolve({ rows: [row], rowCount: 1 })
    }

    if (
      q.includes(
        'FROM project_members pm JOIN users u ON u.id = pm.user_id WHERE pm.project_id = $1',
      ) &&
      q.includes('u.id <> $2')
    ) {
      const rows = state.projectMembers
        .filter((m) =>
          m.project_id === String(params[0]) &&
          m.removed_at == null &&
          m.user_id !== String(params[1]),
        )
        .map((m) => {
          const u = state.users.find((usr) => usr.id === m.user_id)
          return { id: u.id, student_staff_id: u.student_staff_id, name: u.name, is_leader: m.is_leader }
        })
      return Promise.resolve({ rows, rowCount: rows.length })
    }

    if (q.includes('FROM project_members pm JOIN users u ON u.id = pm.user_id WHERE pm.project_id = $1')) {
      const rows = state.projectMembers
        .filter(
          (m) => m.project_id === String(params[0]) && m.removed_at == null,
        )
        .map((m) => {
          const u = state.users.find((usr) => usr.id === m.user_id)
          return { id: u.id, student_staff_id: u.student_staff_id, name: u.name, is_leader: m.is_leader }
        })
      return Promise.resolve({ rows, rowCount: rows.length })
    }

    if (q.startsWith('SELECT 1 FROM project_members WHERE project_id = $1 AND user_id = $2')) {
      const exists = state.projectMembers.some(
        (m) =>
          m.project_id === String(params[0]) &&
          m.user_id === String(params[1]) &&
          m.removed_at == null,
      )
      return Promise.resolve({ rows: exists ? [{ '?column?': 1 }] : [], rowCount: exists ? 1 : 0 })
    }

    if (q.startsWith('SELECT id FROM peer_review_responses WHERE questionnaire_id = $1')) {
      const existing = state.peerResponses.find(
        (response) =>
          response.questionnaire_id === String(params[0]) &&
          response.project_id === String(params[1]) &&
          response.stage_no === Number(params[2]) &&
          response.reviewer_id === String(params[3]) &&
          response.reviewed_user_id === String(params[4]) &&
          new Date(response.updated_at) >= new Date(params[5]),
      )
      return Promise.resolve({
        rows: existing ? [{ id: existing.id }] : [],
        rowCount: existing ? 1 : 0,
      })
    }

    if (q.startsWith('SELECT id, stage_no, reviewed_user_id, scores, answers, comments, created_at, updated_at FROM peer_review_responses')) {
      const rows = state.peerResponses.filter(
        (r) =>
          r.questionnaire_id === String(params[0]) &&
          r.project_id === String(params[1]) &&
          r.reviewer_id === String(params[2]) &&
          r.stage_no === Number(params[3]),
      )
      return Promise.resolve({ rows, rowCount: rows.length })
    }

    if (q.startsWith('INSERT INTO peer_review_responses')) {
      const existing = state.peerResponses.find(
        (r) =>
          r.questionnaire_id === String(params[0]) &&
          r.project_id === String(params[1]) &&
          r.stage_no === Number(params[2]) &&
          r.reviewer_id === String(params[3]) &&
          r.reviewed_user_id === String(params[4]),
      )
      if (existing) {
        if (new Date(existing.updated_at) >= new Date(params[8])) {
          return Promise.resolve({ rows: [], rowCount: 0 })
        }
        existing.scores = JSON.parse(params[5])
        existing.answers = JSON.parse(params[6])
        existing.comments = params[7]
        existing.updated_at = new Date()
        return Promise.resolve({ rows: [{ ...existing }], rowCount: 1 })
      }
      const row = {
        id: nextId(),
        questionnaire_id: String(params[0]),
        project_id: String(params[1]),
        stage_no: Number(params[2]),
        reviewer_id: String(params[3]),
        reviewed_user_id: String(params[4]),
        scores: JSON.parse(params[5]),
        answers: JSON.parse(params[6]),
        comments: params[7],
        created_at: new Date(),
        updated_at: new Date(),
      }
      state.peerResponses.push(row)
      return Promise.resolve({ rows: [{ ...row }], rowCount: 1 })
    }

    if (q.includes('FROM peer_review_responses pr JOIN users r1')) {
      const rows = state.peerResponses
        .filter(
          (r) =>
            r.questionnaire_id === String(params[0]) &&
            r.project_id === String(params[1]),
        )
        .map((r) => ({
          ...r,
          reviewer_name: state.users.find((u) => u.id === r.reviewer_id)?.name,
          reviewed_user_name: state.users.find((u) => u.id === r.reviewed_user_id)?.name,
        }))
      return Promise.resolve({ rows, rowCount: rows.length })
    }

    if (q.startsWith('INSERT INTO audit_logs')) {
      state.auditLogs.push({
        user_id: params[0],
        action: params[1],
        target: params[2],
        details: params[3],
      })
      return Promise.resolve({ rows: [], rowCount: 1 })
    }

    throw new Error(`Unhandled workflow mock query: ${q}`)
  }

  return {
    state,
    query,
    connect: async () => ({ query, release() {} }),
  }
}

let pool
let server
let baseUrl
let tempUploadDir

const sign = (id) =>
  jwt.sign({}, JWT_SECRET, { subject: String(id), algorithm: 'HS256', expiresIn: '15m' })

before(async () => {
  tempUploadDir = await fs.mkdtemp(path.join(os.tmpdir(), 'capstone-upload-test-'))
  pool = createWorkflowMockPool()
  server = createApp({
    pool,
    config: {
      jwtSecret: JWT_SECRET,
      corsOrigin: 'http://localhost:5173',
      uploadDir: tempUploadDir,
    },
  }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  baseUrl = `http://127.0.0.1:${server.address().port}/api`
})

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve))
  if (tempUploadDir) await fs.rm(tempUploadDir, { recursive: true, force: true })
})

async function jsonReq(method, p, body, userId) {
  const res = await fetch(baseUrl + p, {
    method,
    headers: {
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(userId ? { Authorization: `Bearer ${sign(userId)}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await res.text()
  return { status: res.status, headers: res.headers, body: text ? JSON.parse(text) : null }
}

async function uploadReq(stageNo, userId, filename, bytes, extra = {}) {
  const form = new FormData()
  form.append('file', new Blob([bytes], { type: 'application/pdf' }), filename)
  for (const [k, v] of Object.entries(extra)) form.append(k, String(v))
  const res = await fetch(`${baseUrl}/student/stages/${stageNo}/documents`, {
    method: 'POST',
    headers: userId ? { Authorization: `Bearer ${sign(userId)}` } : {},
    body: form,
  })
  const text = await res.text()
  return { status: res.status, body: text ? JSON.parse(text) : null }
}

async function advisorCommentReq(submissionId, userId, body, file = null) {
  const form = new FormData()
  form.append('body', body)
  if (file) form.append('file', new Blob([file.bytes], { type: file.type }), file.name)
  const res = await fetch(`${baseUrl}/advisor/stages/${submissionId}/comments`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${sign(userId)}` },
    body: form,
  })
  const text = await res.text()
  return { status: res.status, headers: res.headers, body: text ? JSON.parse(text) : null }
}

async function advisorReviewReq(submissionId, userId, action, note, file = null) {
  const form = new FormData()
  if (note) form.append('note', note)
  if (file) form.append('file', new Blob([file.bytes], { type: file.type }), file.name)
  const target = action === 'request_revision' ? 'request-revision' : action
  const res = await fetch(
    `${baseUrl}/advisor/stages/${submissionId}/${target}`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${sign(userId)}` },
      body: form,
    },
  )
  const text = await res.text()
  return { status: res.status, body: text ? JSON.parse(text) : null }
}

test('student downloads the matching DOCX template for each form', async () => {
  for (const stageNo of [1, 2, 3, 4, 5]) {
    const response = await fetch(
      `${baseUrl}/student/stages/${stageNo}/template`,
      { headers: { Authorization: `Bearer ${sign('4')}` } },
    )
    assert.equal(response.status, 200)
    assert.match(
      response.headers.get('content-disposition'),
      new RegExp(`attachment; filename="FORM ${stageNo}\\.docx"`),
    )
    const file = Buffer.from(await response.arrayBuffer())
    assert.equal(file.subarray(0, 2).toString(), 'PK')
  }
})

test('advisor comments accept an image attachment and authorized members can view it', async () => {
  const submission = {
    id: '900',
    project_id: '10',
    stage_id: '1',
    status: 'draft',
  }
  pool.state.stageSubmissions.push(submission)
  const pngHeader = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
  const created = await advisorCommentReq(submission.id, '2', 'Please review this diagram.', {
    name: 'diagram.png',
    type: 'image/png',
    bytes: pngHeader,
  })
  assert.equal(created.status, 201)
  assert.equal(created.body.data.attachment.original_name, 'diagram.png')
  assert.equal(created.body.data.attachment.mime_type, 'image/png')

  const commentId = created.body.data.id
  const memberView = await fetch(`${baseUrl}/advisor/comments/${commentId}/file`, {
    headers: { Authorization: `Bearer ${sign('5')}` },
  })
  assert.equal(memberView.status, 200)
  assert.equal(memberView.headers.get('content-type'), 'image/png')
  assert.deepEqual(Buffer.from(await memberView.arrayBuffer()), pngHeader)

  const outsiderView = await fetch(`${baseUrl}/advisor/comments/${commentId}/file`, {
    headers: { Authorization: `Bearer ${sign('6')}` },
  })
  assert.equal(outsiderView.status, 404)
  await fs.rm(path.join(tempUploadDir, 'comment-attachments'), {
    recursive: true,
    force: true,
  })
})

test('advisor can attach an image to revision and approval decisions', async () => {
  const submission = {
    id: '901',
    project_id: '20',
    stage_id: '1',
    status: 'submitted',
    submitted_at: new Date().toISOString(),
  }
  pool.state.stageSubmissions.push(submission)
  const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
  const revision = await advisorReviewReq(
    submission.id,
    '2',
    'request_revision',
    'Please revise the diagram.',
    { name: 'revision.png', type: 'image/png', bytes: png },
  )
  assert.equal(revision.status, 200, JSON.stringify(revision.body))
  const revisionHistory = pool.state.statusHistory.find(
    (item) => item.stage_submission_id === submission.id,
  )
  const revisionAttachment = pool.state.comments.find(
    (item) => item.status_history_id === revisionHistory.id,
  )
  assert.equal(revisionAttachment.attachment_original_name, 'revision.png')
  assert.equal(revisionHistory.note, 'Please revise the diagram.')

  submission.status = 'submitted'
  const approval = await advisorReviewReq(
    submission.id,
    '2',
    'approve',
    'Approved with the attached figure.',
    { name: 'approval.png', type: 'image/png', bytes: png },
  )
  assert.equal(approval.status, 200)
  const approvalHistory = pool.state.statusHistory.find(
    (item) =>
      item.stage_submission_id === submission.id &&
      item.to_status === 'approved',
  )
  const approvalAttachment = pool.state.comments.find(
    (item) => item.status_history_id === approvalHistory.id,
  )
  assert.equal(approvalHistory.to_status, 'approved')
  assert.equal(approvalAttachment.attachment_original_name, 'approval.png')
  const memberDownload = await fetch(
    `${baseUrl}/advisor/comments/${approvalAttachment.id}/file`,
    { headers: { Authorization: `Bearer ${sign('7')}` } },
  )
  assert.equal(memberDownload.status, 200)
  assert.equal(memberDownload.headers.get('content-type'), 'image/png')
  assert.deepEqual(Buffer.from(await memberDownload.arrayBuffer()), png)

  await fs.rm(path.join(tempUploadDir, 'comment-attachments'), {
    recursive: true,
    force: true,
  })
  pool.state.stageSubmissions = pool.state.stageSubmissions.filter(
    (item) => item.id !== submission.id,
  )
  pool.state.statusHistory = pool.state.statusHistory.filter(
    (item) => item.stage_submission_id !== submission.id,
  )
  pool.state.comments = pool.state.comments.filter(
    (item) => item.stage_submission_id !== submission.id,
  )
})

test('admin configures per-period form deadlines and student sees their period deadlines', async () => {
  assert.equal((await jsonReq('GET', '/admin/form-stages', undefined, '4')).status, 403)
  assert.equal((await jsonReq('GET', '/admin/period-form-deadlines', undefined, '4')).status, 403)

  const overview = await jsonReq('GET', '/admin/period-form-deadlines', undefined, '1')
  assert.equal(overview.status, 200)
  assert.equal(overview.body.data.length, 2)
  assert.equal(overview.body.data[0].stages.length, 5)

  // Period 1 sets Form 1 deadline & name; Period 2 keeps a completely separate Form 1 deadline
  const putPeriod1 = await jsonReq(
    'PUT',
    '/admin/periods/1/form-deadlines',
    {
      stages: [
        { stage_no: 1, name: 'Form 1 — Proposal Updated', deadline: '2031-01-10T10:00:00+07:00', is_active: true, late_penalty_percent: 5 },
      ],
    },
    '1',
  )
  assert.equal(putPeriod1.status, 200)
  assert.equal(putPeriod1.body.data.stages[0].name, 'Form 1 — Proposal Updated')

  const putPeriod2 = await jsonReq(
    'PUT',
    '/admin/periods/2/form-deadlines',
    {
      stages: [
        { stage_no: 1, deadline: '2032-05-01T10:00:00+07:00', is_active: true, late_penalty_percent: 10 },
      ],
    },
    '1',
  )
  assert.equal(putPeriod2.status, 200)
  assert.equal(putPeriod2.body.data.stages[0].late_penalty_percent, 10)

  const p2Detail = await jsonReq('GET', '/admin/periods/2/form-deadlines', undefined, '1')
  assert.equal(p2Detail.status, 200)
  assert.equal(p2Detail.body.data.stages[0].deadline, '2032-05-01T03:00:00.000Z')
  assert.equal(p2Detail.body.data.stages[0].name, 'Form 1')

  // Student project belongs to Period 1 -> receives Period 1 Form 1 deadline (not Period 2)
  const studentStages = await jsonReq('GET', '/student/project/stages', undefined, '4')
  assert.equal(studentStages.status, 200)
  assert.equal(studentStages.body.data.stages[0].name, 'Form 1 — Proposal Updated')
  assert.equal(studentStages.body.data.stages[0].deadline, '2031-01-10T03:00:00.000Z')
  assert.equal(studentStages.body.data.stages[1].locked, true)
})

test('PDF upload validates %PDF header, enforces max 3 PDFs, versions replacement, and streams with auth', async () => {
  const untouched = (await fs.readdir(tempUploadDir)).length
  assert.equal((await uploadReq(1, '6', 'outside.pdf', Buffer.from('%PDF-test'))).status, 404)
  assert.equal((await uploadReq(21, '4', 'invalid-stage.pdf', Buffer.from('%PDF-test'))).status, 400)
  assert.equal((await uploadReq(6, '4', 'missing-stage6.pdf', Buffer.from('%PDF-test'))).status, 404)
  assert.equal((await fs.readdir(tempUploadDir)).length, untouched)
  // Fake exe renamed to .pdf must be rejected and deleted from disk
  const fake = await uploadReq(1, '4', 'malware.pdf', Buffer.from('MZ\x90\x00fake-exe'))
  assert.equal(fake.status, 400)
  assert.equal(fake.body.error.code, 'INVALID_FILE_TYPE')
  assert.equal((await fs.readdir(tempUploadDir)).length, 0)

  const validPdf = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n')
  for (let i = 1; i <= 3; i += 1) {
    const up = await uploadReq(1, '4', `part-${i}.pdf`, validPdf, { doc_type: `form_1_doc_${i}` })
    assert.equal(up.status, 201)
    assert.equal(up.body.data.version, 1)
  }

  // 4th PDF exceeds default limit of 3
  const fourth = await uploadReq(1, '4', 'part-4.pdf', validPdf, { doc_type: 'form_1_doc_4' })
  assert.equal(fourth.status, 409)
  assert.equal(fourth.body.error.code, 'UPLOAD_LIMIT_REACHED')

  // Replacing doc 1 archives previous version and increments version
  const firstDocId = pool.state.documents[0].id
  const replaced = await uploadReq(1, '4', 'part-1-v2.pdf', validPdf, {
    doc_type: 'form_1_doc_1',
    replace_document_id: firstDocId,
  })
  assert.equal(replaced.status, 201)
  assert.equal(replaced.body.data.version, 2)
  assert.equal(pool.state.documents[0].status, 'archived')

  const activeDocId = replaced.body.data.id
  // Outsider student gets 404
  const outsiderRes = await fetch(`${baseUrl}/documents/${activeDocId}/file`, {
    headers: { Authorization: `Bearer ${sign('6')}` },
  })
  assert.equal(outsiderRes.status, 404)

  // Advisor gets PDF inline with no-store
  const advisorRes = await fetch(`${baseUrl}/documents/${activeDocId}/file`, {
    headers: { Authorization: `Bearer ${sign('2')}` },
  })
  assert.equal(advisorRes.status, 200)
  assert.equal(advisorRes.headers.get('content-type'), 'application/pdf')
  assert.equal(advisorRes.headers.get('cache-control'), 'no-store')
  assert.match(advisorRes.headers.get('content-disposition'), /^inline;/)
  const downloadedBytes = Buffer.from(await advisorRes.arrayBuffer())
  assert.deepEqual(downloadedBytes, validPdf)
})

test('student leader/member access, advisor review, admin extension, take-down, and change requests work end-to-end', async () => {
  // Members can view a form but cannot edit or submit the group form.
  assert.equal((await jsonReq('PUT', '/student/stages/1', { data: { abstract: 'Ready' } }, '5')).status, 403)
  assert.equal((await jsonReq('POST', '/student/stages/1/submit', {}, '5')).status, 403)
  assert.equal(
    (
      await jsonReq(
        'POST',
        '/student/peer-review',
        { stage_no: 1, reviewed_user_id: '5', scores: { contribution: 4 } },
        '4',
      )
    ).body.error.code,
    'FORM_NOT_SUBMITTED',
  )

  // Leader submits Form 1
  const sub1 = await jsonReq('POST', '/student/stages/1/submit', {}, '4')
  assert.equal(sub1.status, 200)
  assert.equal(sub1.body.data.status, 'submitted')

  // Unassigned staff cannot approve (403)
  const form1SubId = pool.state.stageSubmissions.find((s) => s.stage_id === '1').id
  assert.equal((await jsonReq('POST', `/advisor/stages/${form1SubId}/approve`, {}, '3')).status, 403)

  // Advisor approves Form 1 -> unlocks Form 2 (whose default_deadline is in 2020 -> overdue!)
  assert.equal((await jsonReq('POST', `/advisor/stages/${form1SubId}/approve`, {}, '2')).status, 200)
  assert.equal(
    (
      await jsonReq('PUT', '/student/stages/2', { data: { summary: 'Blocked' } }, '4')
    ).body.error.code,
    'PEER_REVIEW_INCOMPLETE',
  )

  const questionnaireId = pool.state.questionnaires[0].id
  const submitGroupReviews = async (stageNo) => {
    for (const [reviewerId, reviewedUserId] of [
      ['4', '5'],
      ['5', '4'],
    ]) {
      const review = await jsonReq(
        'POST',
        '/student/peer-review',
        {
          questionnaire_id: questionnaireId,
          stage_no: stageNo,
          reviewed_user_id: reviewedUserId,
          scores: { contribution: 4 },
        },
        reviewerId,
      )
      assert.equal(review.status, 201)
    }
  }
  await submitGroupReviews(1)
  const unlocked = await jsonReq('GET', '/student/project/stages', undefined, '4')
  assert.equal(unlocked.body.data.stages[1].locked, false)
  assert.equal(unlocked.body.data.stages[1].past_hard_deadline, true)
  assert.equal(unlocked.body.data.stages[1].can_upload, false)

  // Past hard deadline blocks PDF upload, draft save, and submission
  const samplePdf = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n')
  const blockedUpload = await uploadReq(2, '4', 'late-hard.pdf', samplePdf)
  assert.equal(blockedUpload.status, 409)
  assert.equal(blockedUpload.body.error.code, 'HARD_DEADLINE_PASSED')
  assert.equal(
    (await jsonReq('PUT', '/student/stages/2', { data: { summary: 'After hard deadline' } }, '4')).body.error.code,
    'HARD_DEADLINE_PASSED',
  )
  assert.equal(
    (await jsonReq('POST', '/student/stages/2/submit', {}, '4')).body.error.code,
    'HARD_DEADLINE_PASSED',
  )

  // Admin extends Form 2 deadline beyond current 2020 deadline (+7 days default hard deadline)
  assert.equal(
    (
      await jsonReq(
        'POST',
        '/admin/groups/10/stages/2/extension',
        { new_deadline: '2019-01-01T00:00:00Z', reason: 'Too early' },
        '1',
      )
    ).status,
    400,
  )
  const ext = await jsonReq(
    'POST',
    '/admin/groups/10/stages/2/extension',
    { new_deadline: '2032-01-01T00:00:00Z', reason: 'Approved extension' },
    '1',
  )
  assert.equal(ext.status, 201)
  assert.equal(ext.body.data.extension.new_hard_deadline, '2032-01-08T00:00:00.000Z')
  assert.equal(ext.body.data.stage.overdue, false)
  assert.equal(ext.body.data.stage.past_hard_deadline, false)
  assert.equal(ext.body.data.stage.can_upload, true)
  assert.equal(ext.body.data.stage.deadline_source, 'extension')

  // Leader submits Forms 2..5 and Advisor approves -> publishes project
  for (let n = 2; n <= 5; n += 1) {
    const validPdf = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n')
    assert.equal((await jsonReq('POST', `/student/stages/${n}/submit`, {}, '4')).body.error.code, 'DOCUMENTS_INCOMPLETE')
    if (n === 5) {
      const types = ['individual_report', 'group_report', 'defense_clearance', 'turnitin_result', 'validated_consultation_sheet', 'chatgpt_zero_result', 'ppt_defense', 'poster', 'installation_guide', 'user_guide_manual']
      assert.equal((await uploadReq(n, '4', 'unknown.pdf', validPdf, { doc_type: 'unknown' })).status, 400)
      for (const type of types) assert.equal((await uploadReq(n, '4', `${type}.pdf`, validPdf, { doc_type: type })).status, 201)
      assert.equal((await uploadReq(n, '4', 'duplicate.pdf', validPdf, { doc_type: 'group_report' })).status, 409)
      assert.equal((await jsonReq('POST', `/student/stages/${n}/submit`, {}, '4')).body.error.code, 'DOCUMENTS_INCOMPLETE')
      assert.equal((await uploadReq(n, '5', 'member-group.pdf', validPdf, { doc_type: 'group_report' })).status, 403)
      assert.equal((await uploadReq(n, '5', 'member-report.pdf', validPdf, { doc_type: 'individual_report' })).status, 201)
      const memberDoc = pool.state.documents.find((doc) => doc.member_id === '102')
      assert.equal(memberDoc.version, 1)
      assert.equal((await uploadReq(n, '4', 'replace-other-member.pdf', validPdf, { doc_type: 'individual_report', replace_document_id: memberDoc.id })).status, 403)
      // Form 5 requires a GitHub / source code URL before submission
      const missingGithubSubmit = await jsonReq('POST', `/student/stages/${n}/submit`, {}, '4')
      assert.equal(missingGithubSubmit.status, 409)
      assert.equal(missingGithubSubmit.body.error.code, 'GITHUB_URL_REQUIRED')
      assert.equal(
        (
          await jsonReq(
            'PUT',
            `/student/stages/${n}`,
            { github_url: 'https://github.com/capstone-submission/alpha-repo' },
            '4',
          )
        ).status,
        200,
      )
    } else {
      assert.equal((await uploadReq(n, '4', `form-${n}.pdf`, validPdf)).status, 201)
    }
    assert.equal((await jsonReq('POST', `/student/stages/${n}/submit`, {}, '4')).status, 200)
    const sub = pool.state.stageSubmissions.find((s) => s.stage_id === String(n))
    assert.equal((await jsonReq('POST', `/advisor/stages/${sub.id}/approve`, {}, '2')).status, 200)
    await submitGroupReviews(n)
  }
  assert.equal(pool.state.projects[0].is_published, true)

  // Leader submits revision request, Advisor approves -> unpublishes project
  const cr = await jsonReq(
    'POST',
    '/student/project/change-requests',
    { reason: 'Fix typo in final report' },
    '4',
  )
  assert.equal(cr.status, 201)
  const approvedCr = await jsonReq(
    'POST',
    `/advisor/change-requests/${cr.body.data.id}/approve`,
    { note: 'Approved for revision' },
    '2',
  )
  assert.equal(approvedCr.status, 200)
  assert.equal(pool.state.projects[0].is_published, false)

  // Admin take-down works for published projects
  pool.state.projects[0].is_published = true
  const td = await jsonReq(
    'POST',
    '/admin/projects/10/take-down',
    { reason: 'Policy review' },
    '1',
  )
  assert.equal(td.status, 200)
  assert.equal(pool.state.projects[0].is_published, false)
})

test('peer review questionnaire supports rating + essay questions and hides raw responses from unassigned staff', async () => {
  // Admin creates a questionnaire containing both rating and required essay questions
  const createdQ = await jsonReq(
    'POST',
    '/admin/peer-reviews/questionnaires',
    {
      title: 'Peer Eval Mixed',
      description: 'Includes rating and essay',
      criteria: [
        { key: 'contribution', label: 'Contribution', type: 'rating', min_score: 1, max_score: 5, required: true },
        { key: 'feedback', label: 'Essay Feedback', type: 'essay', required: true, max_length: 1000 },
        { key: 'communication', label: 'Communication', type: 'yes_no', required: true },
      ],
      is_active: true,
    },
    '1',
  )
  assert.equal(createdQ.status, 201)
  assert.equal(createdQ.body.data.criteria[1].type, 'essay')
  assert.equal(createdQ.body.data.criteria[2].type, 'yes_no')

  // Self-review rejected
  assert.equal(
    (
      await jsonReq(
        'POST',
        '/student/peer-review',
        { stage_no: 1, reviewed_user_id: '4', scores: { contribution: 5 }, answers: { feedback: 'Self' }, comments: 'Self' },
        '4',
      )
    ).status,
    400,
  )

  // Missing required essay answer rejected
  assert.equal(
    (
      await jsonReq(
        'POST',
        '/student/peer-review',
        { stage_no: 1, reviewed_user_id: '5', scores: { contribution: 4 }, answers: { communication: 'yes' }, comments: 'No essay' },
        '4',
      )
    ).status,
    400,
  )

  assert.equal(
    (
      await jsonReq(
        'POST',
        '/student/peer-review',
        {
          reviewed_user_id: '5',
          stage_no: 1,
          scores: { contribution: 4 },
          answers: { feedback: 'Complete', communication: 'maybe' },
        },
        '4',
      )
    ).status,
    400,
  )

  // Leader reviews teammate with rating score + essay answer
  const pr = await jsonReq(
    'POST',
    '/student/peer-review',
    {
      reviewed_user_id: '5',
      stage_no: 1,
      scores: { contribution: 4 },
      answers: { feedback: 'Great teamwork and clean PRs', communication: 'yes' },
      comments: 'Solid help',
    },
    '4',
  )
  assert.equal(pr.status, 201)
  assert.equal(pr.body.data.answers.feedback, 'Great teamwork and clean PRs')

  const resubmitted = await jsonReq(
    'POST',
    '/student/peer-review',
    {
      reviewed_user_id: '5',
      stage_no: 1,
      scores: { contribution: 1 },
      answers: { feedback: 'Changed response', communication: 'no' },
      comments: 'Attempt to update',
    },
    '4',
  )
  assert.equal(resubmitted.status, 409)
  assert.equal(
    resubmitted.body.error.code,
    'PEER_REVIEW_ALREADY_SUBMITTED',
  )

  // Unassigned staff sees numeric summary ONLY (no raw responses/essay answers)
  const staffView = await jsonReq('GET', '/advisor/groups/10/peer-review', undefined, '3')
  assert.equal(staffView.status, 200)
  assert.equal(staffView.body.data.responses, undefined)
  assert.equal(
    staffView.body.data.summary.find((m) => m.user_id === '5').overall_average,
    4,
  )

  // Assigned advisor and Admin see summary + raw responses including essay answers
  const advisorView = await jsonReq('GET', '/advisor/groups/10/peer-review', undefined, '2')
  assert.equal(advisorView.status, 200)
  assert.equal(advisorView.body.data.responses.length, 1)
  assert.equal(advisorView.body.data.responses[0].answers.feedback, 'Great teamwork and clean PRs')

  const adminView = await jsonReq('GET', '/admin/groups/10/peer-review', undefined, '1')
  assert.equal(adminView.status, 200)
  assert.equal(adminView.body.data.responses.length, 1)
  assert.equal(adminView.body.data.responses[0].answers.feedback, 'Great teamwork and clean PRs')

  const memberReview = await jsonReq(
    'POST',
    '/student/peer-review',
    {
      reviewed_user_id: '4',
      stage_no: 1,
      scores: { contribution: 5 },
      answers: { feedback: 'Clear communication', communication: 'no' },
    },
    '5',
  )
  assert.equal(memberReview.status, 400)
  assert.equal(memberReview.body.error.code, 'VALIDATION_ERROR')

  const memberReviewWithShortReason = await jsonReq(
    'POST',
    '/student/peer-review',
    {
      reviewed_user_id: '4',
      stage_no: 1,
      scores: { contribution: 5 },
      answers: {
        feedback: 'Clear communication',
        communication: 'no',
        communication_reason: 'x'.repeat(99),
      },
    },
    '5',
  )
  assert.equal(memberReviewWithShortReason.status, 400)

  const memberReviewWithReason = await jsonReq(
    'POST',
    '/student/peer-review',
    {
      reviewed_user_id: '4',
      stage_no: 1,
      scores: { contribution: 5 },
      answers: {
        feedback: 'Clear communication',
        communication: 'no',
        communication_reason:
          'The member did not provide timely updates about assigned work, which made it difficult for the group to coordinate and complete the planned tasks on schedule.',
      },
    },
    '5',
  )
  assert.equal(memberReviewWithReason.status, 201)
  assert.equal(
    memberReviewWithReason.body.data.answers.communication_reason.length >= 100,
    true,
  )
  const studentReviewState = await jsonReq(
    'GET',
    '/student/peer-review?stage_no=1',
    undefined,
    '4',
  )
  assert.equal(studentReviewState.body.data.completion.my_complete, true)
  assert.equal(studentReviewState.body.data.completion.group_complete, true)
})

test('admin adds Form 6 with Group Report and Individual Report on one period without affecting other periods', async () => {
  const validPdf = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n')

  const docTypes = await jsonReq('GET', '/admin/document-types', undefined, '1')
  assert.equal(docTypes.status, 200)
  assert.ok(docTypes.body.data.some((d) => d.key === 'group_report'))
  assert.ok(docTypes.body.data.some((d) => d.key === 'individual_report'))

  // Add Form 6 ONLY to Period 2 (2026/2027) configured for Group Report & Individual Report
  const createdForm6 = await jsonReq(
    'POST',
    '/admin/periods/2/forms',
    {
      stage_no: 6,
      name: 'Form 6 — Final Reports',
      description: 'Final report details configured for this period.',
      form_fields: [
        {
          key: 'group_summary',
          label: 'Group summary',
          type: 'long_text',
          required: false,
        },
      ],
      deadline: '2032-08-01T10:00:00+07:00',
      is_active: true,
      late_penalty_percent: 5,
      required_documents: ['group_report', 'individual_report'],
    },
    '1',
  )
  assert.equal(createdForm6.status, 201)
  assert.equal(createdForm6.body.data.stage_no, 6)
  assert.equal(createdForm6.body.data.name, 'Form 6 — Final Reports')
  assert.equal(
    createdForm6.body.data.description,
    'Final report details configured for this period.',
  )
  assert.equal(createdForm6.body.data.form_fields[0].key, 'group_summary')
  assert.deepEqual(createdForm6.body.data.required_documents, [
    'group_report',
    'individual_report',
  ])

  // Duplicate Form 6 in same period is rejected
  assert.equal(
    (
      await jsonReq(
        'POST',
        '/admin/periods/2/forms',
        { stage_no: 6, name: 'Duplicate Form 6' },
        '1',
      )
    ).status,
    409,
  )

  // Customize Form 5 title & required_documents ONLY on Period 2
  const updatedP2Form5 = await jsonReq(
    'PATCH',
    '/admin/periods/2/forms/5',
    {
      name: 'Form 5 — Poster & Defense',
      description: 'A period-specific final-project form.',
      form_fields: [
        {
          key: 'github_url',
          label: 'GitHub repository',
          type: 'url',
          required: true,
        },
        {
          key: 'client_feedback',
          label: 'Client feedback',
          type: 'long_text',
          required: true,
        },
      ],
      required_documents: ['poster'],
    },
    '1',
  )
  assert.equal(updatedP2Form5.status, 200)
  assert.equal(updatedP2Form5.body.data.name, 'Form 5 — Poster & Defense')
  assert.equal(
    updatedP2Form5.body.data.description,
    'A period-specific final-project form.',
  )
  assert.deepEqual(
    updatedP2Form5.body.data.form_fields.map((field) => field.key),
    ['github_url', 'client_feedback'],
  )
  assert.deepEqual(updatedP2Form5.body.data.required_documents, ['poster'])

  // Verify Period 1 (2025/2026) is completely unaffected by Period 2 changes
  const p1Forms = await jsonReq('GET', '/admin/periods/1/forms', undefined, '1')
  assert.equal(p1Forms.status, 200)
  assert.equal(p1Forms.body.data.stages.length, 5)
  assert.equal(p1Forms.body.data.stages[4].name, 'Form 5')
  assert.equal(p1Forms.body.data.stages[4].required_documents.length, 10)
  assert.notEqual(
    p1Forms.body.data.stages[4].description,
    'A period-specific final-project form.',
  )
  assert.ok(
    p1Forms.body.data.stages[4].form_fields.some(
      (field) => field.key === 'github_url',
    ),
  )

  const p1StudentStages = await jsonReq('GET', '/student/project/stages', undefined, '4')
  assert.equal(p1StudentStages.status, 200)
  assert.equal(p1StudentStages.body.data.stages.length, 5)

  // Extending Form 6 on a Period 1 project fails 404 (Form 6 does not exist in Period 1)
  assert.equal(
    (
      await jsonReq(
        'POST',
        '/admin/groups/10/stages/6/extension',
        { new_deadline: '2033-01-01T00:00:00Z', reason: 'Not in period 1' },
        '1',
      )
    ).status,
    404,
  )

  // Verify Period 2 project sees 6 forms with custom Form 5 and Form 6 (Group + Individual Report)
  const p2StudentStages = await jsonReq('GET', '/student/project/stages', undefined, '7')
  assert.equal(p2StudentStages.status, 200)
  assert.equal(p2StudentStages.body.data.stages.length, 6)
  assert.equal(p2StudentStages.body.data.stages[4].name, 'Form 5 — Poster & Defense')
  assert.equal(
    p2StudentStages.body.data.stages[4].description,
    'A period-specific final-project form.',
  )
  assert.deepEqual(
    p2StudentStages.body.data.stages[4].form_fields.map((field) => field.key),
    ['github_url', 'client_feedback'],
  )
  assert.deepEqual(p2StudentStages.body.data.stages[4].required_documents, ['poster'])
  assert.equal(p2StudentStages.body.data.stages[5].name, 'Form 6 — Final Reports')
  assert.equal(
    p2StudentStages.body.data.stages[5].description,
    'Final report details configured for this period.',
  )
  assert.deepEqual(
    p2StudentStages.body.data.stages[5].form_fields.map((field) => field.key),
    ['group_summary'],
  )
  assert.deepEqual(p2StudentStages.body.data.stages[5].required_documents, [
    'group_report',
    'individual_report',
  ])
  assert.equal(p2StudentStages.body.data.stages[5].checklist.required_count, 3)

  // Missing DOCX template for Form 6 returns clean 404
  const tplRes = await fetch(`${baseUrl}/student/stages/6/template`, {
    headers: { Authorization: `Bearer ${sign('7')}` },
  })
  assert.equal(tplRes.status, 404)

  // Progress Period 2 project (id: 20, leader: '7', member: '8') through Forms 1..5
  const activeQ = pool.state.questionnaires.find((q) => q.is_active)
  const submitP2Reviews = async (stageNo) => {
    for (const [reviewerId, reviewedUserId] of [
      ['7', '8'],
      ['8', '7'],
    ]) {
      const rev = await jsonReq(
        'POST',
        '/student/peer-review',
        {
          questionnaire_id: activeQ.id,
          stage_no: stageNo,
          reviewed_user_id: reviewedUserId,
          scores: { contribution: 5 },
          answers: { feedback: 'Great progress', communication: 'yes' },
        },
        reviewerId,
      )
      assert.equal(rev.status, 201)
    }
  }

  // Configure future deadline for Period 2 Form 2 (default canonical Form 2 was in 2020)
  assert.equal(
    (
      await jsonReq(
        'PATCH',
        '/admin/periods/2/forms/2',
        { deadline: '2031-02-01T10:00:00+07:00' },
        '1',
      )
    ).status,
    200,
  )

  for (let n = 1; n <= 5; n += 1) {
    if (n === 5) {
      // Period 2 Form 5 requires the poster and its configured required fields.
      assert.equal((await uploadReq(5, '7', 'poster.pdf', validPdf, { doc_type: 'poster' })).status, 201)
      assert.equal(
        (
          await jsonReq(
            'PUT',
            '/student/stages/5',
            {
              data: {
                github_url: 'https://github.com/capstone-submission/beta-repo',
                client_feedback: 'The client confirmed the final result.',
              },
            },
            '7',
          )
        ).status,
        200,
      )
    } else {
      assert.equal((await uploadReq(n, '7', `p2-form-${n}.pdf`, validPdf)).status, 201)
    }
    assert.equal((await jsonReq('POST', `/student/stages/${n}/submit`, {}, '7')).status, 200)
    const stageRow = pool.state.formStages.find((s) => s.stage_no === n)
    const sub = pool.state.stageSubmissions.find(
      (s) => s.project_id === '20' && s.stage_id === stageRow.id,
    )
    assert.equal((await jsonReq('POST', `/advisor/stages/${sub.id}/approve`, {}, '2')).status, 200)
    await submitP2Reviews(n)
  }

  // Not yet published because Form 6 is the last active form in Period 2
  const p2Project = pool.state.projects.find((p) => p.id === '20')
  assert.equal(p2Project.is_published, false)

  // Form 6: rejects unconfigured doc_type ('poster'), enforces Group Report + Individual Report per member
  assert.equal((await jsonReq('PUT', '/student/stages/6', { data: { summary: 'Member edit' } }, '8')).status, 403)
  assert.equal((await jsonReq('POST', '/student/stages/6/submit', {}, '8')).status, 403)
  assert.equal(
    (await uploadReq(6, '7', 'wrong.pdf', validPdf, { doc_type: 'poster' })).status,
    400,
  )
  const groupUp = await uploadReq(6, '7', 'group-report.pdf', validPdf, {
    doc_type: 'group_report',
  })
  assert.equal(groupUp.status, 201)
  assert.equal(groupUp.body.data.member_id, null)
  assert.equal(
    (await uploadReq(6, '8', 'member-group-report.pdf', validPdf, { doc_type: 'group_report' })).status,
    403,
  )

  // Duplicate group_report without replace_document_id fails 409
  assert.equal(
    (await uploadReq(6, '7', 'group-report-dup.pdf', validPdf, { doc_type: 'group_report' })).status,
    409,
  )

  // Cannot submit Form 6 before both members upload individual_report
  const incompleteSubmit = await jsonReq('POST', '/student/stages/6/submit', {}, '7')
  assert.equal(incompleteSubmit.status, 409)
  assert.equal(incompleteSubmit.body.error.code, 'DOCUMENTS_INCOMPLETE')

  const leaderInd = await uploadReq(6, '7', 'leader-ind.pdf', validPdf, {
    doc_type: 'individual_report',
  })
  assert.equal(leaderInd.status, 201)
  assert.equal(leaderInd.body.data.member_id, '201')

  // Member cannot replace leader's individual_report
  assert.equal(
    (
      await uploadReq(6, '8', 'hijack.pdf', validPdf, {
        doc_type: 'individual_report',
        replace_document_id: leaderInd.body.data.id,
      })
    ).status,
    403,
  )

  // Member uploads own individual_report -> Form 6 checklist complete (3/3)
  const memberInd = await uploadReq(6, '8', 'member-ind.pdf', validPdf, {
    doc_type: 'individual_report',
  })
  assert.equal(memberInd.status, 201)
  assert.equal(memberInd.body.data.member_id, '202')

  const readyStages = await jsonReq('GET', '/student/project/stages', undefined, '7')
  assert.equal(readyStages.body.data.stages[5].checklist.completed_count, 3)
  assert.equal(readyStages.body.data.stages[5].checklist.complete, true)

  // Leader submits Form 6, Advisor approves -> publishes Period 2 project
  assert.equal((await jsonReq('POST', '/student/stages/6/submit', {}, '7')).status, 200)
  const stage6Id = createdForm6.body.data.stage_id
  const sub6 = pool.state.stageSubmissions.find(
    (s) => s.project_id === '20' && s.stage_id === stage6Id,
  )
  assert.equal((await jsonReq('POST', `/advisor/stages/${sub6.id}/approve`, {}, '2')).status, 200)
  assert.equal(p2Project.is_published, true)

  // Form 6 now has submissions in Period 2 -> cannot delete (409 STAGE_IN_USE)
  assert.equal(
    (await jsonReq('DELETE', `/admin/periods/2/forms/${stage6Id}`, undefined, '1')).status,
    409,
  )

  // Adding and deleting an unused Form 7 in Period 2 succeeds without touching Period 1
  const createdForm7 = await jsonReq(
    'POST',
    '/admin/periods/2/forms',
    { name: 'Form 7 — Optional Bonus', required_documents: [] },
    '1',
  )
  assert.equal(createdForm7.status, 201)
  assert.equal(createdForm7.body.data.stage_no, 7)
  assert.equal(
    (await jsonReq('GET', '/admin/periods/1/forms', undefined, '1')).body.data.stages.length,
    5,
  )
  assert.equal(
    (
      await jsonReq(
        'DELETE',
        `/admin/periods/2/forms/${createdForm7.body.data.stage_id}`,
        undefined,
        '1',
      )
    ).status,
    204,
  )
  assert.equal(
    (await jsonReq('GET', '/admin/periods/2/forms', undefined, '1')).body.data.stages.length,
    6,
  )
})

test('Form 5 stores GitHub repository link and exposes it across student, advisor, and admin endpoints', async () => {
  pool.state.users.push({
    id: '9',
    student_staff_id: 'STU-GH-1',
    name: 'GitHub Leader',
    role: 'student',
    study_program_id: '1',
    email: 'stugh1@example.invalid',
    is_active: true,
  })
  pool.state.projects.push({
    id: '30',
    title: 'Capstone GitHub Project',
    overview: 'Testing GitHub link',
    team_name: 'Team GitHub',
    advisor_id: '2',
    period_id: '1',
    status: 'draft',
    is_published: false,
    thumbnail_url: null,
    youtube_url: null,
    form4_video_url: null,
    github_url: null,
    created_at: new Date().toISOString(),
  })
  pool.state.projectMembers.push({
    id: '301',
    project_id: '30',
    user_id: '9',
    study_program_id: '1',
    is_leader: true,
  })
  for (const stageId of ['1', '2', '3', '4']) {
    pool.state.stageSubmissions.push({
      id: `sub-30-${stageId}`,
      project_id: '30',
      stage_id: stageId,
      status: 'approved',
      data: {},
      submitted_at: new Date().toISOString(),
      reviewed_by: '2',
      reviewed_at: new Date().toISOString(),
      approved_at: new Date().toISOString(),
      deadline_at: null,
      is_late: false,
      penalty_percent: 0,
      created_at: new Date(),
      updated_at: new Date(),
    })
  }

  const invalidGithub = await jsonReq(
    'PUT',
    '/student/stages/5',
    { data: { summary: 'Repo link check' }, github_url: 'ftp://invalid.example.com' },
    '9',
  )
  assert.equal(invalidGithub.status, 400)

  const saved = await jsonReq(
    'PUT',
    '/student/stages/5',
    {
      data: { summary: 'Final repository attached' },
      github_url: 'https://github.com/capstone-submission/capstone-web',
    },
    '9',
  )
  assert.equal(saved.status, 200)
  assert.equal(saved.body.data.stage_no, 5)

  const studentProject = await jsonReq('GET', '/student/project', undefined, '9')
  assert.equal(
    studentProject.body.data.github_url,
    'https://github.com/capstone-submission/capstone-web',
  )

  const advisorDetail = await jsonReq('GET', '/advisor/groups/30', undefined, '2')
  assert.equal(
    advisorDetail.body.data.project.github_url,
    'https://github.com/capstone-submission/capstone-web',
  )

  const adminDetail = await jsonReq('GET', '/admin/groups/30', undefined, '1')
  assert.equal(
    adminDetail.body.data.project.github_url,
    'https://github.com/capstone-submission/capstone-web',
  )
})

test('soft deadline allows late upload while custom hard deadline enforces +7 day default and blocks overdue uploads', async () => {
  pool.state.users.push({
    id: '11',
    student_staff_id: 'STU-DL-1',
    name: 'Deadline Leader',
    role: 'student',
    study_program_id: '1',
    email: 'studl1@example.invalid',
    is_active: true,
  })
  pool.state.projects.push({
    id: '31',
    title: 'Capstone Deadline Project',
    overview: 'Testing soft/hard deadline',
    team_name: 'Team Deadline',
    advisor_id: '2',
    period_id: '2',
    status: 'draft',
    is_published: false,
    thumbnail_url: null,
    youtube_url: null,
    form4_video_url: null,
    github_url: null,
    created_at: new Date().toISOString(),
  })
  pool.state.projectMembers.push({
    id: '311',
    project_id: '31',
    user_id: '11',
    study_program_id: '1',
    is_leader: true,
  })

  const now = Date.now()
  const softIso = new Date(now - 2 * 86400000).toISOString()
  const futureHardIso = new Date(now + 5 * 86400000).toISOString()

  // Rejects hard_deadline earlier than soft deadline
  const invalidPair = await jsonReq(
    'PUT',
    '/admin/periods/2/form-deadlines',
    {
      stages: [
        {
          stage_no: 1,
          deadline: softIso,
          hard_deadline: new Date(now - 5 * 86400000).toISOString(),
        },
      ],
    },
    '1',
  )
  assert.equal(invalidPair.status, 400)

  // Save soft deadline without hard_deadline -> defaults to +7 days
  const autoHard = await jsonReq(
    'PUT',
    '/admin/periods/2/form-deadlines',
    {
      stages: [{ stage_no: 1, deadline: softIso }],
    },
    '1',
  )
  assert.equal(autoHard.status, 200)
  const form1 = autoHard.body.data.stages.find((s) => s.stage_no === 1)
  assert.equal(
    new Date(form1.hard_deadline).getTime() - new Date(form1.deadline).getTime(),
    7 * 86400000,
  )

  // Student in Period 2 can still upload between soft deadline and hard deadline
  const validPdf = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n')
  const softLateUpload = await uploadReq(1, '11', 'soft-late.pdf', validPdf)
  assert.equal(softLateUpload.status, 201)

  // Move hard deadline to the past -> blocks further uploads
  const closedHard = await jsonReq(
    'PUT',
    '/admin/periods/2/form-deadlines',
    {
      stages: [
        {
          stage_no: 1,
          deadline: softIso,
          hard_deadline: new Date(now - 1 * 86400000).toISOString(),
        },
      ],
    },
    '1',
  )
  assert.equal(closedHard.status, 200)
  const blockedUpload = await uploadReq(1, '11', 'too-late.pdf', validPdf)
  assert.equal(blockedUpload.status, 409)
  assert.equal(blockedUpload.body.error.code, 'HARD_DEADLINE_PASSED')

  // Admin can extend ONLY hard deadline for a specific group while preserving soft deadline
  const hardOnlyExt = await jsonReq(
    'POST',
    '/admin/groups/31/stages/1/extension',
    {
      new_deadline: softIso,
      new_hard_deadline: futureHardIso,
      reason: 'Reopen upload window while keeping late penalty',
    },
    '1',
  )
  assert.equal(hardOnlyExt.status, 201)
  assert.equal(hardOnlyExt.body.data.stage.overdue, true)
  assert.equal(hardOnlyExt.body.data.stage.past_hard_deadline, false)
  assert.equal(hardOnlyExt.body.data.stage.can_upload, true)

  const reopenedByExt = await uploadReq(1, '11', 'reopened-by-ext.pdf', validPdf)
  assert.equal(reopenedByExt.status, 201)

  // Update with explicit future hard deadline on period retains upload permission
  const explicitHard = await jsonReq(
    'PUT',
    '/admin/periods/2/form-deadlines',
    {
      stages: [{ stage_no: 1, deadline: softIso, hard_deadline: futureHardIso }],
    },
    '1',
  )
  assert.equal(explicitHard.status, 200)
  assert.equal(
    explicitHard.body.data.stages.find((s) => s.stage_no === 1).hard_deadline,
    futureHardIso,
  )
  const reopenedUpload = await uploadReq(1, '11', 'reopened.pdf', validPdf)
  assert.equal(reopenedUpload.status, 201)
})

test('admin Batas file supports full CRUD and connects custom document types to period forms', async () => {
  // Create custom document limit
  const created = await jsonReq(
    'POST',
    '/admin/settings/document-limits',
    { label: 'Sertifikat HKI', max_mb: 15, extensions: ['pdf'] },
    '1',
  )
  assert.equal(created.status, 201)
  assert.equal(created.body.key, 'sertifikat_hki')
  assert.equal(created.body.data.document_limits.sertifikat_hki.max_mb, 15)

  // Duplicate key rejected 409
  const duplicate = await jsonReq(
    'POST',
    '/admin/settings/document-limits',
    { label: 'Sertifikat HKI', max_mb: 10, extensions: ['pdf'] },
    '1',
  )
  assert.equal(duplicate.status, 409)

  // Appears in /admin/document-types
  const docTypesRes = await jsonReq('GET', '/admin/document-types', undefined, '1')
  assert.equal(docTypesRes.status, 200)
  assert.ok(docTypesRes.body.data.some((d) => d.key === 'sertifikat_hki' && d.label === 'Sertifikat HKI'))

  // Update custom document limit
  const updated = await jsonReq(
    'PATCH',
    '/admin/settings/document-limits/sertifikat_hki',
    { label: 'Bukti HKI Resmi', max_mb: 25, extensions: ['pdf', 'png'] },
    '1',
  )
  assert.equal(updated.status, 200)
  assert.equal(updated.body.data.document_limits.sertifikat_hki.label, 'Bukti HKI Resmi')
  assert.equal(updated.body.data.document_limits.sertifikat_hki.max_mb, 25)

  // Rejects max_mb above total_project_mb
  assert.equal(
    (
      await jsonReq(
        'PATCH',
        '/admin/settings/document-limits/sertifikat_hki',
        { max_mb: 9999 },
        '1',
      )
    ).status,
    400,
  )

  // Attach custom doc type to Period 2 Form 3
  const attached = await jsonReq(
    'PUT',
    '/admin/periods/2/form-deadlines',
    { stages: [{ stage_no: 3, required_documents: ['sertifikat_hki'] }] },
    '1',
  )
  assert.equal(attached.status, 200)

  // Cannot delete while referenced in period_form_deadlines (409 DOCUMENT_TYPE_IN_USE)
  const blockedDelete = await jsonReq(
    'DELETE',
    '/admin/settings/document-limits/sertifikat_hki',
    undefined,
    '1',
  )
  assert.equal(blockedDelete.status, 409)
  assert.equal(blockedDelete.body.error.code, 'DOCUMENT_TYPE_IN_USE')

  // Remove reference from form, then delete succeeds
  assert.equal(
    (
      await jsonReq(
        'PUT',
        '/admin/periods/2/form-deadlines',
        { stages: [{ stage_no: 3, required_documents: ['form_pdf'] }] },
        '1',
      )
    ).status,
    200,
  )
  const deleted = await jsonReq(
    'DELETE',
    '/admin/settings/document-limits/sertifikat_hki',
    undefined,
    '1',
  )
  assert.equal(deleted.status, 200)
  assert.equal(deleted.body.data.document_limits.sertifikat_hki, undefined)

  // Deleted custom doc type disappears from /admin/document-types and is rejected by form config
  const docTypesAfterDelete = await jsonReq('GET', '/admin/document-types', undefined, '1')
  assert.equal(docTypesAfterDelete.body.data.some((d) => d.key === 'sertifikat_hki'), false)
  assert.equal(
    (
      await jsonReq(
        'PUT',
        '/admin/periods/2/form-deadlines',
        { stages: [{ stage_no: 3, required_documents: ['sertifikat_hki'] }] },
        '1',
      )
    ).status,
    400,
  )

  // Updating built-in label syncs to /admin/document-types
  const renamedPoster = await jsonReq(
    'PATCH',
    '/admin/settings/document-limits/poster',
    { label: 'Poster Pameran' },
    '1',
  )
  assert.equal(renamedPoster.status, 200)
  const syncedTypes = await jsonReq('GET', '/admin/document-types', undefined, '1')
  assert.equal(
    syncedTypes.body.data.find((d) => d.key === 'poster')?.label,
    'Poster Pameran',
  )

  // Built-in doc type with uploaded student files cannot be deleted even if unused by forms
  const blockedByDocs = await jsonReq(
    'DELETE',
    '/admin/settings/document-limits/installation_guide',
    undefined,
    '1',
  )
  assert.equal(blockedByDocs.status, 409)
  assert.equal(blockedByDocs.body.error.code, 'DOCUMENT_TYPE_IN_USE')
})

test('admin creates project-groups, assigns students, and prevents duplicate period assignments', async () => {
  const candidates = await jsonReq(
    'GET',
    '/admin/groups/candidates?period_id=1',
    undefined,
    '1',
  )
  assert.equal(candidates.status, 200)
  assert.ok(candidates.body.data.some((student) => student.id === '6'))

  const invalidLeader = await jsonReq(
    'POST',
    '/admin/groups',
    {
      title: 'New Capstone',
      team_name: 'Team New',
      period_id: '1',
      student_ids: ['6'],
      leader_id: '7',
    },
    '1',
  )
  assert.equal(invalidLeader.status, 400)
  assert.equal(invalidLeader.body.error.code, 'VALIDATION_ERROR')

  const created = await jsonReq(
    'POST',
    '/admin/groups',
    {
      title: 'New Capstone',
      team_name: 'Team New',
      period_id: '1',
      student_ids: ['6'],
      leader_id: '6',
    },
    '1',
  )
  assert.equal(created.status, 201)
  assert.equal(created.body.data.status, 'draft')
  assert.deepEqual(created.body.data.members, [
    { user_id: '6', is_leader: true },
  ])

  const emptyGroup = await jsonReq(
    'POST',
    '/admin/groups',
    {
      title: 'Unassigned Capstone',
      team_name: 'Team Waiting',
      period_id: '1',
      student_ids: [],
      leader_id: null,
    },
    '1',
  )
  assert.equal(emptyGroup.status, 201)
  assert.deepEqual(emptyGroup.body.data.members, [])

  const assignedFromEmptyGroup = await jsonReq(
    'POST',
    `/admin/groups/${emptyGroup.body.data.id}/members`,
    { student_ids: ['7'] },
    '1',
  )
  assert.equal(assignedFromEmptyGroup.status, 201)
  assert.deepEqual(assignedFromEmptyGroup.body.data.members, [
    { user_id: '7', is_leader: true },
  ])

  const invalidMemberLeader = await jsonReq(
    'POST',
    `/admin/groups/${emptyGroup.body.data.id}/members`,
    { student_ids: ['8'], leader_id: '9' },
    '1',
  )
  assert.equal(invalidMemberLeader.status, 400)
  assert.equal(invalidMemberLeader.body.error.code, 'INVALID_GROUP_LEADER')

  const addedMember = await jsonReq(
    'POST',
    `/admin/groups/${emptyGroup.body.data.id}/members`,
    { student_ids: ['8'] },
    '1',
  )
  assert.equal(addedMember.status, 201)
  assert.deepEqual(addedMember.body.data.members, [
    { user_id: '8', is_leader: false },
  ])
  assert.equal(
    pool.state.projectMembers.find(
      (member) =>
        member.project_id === emptyGroup.body.data.id &&
        member.user_id === '7',
    ).is_leader,
    true,
  )

  const changedExistingLeader = await jsonReq(
    'POST',
    `/admin/groups/${emptyGroup.body.data.id}/members`,
    { student_ids: [], leader_id: '8' },
    '1',
  )
  assert.equal(changedExistingLeader.status, 201)
  assert.deepEqual(changedExistingLeader.body.data.members, [])
  assert.equal(
    pool.state.projectMembers.find(
      (member) =>
        member.project_id === emptyGroup.body.data.id &&
        member.user_id === '7',
    ).is_leader,
    false,
  )
  assert.equal(
    pool.state.projectMembers.find(
      (member) =>
        member.project_id === emptyGroup.body.data.id &&
        member.user_id === '8',
    ).is_leader,
    true,
  )

  const changedLeader = await jsonReq(
    'POST',
    `/admin/groups/${emptyGroup.body.data.id}/members`,
    { student_ids: ['11'], leader_id: '11' },
    '1',
  )
  assert.equal(changedLeader.status, 201)
  assert.deepEqual(changedLeader.body.data.members, [
    { user_id: '11', is_leader: true },
  ])

  const missingReplacementLeader = await jsonReq(
    'POST',
    `/admin/groups/${emptyGroup.body.data.id}/members`,
    { remove_student_ids: ['11'] },
    '1',
  )
  assert.equal(missingReplacementLeader.status, 400)
  assert.equal(
    missingReplacementLeader.body.error.code,
    'GROUP_LEADER_REQUIRED',
  )

  const invalidUnassignment = await jsonReq(
    'POST',
    `/admin/groups/${emptyGroup.body.data.id}/members`,
    { remove_student_ids: ['9'] },
    '1',
  )
  assert.equal(invalidUnassignment.status, 400)
  assert.equal(invalidUnassignment.body.error.code, 'INVALID_GROUP_MEMBERS')

  const unassignedMember = await jsonReq(
    'POST',
    `/admin/groups/${emptyGroup.body.data.id}/members`,
    { remove_student_ids: ['7'], leader_id: '11' },
    '1',
  )
  assert.equal(unassignedMember.status, 201)
  assert.deepEqual(unassignedMember.body.data.removed_user_ids, ['7'])

  const unassignedLeader = await jsonReq(
    'POST',
    `/admin/groups/${emptyGroup.body.data.id}/members`,
    { remove_student_ids: ['11'], leader_id: '8' },
    '1',
  )
  assert.equal(unassignedLeader.status, 201)
  assert.equal(unassignedLeader.body.data.leader_id, '8')

  const emptyGroupMembers = pool.state.projectMembers.filter(
    (member) =>
      member.project_id === emptyGroup.body.data.id && member.removed_at == null,
  )
  const archivedGroupMembers = pool.state.projectMembers.filter(
    (member) =>
      member.project_id === emptyGroup.body.data.id && member.removed_at != null,
  )
  assert.deepEqual(
    emptyGroupMembers.map((member) => member.user_id).sort(),
    ['8'],
  )
  assert.deepEqual(
    archivedGroupMembers.map((member) => member.user_id).sort(),
    ['11', '7'],
  )
  assert.equal(
    emptyGroupMembers.find((member) => member.user_id === '8').is_leader,
    true,
  )

  const reassignment = await jsonReq(
    'POST',
    '/admin/groups/10/members',
    { student_ids: ['6'] },
    '1',
  )
  assert.equal(reassignment.status, 409)
  assert.equal(reassignment.body.error.code, 'STUDENT_ALREADY_ASSIGNED')

  const remaining = await jsonReq(
    'GET',
    '/admin/groups/candidates?period_id=1',
    undefined,
    '1',
  )
  assert.equal(remaining.status, 200)
  assert.equal(remaining.body.data.some((student) => student.id === '6'), false)
  assert.equal(remaining.body.data.some((student) => student.id === '7'), true)
  assert.equal(remaining.body.data.some((student) => student.id === '11'), true)
})
