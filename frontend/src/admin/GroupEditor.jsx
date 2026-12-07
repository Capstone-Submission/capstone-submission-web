import { useState } from 'react'
import useApiResource from '../useApiResource.js'
import { adminRequest, queryString } from './api.js'
import {
  FormActions,
  Modal,
  Notice,
  Pagination,
  ResourceState,
} from './components.jsx'

function StudentCandidates({
  periodId,
  selectedStudents,
  onToggle,
}) {
  const [keyword, setKeyword] = useState('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const candidates = useApiResource(
    `/admin/groups/candidates?${queryString({
      period_id: periodId,
      keyword: search,
      page,
      limit: 20,
    })}`,
  )

  function applySearch() {
    setSearch(keyword.trim())
    setPage(1)
  }

  return (
    <div>
      <div className="admin-candidate-search">
        <label htmlFor="group-student-search">Find active unassigned students</label>
        <div>
          <input
            id="group-student-search"
            type="search"
            value={keyword}
            onChange={(event) => setKeyword(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault()
                applySearch()
              }
            }}
            placeholder="Search name or student ID"
          />
          <button type="button" onClick={applySearch}>
            Search
          </button>
        </div>
      </div>

      <ResourceState resource={candidates} />
      {candidates.payload && (
        <>
          {candidates.payload.data.length ? (
            <ul className="admin-group-student-list">
              {candidates.payload.data.map((student) => (
                <li key={student.id}>
                  <label className="admin-checkbox">
                    <input
                      type="checkbox"
                      checked={Boolean(selectedStudents[student.id])}
                      onChange={() => onToggle(student)}
                    />
                    <span>
                      <strong>{student.name}</strong>
                      <span className="admin-cell-secondary">
                        {student.student_staff_id}
                        {student.study_program
                          ? ` · ${student.study_program}`
                          : ''}
                      </span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          ) : (
            <p className="admin-help">
              No unassigned active students found for this academic period.
            </p>
          )}
          <Pagination
            pagination={candidates.payload.pagination}
            onPage={setPage}
          />
        </>
      )}
    </div>
  )
}

export default function GroupEditor({
  project,
  periods,
  staff,
  onClose,
  onSaved,
}) {
  const isAddingMembers = Boolean(project)
  const currentMembers = project?.members || []
  const currentLeader = project?.members?.find((member) => member.is_leader)
  const hasCurrentLeader = Boolean(currentLeader)
  const [periodId, setPeriodId] = useState(project?.period.id || '')
  const [selectedStudents, setSelectedStudents] = useState({})
  const [removedStudentIds, setRemovedStudentIds] = useState({})
  const [leaderId, setLeaderId] = useState(currentLeader?.id || '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const remainingMembers = currentMembers.filter(
    (member) => !removedStudentIds[member.id],
  )
  let leaderAssignmentHelp = ''
  if (isAddingMembers) {
    const selectedLeader = currentMembers.find(
      (member) => member.id === leaderId,
    ) || selectedStudents[leaderId]
    if (
      currentLeader &&
      leaderId === currentLeader.id &&
      !removedStudentIds[currentLeader.id]
    ) {
      leaderAssignmentHelp = `${currentLeader.name} remains the group leader.`
    } else if (selectedLeader && !removedStudentIds[leaderId]) {
      leaderAssignmentHelp = `${selectedLeader.name} will become the group leader.`
    } else if (
      currentLeader &&
      !removedStudentIds[currentLeader.id]
    ) {
      leaderAssignmentHelp = `${currentLeader.name} remains the group leader.`
    } else if (
      currentLeader &&
      remainingMembers.length + Object.keys(selectedStudents).length > 0
    ) {
      leaderAssignmentHelp =
        'Choose a replacement leader before saving this change.'
    } else if (currentLeader) {
      leaderAssignmentHelp = 'The group will have no members or leader.'
    } else {
      leaderAssignmentHelp =
        'Choose an existing member or a newly added student. If none is selected, the first newly added student becomes leader.'
    }
  }

  function toggleMemberRemoval(member) {
    const next = { ...removedStudentIds }
    if (next[member.id]) {
      delete next[member.id]
      if (!leaderId && member.is_leader) setLeaderId(member.id)
    } else {
      next[member.id] = true
      if (leaderId === member.id) {
        setLeaderId(
          currentLeader &&
            currentLeader.id !== member.id &&
            !removedStudentIds[currentLeader.id]
            ? currentLeader.id
            : '',
        )
      }
    }
    setRemovedStudentIds(next)
    setError(null)
  }

  function toggleStudent(student) {
    const next = { ...selectedStudents }
    if (next[student.id]) {
      delete next[student.id]
      if (leaderId === student.id) {
        setLeaderId(currentLeader
          ? removedStudentIds[currentLeader.id]
            ? ''
            : currentLeader.id
          : Object.keys(next)[0] || '')
      }
    } else {
      if (Object.keys(next).length >= 100) {
        setError(new Error('A group can contain at most 100 students.'))
        return
      }
      next[student.id] = student
      if (!leaderId && !hasCurrentLeader) setLeaderId(student.id)
    }
    setError(null)
    setSelectedStudents(next)
  }

  async function submit(event) {
    event.preventDefault()
    const studentIds = Object.keys(selectedStudents)
    const removeStudentIds = Object.keys(removedStudentIds)
    const leaderIsBeingRemoved = removeStudentIds.includes(leaderId)
    const resultingMemberCount =
      currentMembers.length - removeStudentIds.length + studentIds.length
    if (
      isAddingMembers &&
      currentLeader &&
      removeStudentIds.includes(currentLeader.id) &&
      resultingMemberCount > 0 &&
      (!leaderId || leaderIsBeingRemoved)
    ) {
      setError(
        new Error(
          'Choose a replacement leader before unassigning the current leader.',
        ),
      )
      return
    }
    const leaderChanged =
      isAddingMembers &&
      leaderId &&
      !leaderIsBeingRemoved &&
      leaderId !== currentLeader?.id
    if (
      isAddingMembers &&
      !studentIds.length &&
      !removeStudentIds.length &&
      !leaderChanged
    ) {
      setError(
        new Error(
          'Add or unassign students, or choose a different group leader.',
        ),
      )
      return
    }
    if (studentIds.length > 0 && !leaderId && !isAddingMembers) {
      setError(
        new Error('Choose a group leader from the selected students.'),
      )
      return
    }

    const form = new FormData(event.currentTarget)
    setBusy(true)
    setError(null)
    try {
      const result = await adminRequest(
        isAddingMembers
          ? `/admin/groups/${project.id}/members`
          : '/admin/groups',
        {
          method: 'POST',
          body: isAddingMembers
            ? {
                student_ids: studentIds,
              remove_student_ids: removeStudentIds,
                leader_id: leaderId || null,
              }
            : {
                title: String(form.get('title')).trim(),
                team_name: String(form.get('team_name')).trim(),
                period_id: periodId,
                advisor_id: form.get('advisor_id') || null,
                student_ids: studentIds,
                leader_id: leaderId || null,
              },
        },
      )
      onSaved(
        isAddingMembers
          ? 'Group updated.'
          : studentIds.length
            ? 'Group project created and students assigned.'
            : 'Empty group project created.',
        result.data,
      )
    } catch (failure) {
      setError(failure)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      title={isAddingMembers ? 'Assign students to group' : 'Create group project'}
      busy={busy}
      onClose={onClose}
    >
      {isAddingMembers && (
        <p className="admin-help">
          {project.team_name || project.title} · {project.period.academic_year}
        </p>
      )}
      <form className="admin-form" onSubmit={submit}>
        <Notice error={error} />
        {isAddingMembers && (
          <section
            className="admin-group-current-members"
            aria-labelledby="current-group-members-title"
          >
            <div className="admin-group-current-members-heading">
              <h3 id="current-group-members-title">Current members</h3>
              <span>{currentMembers.length}</span>
            </div>
            {currentMembers.length || Object.keys(selectedStudents).length ? (
              <ul>
                {currentMembers.map((member) => (
                  <li key={member.id}>
                    <label className="admin-checkbox">
                      <input
                        type="radio"
                        name="group-member-leader"
                        value={member.id}
                        checked={
                          leaderId === member.id &&
                          !removedStudentIds[member.id]
                        }
                        disabled={Boolean(removedStudentIds[member.id])}
                        onChange={() => setLeaderId(member.id)}
                      />
                      <span>{member.name}</span>
                    </label>
                    <span className="admin-group-member-status">
                      {removedStudentIds[member.id]
                        ? 'Will be unassigned'
                        : member.is_leader
                          ? 'Leader'
                          : 'Member'}
                    </span>
                    <button
                      type="button"
                      className={`admin-link-button${removedStudentIds[member.id] ? '' : ' admin-danger'}`}
                      onClick={() => toggleMemberRemoval(member)}
                    >
                      {removedStudentIds[member.id] ? 'Undo' : 'Unassign'}
                    </button>
                  </li>
                ))}
                {Object.values(selectedStudents).map((student) => (
                  <li key={student.id}>
                    <label className="admin-checkbox">
                      <input
                        type="radio"
                        name="group-member-leader"
                        value={student.id}
                        checked={leaderId === student.id}
                        onChange={() => setLeaderId(student.id)}
                      />
                      <span>{student.name}</span>
                    </label>
                    <span>To be added</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="admin-help">No students are assigned yet.</p>
            )}
            <p className="admin-help">{leaderAssignmentHelp}</p>
          </section>
        )}
        {!isAddingMembers && (
          <>
            <div className="admin-form-grid">
              <div>
                <label htmlFor="group-team-name">Group name</label>
                <input
                  id="group-team-name"
                  name="team_name"
                  required
                  maxLength={150}
                />
              </div>
              <div>
                <label htmlFor="group-project-title">Project title</label>
                <input
                  id="group-project-title"
                  name="title"
                  required
                  maxLength={255}
                />
              </div>
            </div>
            <div className="admin-form-grid">
              <div>
                <label htmlFor="group-period">Academic period</label>
                <select
                  id="group-period"
                  value={periodId}
                  onChange={(event) => {
                    setPeriodId(event.target.value)
                    setSelectedStudents({})
                    setLeaderId('')
                    setError(null)
                  }}
                  required
                >
                  <option value="">Select an academic period</option>
                  {periods.map((period) => (
                    <option key={period.id} value={period.id}>
                      {period.academic_year}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="group-advisor">Advisor (optional)</label>
                <select id="group-advisor" name="advisor_id" defaultValue="">
                  <option value="">Not assigned</option>
                  {staff.map((advisor) => (
                    <option key={advisor.id} value={advisor.id}>
                      {advisor.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <p className="admin-help">
              Students are optional. You can assign them later from the Groups
              &amp; Projects page.
            </p>
          </>
        )}

        {periodId ? (
          <StudentCandidates
            periodId={periodId}
            selectedStudents={selectedStudents}
            onToggle={toggleStudent}
          />
        ) : (
          <p className="admin-help">
            Select an academic period to find available students.
          </p>
        )}

        {Object.keys(selectedStudents).length > 0 && !isAddingMembers && (
          <div>
            <label htmlFor="group-leader">Group leader</label>
            <select
              id="group-leader"
              value={leaderId}
              onChange={(event) => setLeaderId(event.target.value)}
              required
            >
              <option value="">Select a leader</option>
              {Object.values(selectedStudents).map((student) => (
                <option key={student.id} value={student.id}>
                  {student.name} · {student.student_staff_id}
                </option>
              ))}
            </select>
            <p className="admin-help">
              The leader can submit group forms; all selected students become
              members of this project.
            </p>
          </div>
        )}

        <p className="admin-help">
          Selected students: {Object.keys(selectedStudents).length} / 100
        </p>

        <FormActions
          busy={busy}
          onCancel={onClose}
          label={isAddingMembers ? 'Update group' : 'Create group'}
        />
      </form>
    </Modal>
  )
}
