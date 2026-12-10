import { useState } from 'react'
import { apiBlob } from '../api.js'
import GroupEditor from './GroupEditor.jsx'
import { adminRequest, formatDate, queryString, statusNames } from './api.js'
import {
  addDaysWibInput,
  formatWibDate,
  isoToWibInput,
  wibInputToIso,
} from './wib.js'
import useApiResource from '../useApiResource.js'
import {
  EmptyRow,
  FormActions,
  Modal,
  Notice,
  Pagination,
  ResourceState,
} from './components.jsx'

const STAGE_STATUS_LABELS = {
  not_started: 'Not started',
  draft: 'Draft',
  submitted: 'Submitted',
  revision_needed: 'Revision needed',
  approved: 'Approved',
}

function formatStatus(value) {
  return (
    STAGE_STATUS_LABELS[value] ||
    statusNames[value] ||
    value.replace(/_/g, ' ')
  )
}

async function openProtectedDocument(docId) {
  const blob = await apiBlob(`/documents/${docId}/file`)
  const blobUrl = URL.createObjectURL(blob)
  window.open(blobUrl, '_blank', 'noopener,noreferrer')
  setTimeout(() => URL.revokeObjectURL(blobUrl), 60000)
}

function ProjectEditor({ project, mode, staff, onClose, onSaved }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  async function submit(event) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const status = form.get('status')
    const unpublish = status === 'unpublish'
    const path = `/admin/projects/${project.id}/${mode === 'advisor' ? 'advisor' : unpublish ? 'unpublish' : 'status'}`
    const body =
      mode === 'advisor'
        ? { advisor_id: form.get('advisor_id') }
        : unpublish
          ? { reason: String(form.get('reason') || '').trim() }
          : { status, reason: String(form.get('reason') || '').trim() }
    setBusy(true)
    setError(null)
    try {
      await adminRequest(path, { method: unpublish ? 'POST' : 'PATCH', body })
      onSaved(
        mode === 'advisor'
          ? 'Project advisor updated.'
          : 'Project status updated.',
      )
    } catch (failure) {
      setError(failure)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      title={mode === 'advisor' ? 'Change advisor' : 'Override project status'}
      busy={busy}
      onClose={onClose}
    >
      <p className="admin-help">{project.title}</p>
      <form className="admin-form" onSubmit={submit}>
        <Notice error={error} />
        {mode === 'advisor' ? (
          <div>
            <label htmlFor="project-advisor">Project advisor</label>
            <select
              id="project-advisor"
              name="advisor_id"
              defaultValue={
                staff.some((person) => person.id === project.advisor?.id)
                  ? project.advisor.id
                  : ''
              }
              required
            >
              <option value="">Select an active advisor</option>
              {staff.map((person) => (
                <option key={person.id} value={person.id}>
                  {person.name}
                </option>
              ))}
            </select>
          </div>
        ) : (
          <>
            <div>
              <label htmlFor="project-status">New status</label>
              <select
                id="project-status"
                name="status"
                required
                defaultValue=""
              >
                <option value="">Select a status</option>
                {Object.entries(statusNames).map(([value, label]) => (
                  <option key={value} value={value}>
                    {value === 'approved' ? 'Approve and publish' : label}
                  </option>
                ))}
                {project.is_published && (
                  <option value="unpublish">Take down from catalog</option>
                )}
              </select>
            </div>
            <div>
              <label htmlFor="project-reason">Reason for change</label>
              <textarea
                id="project-reason"
                name="reason"
                required
                maxLength={2000}
                rows={3}
              />
            </div>
            <p className="admin-help">
              Approving and publishing makes the project visible in the catalog.
              All changes are recorded in the audit log.
            </p>
          </>
        )}
        <FormActions busy={busy} onCancel={onClose} />
      </form>
    </Modal>
  )
}

function ProjectHistory({ project, onClose }) {
  const history = useApiResource(`/admin/projects/${project.id}/history`)
  return (
    <Modal title="Project administration history" onClose={onClose}>
      <p className="admin-help">{project.title}</p>
      <ResourceState resource={history} />
      {history.payload && (
        <ul className="admin-history">
          {!history.payload.data.length && (
            <li>No changes have been made from the Admin panel.</li>
          )}
          {history.payload.data.map((entry) => (
            <li key={entry.id}>
              <strong>
                {entry.action === 'projects.status_overridden'
                  ? 'Status updated'
                  : 'Advisor changed'}
              </strong>
              <span className="admin-cell-secondary">
                {entry.actor_name} — {formatDate(entry.created_at)}
              </span>
              {entry.details.reason && <p>{entry.details.reason}</p>}
              <details>
                <summary>View changes</summary>
                <pre>{JSON.stringify(entry.details, null, 2)}</pre>
              </details>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  )
}

function ExtendDeadlineModal({ projectId, stage, onClose, onExtended }) {
  const [newDeadline, setNewDeadline] = useState(() =>
    isoToWibInput(
      stage.deadline || new Date(Date.now() + 7 * 86400000).toISOString(),
    ),
  )
  const [newHardDeadline, setNewHardDeadline] = useState(() =>
    isoToWibInput(stage.hard_deadline) ||
    addDaysWibInput(
      isoToWibInput(
        stage.deadline || new Date(Date.now() + 7 * 86400000).toISOString(),
      ),
      7,
    ),
  )
  const [hardTouched, setHardTouched] = useState(false)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  function handleSoftChange(value) {
    setError(null)
    setNewDeadline(value)
    if (!hardTouched) {
      setNewHardDeadline(addDaysWibInput(value, 7))
    }
  }

  async function submit(event) {
    event.preventDefault()
    if (!newDeadline) {
      setError(new Error('Select an extension date and time (WIB).'))
      return
    }
    if (!reason.trim()) {
      setError(new Error('An extension reason is required.'))
      return
    }
    const iso = wibInputToIso(newDeadline)
    const hardIso = newHardDeadline ? wibInputToIso(newHardDeadline) : null
    if (stage.deadline && new Date(iso) < new Date(stage.deadline)) {
      setError(
        new Error(
          'The new soft deadline cannot be earlier than the current soft deadline.',
        ),
      )
      return
    }
    if (hardIso && new Date(hardIso) < new Date(iso)) {
      setError(
        new Error(
          'The new hard deadline cannot be earlier than the new soft deadline.',
        ),
      )
      return
    }
    const resolvedHardMs = hardIso
      ? new Date(hardIso).getTime()
      : new Date(iso).getTime() + 7 * 86400000
    const softAdvanced =
      !stage.deadline || new Date(iso) > new Date(stage.deadline)
    const hardAdvanced =
      !stage.hard_deadline ||
      resolvedHardMs > new Date(stage.hard_deadline).getTime()
    if (!softAdvanced && !hardAdvanced) {
      setError(
        new Error(
          'Extend the soft or hard deadline beyond its current value.',
        ),
      )
      return
    }

    setBusy(true)
    setError(null)
    try {
      await adminRequest(
        `/admin/groups/${projectId}/stages/${stage.stage_no}/extension`,
        {
          method: 'POST',
          body: {
            new_deadline: iso,
            ...(hardIso ? { new_hard_deadline: hardIso } : {}),
            reason: reason.trim(),
          },
        },
      )
      onExtended(
        `Deadlines and upload cutoff for Form ${stage.stage_no} extended.`,
      )
    } catch (failure) {
      setError(failure)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      title={`Extend Form ${stage.stage_no} deadlines`}
      busy={busy}
      onClose={onClose}
    >
      <p className="admin-help">
        Current soft deadline: <strong>{formatWibDate(stage.deadline)}</strong>
        <br />
        Current hard deadline:{' '}
        <strong>{formatWibDate(stage.hard_deadline)}</strong>
      </p>
      <form className="admin-form" onSubmit={submit}>
        <Notice error={error} />
        <div>
          <label htmlFor="ext-deadline">New soft deadline (WIB)</label>
          <input
            id="ext-deadline"
            type="datetime-local"
            required
            value={newDeadline}
            onChange={(event) => handleSoftChange(event.target.value)}
          />
        </div>
        <div>
          <label htmlFor="ext-hard-deadline">
            New hard deadline / upload cutoff (WIB)
          </label>
          <input
            id="ext-hard-deadline"
            type="datetime-local"
            value={newHardDeadline}
            min={newDeadline || undefined}
            onChange={(event) => {
              setError(null)
              setHardTouched(Boolean(event.target.value))
              setNewHardDeadline(event.target.value)
            }}
          />
          <p className="admin-help">
            Defaults to 7 days after the new soft deadline, allowing the group
            to submit files during the extension.
          </p>
        </div>
        <div>
          <label htmlFor="ext-reason">Reason for extension</label>
          <textarea
            id="ext-reason"
            rows={3}
            maxLength={2000}
            required
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            placeholder="e.g. Technical issues or a team member's medical leave"
          />
        </div>
        <p className="admin-help">
          The extension only changes the penalty calculation for forms that
          have not been submitted. Previously submitted late forms retain their
          original history.
        </p>
        <FormActions
          busy={busy}
          onCancel={onClose}
          label="Confirm extension"
        />
      </form>
    </Modal>
  )
}

function TakeDownModal({ project, onClose, onSaved }) {
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  async function submit(event) {
    event.preventDefault()
    if (!reason.trim()) {
      setError(new Error('A take-down reason is required.'))
      return
    }
    setBusy(true)
    setError(null)
    try {
      await adminRequest(`/admin/projects/${project.id}/take-down`, {
        method: 'POST',
        body: { reason: reason.trim() },
      })
      onSaved('Project removed from the public catalog.')
    } catch (failure) {
      setError(failure)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal title="Take down published project" busy={busy} onClose={onClose}>
      <p className="admin-help">{project.title}</p>
      <form className="admin-form" onSubmit={submit}>
        <Notice error={error} />
        <div>
          <label htmlFor="td-reason">Reason for take down</label>
          <textarea
            id="td-reason"
            rows={3}
            maxLength={2000}
            required
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
        </div>
        <FormActions
          busy={busy}
          onCancel={onClose}
          label="Take down project"
        />
      </form>
    </Modal>
  )
}

function GroupProjectDetailModal({ projectId, onClose, onUpdated }) {
  const detail = useApiResource(`/admin/groups/${projectId}`)
  const [selectedStageNo, setSelectedStageNo] = useState(1)
  const [extendingStage, setExtendingStage] = useState(null)
  const [takingDown, setTakingDown] = useState(false)
  const [docError, setDocError] = useState(null)
  const [notice, setNotice] = useState('')

  const data = detail.payload?.data
  const activeStage =
    data?.stages?.find((item) => item.stage_no === selectedStageNo) ||
    data?.stages?.[0]
  const criteria = data?.peer_review?.questionnaire?.criteria || []
  const ratingCriteria = criteria.filter((c) => (c.type || 'rating') !== 'essay')
  const essayCriteria = criteria.filter((c) => c.type === 'essay')

  async function handleViewDoc(docId) {
    setDocError(null)
    try {
      await openProtectedDocument(docId)
    } catch (failure) {
      setDocError(failure)
    }
  }

  return (
    <Modal title="Group & project details" busy={false} onClose={onClose}>
      <ResourceState resource={detail} />
      <Notice error={docError} message={notice} />

      {data && (
        <div className="admin-group-detail">
          <div className="admin-group-header">
            <div>
              <h3>{data.project.title}</h3>
              <p className="admin-help">
                Team: <strong>{data.project.team_name || 'Not provided'}</strong>{' '}
                • Advisor:{' '}
                <strong>
                  {data.project.advisor?.name || 'Not assigned'}
                </strong>{' '}
                • Academic year {data.project.period.academic_year}
              </p>
            </div>
            {data.project.is_published && (
              <button
                type="button"
                className="admin-danger"
                onClick={() => setTakingDown(true)}
              >
                Take down
              </button>
            )}
          </div>

          <div className="admin-group-members">
            <strong>Team members:</strong>{' '}
            {data.project.members
              .map((m) => `${m.name}${m.is_leader ? ' (Leader)' : ''}`)
              .join(', ')}
            {data.project.github_url &&
              /^https?:\/\//i.test(data.project.github_url) && (
                <div style={{ marginTop: '6px' }}>
                  <strong>GitHub / Source code:</strong>{' '}
                  <a
                    href={data.project.github_url}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {data.project.github_url}
                  </a>
                </div>
              )}
          </div>

          <div className="admin-stage-tabs" role="tablist" aria-label="Select a form">
            {data.stages.map((stage) => (
              <button
                key={stage.stage_no}
                type="button"
                role="tab"
                aria-selected={stage.stage_no === selectedStageNo}
                className={
                  stage.stage_no === selectedStageNo ? 'admin-primary' : ''
                }
                onClick={() => setSelectedStageNo(stage.stage_no)}
              >
                Form {stage.stage_no}
                {(stage.penalty.applied || stage.overdue) && (
                  <span className="admin-late-dot" title="Late" />
                )}
              </button>
            ))}
          </div>

          {activeStage && (
            <div className="admin-stage-panel">
              <div className="admin-section-heading">
                <div>
                  <strong>
                    Form {activeStage.stage_no}: {activeStage.name}
                  </strong>
                  <p className="admin-help">
                    Status:{' '}
                    <span
                      className={`admin-status-label ${['approved', 'published'].includes(activeStage.status) ? 'is-success' : ''} ${activeStage.status === 'revision_needed' ? 'is-danger' : ''}`}
                    >
                      {STAGE_STATUS_LABELS[activeStage.status] ||
                        activeStage.status}
                    </span>{' '}
                    {activeStage.locked && '• Locked'}
                    {activeStage.past_hard_deadline &&
                      ' • Uploads closed (past the hard deadline)'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setExtendingStage(activeStage)}
                >
                  Extend deadlines
                </button>
              </div>

              <div className="admin-stage-meta-grid">
                <div>
                  <span className="admin-cell-secondary">
                    Soft &amp; Hard deadline
                  </span>
                  <strong>Soft: {formatWibDate(activeStage.deadline)}</strong>
                  <span className="admin-cell-secondary">
                    Hard (upload cutoff):{' '}
                    <strong>{formatWibDate(activeStage.hard_deadline)}</strong>
                  </span>
                  {activeStage.deadline_source && (
                    <span className="admin-cell-secondary">
                      Sumber:{' '}
                      {activeStage.deadline_source === 'extension'
                        ? 'Group extension'
                        : 'Period deadline'}
                    </span>
                  )}
                </div>
                <div>
                  <span className="admin-cell-secondary">Deadline status</span>
                  {activeStage.past_hard_deadline ? (
                    <strong className="admin-danger">
                      Uploads closed (past the hard deadline)
                    </strong>
                  ) : activeStage.penalty.applied ? (
                    <strong className="admin-danger">
                      Late — {activeStage.penalty.percent}% penalty
                    </strong>
                  ) : activeStage.overdue ? (
                    <strong className="admin-danger">
                      Past soft deadline (projected penalty:{' '}
                      {activeStage.penalty.percent}%)
                    </strong>
                  ) : (
                    <strong>On time (0%)</strong>
                  )}
                </div>
              </div>

              <div className="admin-subsection">
                <strong>
                  Documents ({activeStage.documents.length})
                  {activeStage.checklist && (
                    <span className="admin-cell-secondary">
                      {' '}
                      • Required checklist: {activeStage.checklist.completed_count}/
                      {activeStage.checklist.required_count} complete
                    </span>
                  )}
                </strong>
                {activeStage.checklist?.items?.length > 0 && (
                  <div className="admin-stage-chips">
                    {activeStage.checklist.items.map((item) => (
                      <span
                        key={`${item.doc_type}:${item.member_id || 'group'}`}
                        className={`admin-status-label ${item.complete ? 'is-success' : ''}`}
                      >
                        {item.doc_type}
                        {item.member_name ? ` (${item.member_name})` : ''}:{' '}
                        {item.complete ? 'Complete' : 'Missing'}
                      </span>
                    ))}
                  </div>
                )}
                {activeStage.documents.length === 0 ? (
                  <p className="admin-help">No active documents.</p>
                ) : (
                  <ul className="admin-doc-list">
                    {activeStage.documents.map((doc) => (
                      <li key={doc.id}>
                        <div>
                          <span>{doc.original_name || doc.doc_type}</span>
                          <span className="admin-cell-secondary">
                            v{doc.version} •{' '}
                            {doc.size_bytes
                              ? `${(doc.size_bytes / (1024 * 1024)).toFixed(2)} MB`
                              : 'size unavailable'}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleViewDoc(doc.id)}
                        >
                          Open file
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="admin-subsection">
                <strong>
                  Riwayat perpanjangan ({activeStage.extensions.length})
                </strong>
                {activeStage.extensions.length === 0 ? (
                  <p className="admin-help">No deadline extensions.</p>
                ) : (
                  <ul className="admin-history">
                    {activeStage.extensions.map((ext) => (
                      <li key={ext.id}>
                        <strong>
                          Soft: {formatWibDate(ext.new_deadline)}
                          {ext.new_hard_deadline
                            ? ` · Hard: ${formatWibDate(ext.new_hard_deadline)}`
                            : ''}
                        </strong>
                        <span className="admin-cell-secondary">
                          By {ext.granted_by_name || 'Admin'}
                        </span>
                        <p>{ext.reason}</p>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="admin-subsection">
                <strong>Status history ({activeStage.history.length})</strong>
                {activeStage.history.length === 0 ? (
                  <p className="admin-help">No status changes.</p>
                ) : (
                  <ul className="admin-history">
                    {activeStage.history.map((entry) => (
                      <li key={entry.id}>
                        <strong>
                          {formatStatus(entry.from_status)} →{' '}
                          {formatStatus(entry.to_status)}
                        </strong>
                        <span className="admin-cell-secondary">
                          {entry.changed_by_name || 'System'} —{' '}
                          {formatWibDate(entry.created_at)}
                        </span>
                        {entry.note && <p>{entry.note}</p>}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}

          {data.change_requests.length > 0 && (
            <div className="admin-subsection">
              <strong>
                Revision requests after publication (
                {data.change_requests.length})
              </strong>
              <ul className="admin-history">
                {data.change_requests.map((cr) => (
                  <li key={cr.id}>
                    <strong>{cr.status.toUpperCase()}</strong> —{' '}
                    {cr.requested_by_name}
                    <p>{cr.reason}</p>
                    {cr.review_note && (
                      <span className="admin-cell-secondary">
                        Note: {cr.review_note}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {data.peer_review?.questionnaire && (
            <div className="admin-subsection">
              <strong>
                Peer review summary ({data.peer_review.questionnaire.title})
              </strong>
              {data.peer_review.summary.length === 0 ? (
                <p className="admin-help">No team members.</p>
              ) : (
                <ul className="admin-doc-list">
                  {data.peer_review.summary.map((member) => (
                    <li key={member.user_id}>
                      <div>
                        <span>{member.name}</span>
                        <span className="admin-cell-secondary">
                          {member.response_count} reviews
                        </span>
                      </div>
                      <strong>
                        {member.overall_average != null
                          ? `Average: ${member.overall_average}`
                          : 'Not rated'}
                      </strong>
                    </li>
                  ))}
                </ul>
              )}

              {data.peer_review.responses?.length > 0 && (
                <details>
                  <summary>
                    View review details &amp; essay answers (
                    {data.peer_review.responses.length})
                  </summary>
                  <ul className="admin-history">
                    {data.peer_review.responses.map((resp) => (
                      <li key={resp.id}>
                        <strong>
                          {resp.reviewer_name} → {resp.reviewed_user_name}
                        </strong>
                        {ratingCriteria.length > 0 && (
                          <div className="admin-stage-chips">
                            {ratingCriteria.map((criterion) => (
                              <span
                                key={criterion.key}
                                className="admin-status-label"
                              >
                                {criterion.label}:{' '}
                                {resp.scores?.[criterion.key] ?? '-'}
                              </span>
                            ))}
                          </div>
                        )}
                        {essayCriteria.map((criterion) =>
                          resp.answers?.[criterion.key] ? (
                            <p key={criterion.key}>
                              <strong>{criterion.label}:</strong>{' '}
                              {resp.answers[criterion.key]}
                            </p>
                          ) : null,
                        )}
                        {resp.comments && (
                          <p className="admin-cell-secondary">
                            Comments: {resp.comments}
                          </p>
                        )}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </div>
          )}
        </div>
      )}

      {extendingStage && (
        <ExtendDeadlineModal
          projectId={projectId}
          stage={extendingStage}
          onClose={() => setExtendingStage(null)}
          onExtended={(text) => {
            setExtendingStage(null)
            setNotice(text)
            detail.reload()
            onUpdated()
          }}
        />
      )}

      {takingDown && data && (
        <TakeDownModal
          project={data.project}
          onClose={() => setTakingDown(false)}
          onSaved={(text) => {
            setTakingDown(false)
            setNotice(text)
            detail.reload()
            onUpdated()
          }}
        />
      )}
    </Modal>
  )
}

export default function ProjectsPage() {
  const [filters, setFilters] = useState({
    page: 1,
    keyword: '',
    advisor_id: '',
    period_id: '',
    status: '',
  })
  const result = useApiResource(`/admin/groups?${queryString(filters)}`)
  const lookup = useApiResource('/admin/lookups')
  const periods = useApiResource('/public/periods')
  const [activeProjectId, setActiveProjectId] = useState(null)
  const [editor, setEditor] = useState(null)
  const [groupEditor, setGroupEditor] = useState(null)
  const [history, setHistory] = useState(null)
  const [message, setMessage] = useState('')

  return (
    <section aria-labelledby="admin-projects-title">
      <div className="admin-section-heading">
        <div>
          <h2 id="admin-projects-title">Capstone Groups &amp; Projects</h2>
          <p>
            Manage groups, advisors, publication status, form progress, late
            penalties, and deadline extensions.
          </p>
        </div>
        <div className="admin-actions">
          <button
            type="button"
            className="admin-primary"
            disabled={!periods.payload?.data?.length}
            onClick={() => {
              setMessage('')
              setGroupEditor({ project: null })
            }}
          >
            Create group
          </button>
        </div>
      </div>

      <form
        className="admin-filters"
        onSubmit={(event) => {
          event.preventDefault()
          setFilters({
            page: 1,
            ...Object.fromEntries(new FormData(event.currentTarget)),
          })
        }}
      >
        <div className="admin-search">
          <label htmlFor="projects-keyword">Project title or team</label>
          <input
            id="projects-keyword"
            type="search"
            name="keyword"
            placeholder="Search groups or projects"
          />
        </div>
        <div>
          <label htmlFor="projects-advisor">Advisor</label>
          <select id="projects-advisor" name="advisor_id">
            <option value="">All advisors</option>
            {(lookup.payload?.data.staff || []).map((person) => (
              <option key={person.id} value={person.id}>
                {person.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="projects-period">Academic year</label>
          <select id="projects-period" name="period_id">
            <option value="">All academic years</option>
            {(periods.payload?.data || []).map((period) => (
              <option key={period.id} value={period.id}>
                {period.academic_year}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="projects-status">Status</label>
          <select id="projects-status" name="status">
            <option value="">All statuses</option>
            {Object.entries(statusNames).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </div>
        <button type="submit">Search</button>
      </form>

      <Notice message={message} />
      <ResourceState resource={result} />
      <Notice error={lookup.error} retry={lookup.reload} />
      <Notice error={periods.error} retry={periods.reload} />
      {periods.payload && !periods.payload.data.length && (
        <p className="admin-help">
          Create an academic period before creating a group project.
        </p>
      )}

      {result.payload && (
        <>
          <div
            className="admin-table-wrap"
            tabIndex={0}
            role="region"
            aria-label="Capstone groups and projects table"
          >
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Group &amp; Project</th>
                  <th>Advisor</th>
                  <th>Status</th>
                  <th>Forms &amp; Penalties</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {!result.payload.data.length && <EmptyRow columns={5} />}
                {result.payload.data.map((group) => (
                  <tr key={group.id}>
                    <td>
                      <strong>{group.title}</strong>
                      <span className="admin-cell-secondary">
                        {group.team_name || 'Unnamed team'} • Academic year{' '}
                        {group.period.academic_year}
                      </span>
                      {group.members?.length > 0 && (
                        <span className="admin-cell-secondary">
                          Members:{' '}
                          {group.members.map((m) => m.name).join(', ')}
                        </span>
                      )}
                    </td>
                    <td>
                      {group.advisor?.name || 'Not assigned'}
                      {group.advisor && !group.advisor.is_active && (
                        <span className="admin-cell-secondary admin-danger">
                          Inactive account
                        </span>
                      )}
                    </td>
                    <td>
                      <span
                        className={`admin-status-label ${group.is_published || group.status === 'published' || group.status === 'approved' ? 'is-success' : ''} ${group.status === 'revision_needed' ? 'is-danger' : ''}`}
                      >
                        {statusNames[group.status] || group.status}
                      </span>
                      <span className="admin-cell-secondary">
                        {group.is_published
                          ? 'Visible in catalog'
                          : 'Not published'}
                      </span>
                    </td>
                    <td>
                      <div className="admin-stage-chips">
                        {group.stages.map((stage) => (
                          <span
                            key={stage.stage_no}
                            className={`admin-status-label ${stage.status === 'approved' ? 'is-success' : ''} ${stage.status === 'revision_needed' ? 'is-danger' : ''} ${stage.penalty.applied || stage.overdue ? 'is-late' : ''}`}
                            title={`Form ${stage.stage_no}: ${STAGE_STATUS_LABELS[stage.status] || stage.status}`}
                          >
                            F{stage.stage_no}:{' '}
                            {STAGE_STATUS_LABELS[stage.status] || stage.status}
                            {stage.penalty.applied
                              ? ` (-${stage.penalty.percent}%)`
                              : stage.overdue
                                ? ' (Late)'
                                : ''}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td>
                      <div className="admin-row-actions">
                        <button
                          type="button"
                          className="admin-primary"
                          onClick={() => {
                            setMessage('')
                            setActiveProjectId(group.id)
                          }}
                        >
                          Details &amp; Forms
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setMessage('')
                            setGroupEditor({ project: group })
                          }}
                          aria-label={`Assign students to ${group.team_name || group.title}`}
                        >
                          Assign students
                        </button>
                        <button
                          type="button"
                          disabled={!lookup.payload}
                          onClick={() => {
                            setMessage('')
                            setEditor({ project: group, mode: 'advisor' })
                          }}
                          aria-label={`Change advisor for ${group.title}`}
                        >
                          Advisor
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setMessage('')
                            setEditor({ project: group, mode: 'status' })
                          }}
                          aria-label={`Change status for ${group.title}`}
                        >
                          Status
                        </button>
                        <button
                          type="button"
                          onClick={() => setHistory(group)}
                          aria-label={`History for ${group.title}`}
                        >
                          History
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination
            pagination={result.payload.pagination}
            onPage={(page) => setFilters((previous) => ({ ...previous, page }))}
          />
        </>
      )}

      {activeProjectId && (
        <GroupProjectDetailModal
          projectId={activeProjectId}
          onClose={() => setActiveProjectId(null)}
          onUpdated={result.reload}
        />
      )}

      {groupEditor && (
        <GroupEditor
          project={groupEditor.project}
          periods={periods.payload?.data || []}
          staff={lookup.payload?.data.staff || []}
          onClose={() => setGroupEditor(null)}
          onSaved={(text) => {
            setGroupEditor(null)
            setMessage(text)
            result.reload()
          }}
        />
      )}

      {editor && (
        <ProjectEditor
          {...editor}
          staff={lookup.payload?.data.staff || []}
          onClose={() => setEditor(null)}
          onSaved={(text) => {
            setEditor(null)
            setMessage(text)
            result.reload()
          }}
        />
      )}

      {history && (
        <ProjectHistory project={history} onClose={() => setHistory(null)} />
      )}
    </section>
  )
}
