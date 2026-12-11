import { useEffect, useId, useRef, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import useApiResource from '../useApiResource.js'
import { apiRequest } from '../api.js'
import {
  Deadline,
  Feedback,
  ProjectTeam,
  StageActivity,
  Status,
} from './components.jsx'
import { fileSize, stageTitles } from './labels.js'
import DocumentList from './DocumentList.jsx'
import './workflow.css'
import { AdvisorFeaturePanels } from './AdvisorFeaturePanels.jsx'
import AdvisorPeerReview from './AdvisorPeerReview.jsx'

function ReviewAttachmentPreview({ file, previewUrl, onRemove, disabled }) {
  const extension = file.name.split('.').pop()?.toUpperCase() || 'FILE'

  return (
    <div className="wf-review-attachment-preview" role="status">
      {previewUrl ? (
        <img src={previewUrl} alt={`Preview of ${file.name}`} />
      ) : (
        <span className="wf-review-file-icon" aria-hidden="true">
          {extension}
        </span>
      )}
      <div className="wf-review-attachment-meta">
        <strong>{file.name}</strong>
        <span>{fileSize(file.size)} · Attachment ready to send</span>
      </div>
      <button
        type="button"
        className="wf-review-attachment-remove"
        onClick={onRemove}
        disabled={disabled}
        aria-label={`Remove attachment ${file.name}`}
      >
        Remove
      </button>
    </div>
  )
}

function ApprovalConfirmation({ open, busy, onCancel, onConfirm }) {
  const dialogRef = useRef(null)
  const titleId = useId()

  useEffect(() => {
    const dialog = dialogRef.current
    if (open && !dialog.open) dialog.showModal()
    else if (!open && dialog.open) dialog.close()
  }, [open])

  return (
    <dialog
      ref={dialogRef}
      className="wf-approval-dialog"
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault()
        onCancel()
      }}
    >
      <h2 id={titleId}>Are you sure?</h2>
      <p>
        Are you sure you want to approve this form? Approval may open the next
        form or publish the project.
      </p>
      <div className="wf-approval-actions">
        <button type="button" onClick={onCancel} disabled={busy}>
          Cancel
        </button>
        <button
          type="button"
          className="wf-approval-confirm"
          onClick={onConfirm}
          disabled={busy}
        >
          Approve form
        </button>
      </div>
    </dialog>
  )
}

function ReviewActions({ stage, canReview, onDone }) {
  const [action, setAction] = useState('comment')
  const [note, setNote] = useState('')
  const [attachment, setAttachment] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [revisionNoteError, setRevisionNoteError] = useState(false)
  const [revisionNoteShake, setRevisionNoteShake] = useState(0)
  const [approvalConfirmationOpen, setApprovalConfirmationOpen] =
    useState(false)
  const noteRef = useRef(null)
  const reviewable = canReview && !stage.locked && stage.status === 'submitted'
  const commentable = Boolean(stage.submission_id)
  const submittedAction = reviewable ? action : 'comment'

  useEffect(
    () => () => {
      if (attachment?.previewUrl) URL.revokeObjectURL(attachment.previewUrl)
    },
    [attachment],
  )

  function showRevisionNoteError() {
    setRevisionNoteError(true)
    setRevisionNoteShake((attempt) => attempt + 1)
    window.requestAnimationFrame(() => noteRef.current?.focus())
  }

  function handleReviewSubmitClick(event) {
    if (submittedAction === 'request-revision' && !note.trim()) {
      event.preventDefault()
      showRevisionNoteError()
    }
  }

  async function submitReview() {
    setBusy(true)
    setError(null)
    try {
      const payload = new FormData()
      if (submittedAction === 'comment') {
        payload.append('body', note.trim())
      } else if (note.trim()) {
        payload.append('note', note.trim())
      }
      if (attachment) payload.append('file', attachment.file)
      const target =
        submittedAction === 'comment'
          ? 'comments'
          : submittedAction === 'request-revision'
            ? 'request-revision'
            : 'approve'
      await apiRequest(`/advisor/stages/${stage.submission_id}/${target}`, {
        method: 'POST',
        body: payload,
      })
      setNote('')
      setAttachment(null)
      setAction('comment')
      onDone()
    } catch (failure) {
      setError(failure)
    } finally {
      setBusy(false)
    }
  }

  function send(event) {
    event.preventDefault()
    if (submittedAction === 'request-revision' && !note.trim()) {
      showRevisionNoteError()
      return
    }
    if (submittedAction === 'approve') {
      setApprovalConfirmationOpen(true)
      return
    }
    void submitReview()
  }

  function confirmApproval() {
    setApprovalConfirmationOpen(false)
    void submitReview()
  }

  return (
    <section className="wf-panel">
      <h2>Advisor review</h2>
      <Feedback error={error} />
      {!canReview && (
        <p>
          Read-only access. Form decisions can only be made by the group's
          advisor or a Super Admin.
        </p>
      )}
      {canReview && !reviewable && (
        <p>
          {stage.status === 'approved'
            ? 'This form has already been approved.'
            : 'A decision is available after the group submits this form.'}
        </p>
      )}
      {reviewable && (
        <p>
          Approval opens the next form. If this is the last active form, the
          project will be published.
        </p>
      )}
      {!stage.checklist.complete && reviewable && (
        <p className="wf-danger">
          Required documents are incomplete. This form cannot be approved until
          all documents have been uploaded.
        </p>
      )}
      {(reviewable || commentable) && (
        <form
          className="wf-form wf-review-form"
          onSubmit={(event) => void send(event)}
        >
          {reviewable && (
            <label>
              Action
              <select
                className={`wf-review-action-select wf-review-action-${action}`}
                value={action}
                onChange={(event) => {
                  setAction(event.target.value)
                  setRevisionNoteError(false)
                }}
                disabled={busy}
              >
                <option
                  className="wf-review-action-option-comment"
                  value="comment"
                >
                  Send comment
                </option>
                <option
                  className="wf-review-action-option-revision"
                  value="request-revision"
                >
                  Request revision
                </option>
                <option
                  className="wf-review-action-option-approve"
                  value="approve"
                  disabled={!stage.checklist.complete}
                >
                  Approve form
                </option>
              </select>
            </label>
          )}
          <label>
            {submittedAction === 'comment'
              ? 'Form comment'
              : submittedAction === 'request-revision'
                ? 'Items to revise'
                : 'Approval note (optional)'}
            <textarea
              ref={noteRef}
              key={
                submittedAction === 'request-revision'
                  ? revisionNoteShake
                  : 'review-note'
              }
              className={
                submittedAction === 'request-revision' && revisionNoteError
                  ? 'wf-review-note-shake'
                  : undefined
              }
              required={submittedAction === 'comment'}
              aria-invalid={
                submittedAction === 'request-revision' && revisionNoteError
              }
              aria-describedby={
                submittedAction === 'request-revision' && revisionNoteError
                  ? 'revision-note-error'
                  : undefined
              }
              rows={4}
              maxLength={2000}
              value={note}
              onChange={(event) => {
                setNote(event.target.value)
                if (event.target.value.trim()) setRevisionNoteError(false)
              }}
              disabled={busy}
            />
          </label>
          {submittedAction === 'request-revision' && revisionNoteError && (
            <p className="wf-danger" id="revision-note-error" role="alert">
              Describe the items to revise before submitting.
            </p>
          )}
          <label>
            Attachment (optional)
            <input
              key={attachment?.file?.name || 'empty-review-attachment'}
              type="file"
              accept=".pdf,.png,.jpg,.jpeg,.webp,.txt,.doc,.docx,application/pdf,image/png,image/jpeg,image/webp,text/plain,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
              disabled={busy}
              onChange={(event) => {
                const file = event.target.files?.[0] || null
                if (file && file.size > 20 * 1024 * 1024) {
                  event.currentTarget.value = ''
                  setError(new Error('Attachments must be 20 MB or smaller.'))
                  setAttachment(null)
                  return
                }
                setError(null)
                setAttachment(
                  file
                    ? {
                        file,
                        previewUrl: file.type.startsWith('image/')
                          ? URL.createObjectURL(file)
                          : null,
                      }
                    : null,
                )
              }}
            />
            <span className="wf-muted">
              Attach a PDF, image, DOC/DOCX, or TXT file · 20 MB maximum
            </span>
          </label>
          {attachment && (
            <ReviewAttachmentPreview
              file={attachment.file}
              previewUrl={attachment.previewUrl}
              onRemove={() => setAttachment(null)}
              disabled={busy}
            />
          )}
          <button
            className={`wf-button wf-review-submit wf-review-submit-${submittedAction}`}
            type="submit"
            onClick={handleReviewSubmitClick}
            disabled={
              busy ||
              (submittedAction === 'comment' && !note.trim()) ||
              (submittedAction === 'approve' && !stage.checklist.complete)
            }
          >
            {busy
              ? 'Saving…'
              : submittedAction === 'approve'
                ? 'Approve form'
                : submittedAction === 'request-revision'
                  ? 'Send revision request'
                  : 'Send comment'}
          </button>
        </form>
      )}
      <ApprovalConfirmation
        open={approvalConfirmationOpen}
        busy={busy}
        onCancel={() => setApprovalConfirmationOpen(false)}
        onConfirm={confirmApproval}
      />
    </section>
  )
}

function ChangeRequests({ requests, canReview, onDone }) {
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  async function decide(event, id) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    const form = new FormData(event.currentTarget)
    try {
      await apiRequest(
        `/advisor/change-requests/${id}/${form.get('decision')}`,
        { method: 'POST', body: { note: form.get('note').trim() } },
      )
      onDone()
    } catch (failure) {
      setError(failure)
    } finally {
      setBusy(false)
    }
  }
  if (!requests.length) return null
  return (
    <section className="wf-panel">
      <h2>Change requests</h2>
      <Feedback error={error} />
      {requests.map((request) => (
        <article key={request.id} className="wf-activity">
          <strong>
            {request.requested_by_name} · {request.status}
          </strong>
          <p>{request.reason}</p>
          {request.review_note && <p>Decision: {request.review_note}</p>}
          {canReview && request.status === 'pending' && (
            <form
              className="wf-form"
              onSubmit={(event) => void decide(event, request.id)}
            >
              <label>
                Decision
                <select name="decision" disabled={busy}>
                  <option value="approve">Approve change</option>
                  <option value="reject">Reject change</option>
                </select>
              </label>
              <label>
                Note
                <textarea
                  name="note"
                  rows={2}
                  maxLength={2000}
                  disabled={busy}
                />
              </label>
              <button type="submit" disabled={busy}>
                Save decision
              </button>
            </form>
          )}
        </article>
      ))}
    </section>
  )
}

export default function AdvisorReview() {
  const { projectId } = useParams()
  const resource = useApiResource(`/advisor/groups/${projectId}`, {
    keepPrevious: true,
  })
  const [search, setSearch] = useSearchParams()
  const requestedView = search.get('view')
  const view = ['forms', 'statement-letter', 'leader-reshuffle'].includes(requestedView)
    ? requestedView
    : 'forms'
  if (resource.error)
    return <Feedback error={resource.error} retry={resource.reload} />
  if (!resource.payload) return <p role="status">Loading group documents…</p>
  const { project, stages, capabilities, upload_limits, change_requests, leader_reshuffle, statement_letter } =
    resource.payload.data
  const stage =
    stages.find((item) => String(item.stage_no) === search.get('form')) ||
    stages.find((item) =>
      item.status === 'submitted',
    ) ||
    stages[0]
  const safeVideo = /^https?:\/\//i.test(project.form4_video_url || '')
    ? project.form4_video_url
    : null
  const safeGithub = /^https?:\/\//i.test(project.github_url || '')
    ? project.github_url
    : null
  return (
    <div className="wf-page">
      <title>{`Review ${project.team_name || 'Capstone'} | President University`}</title>
      <Link className="wf-back" to="/advisor">
        Back to groups
      </Link>
      <header className="wf-heading">
        <p className="wf-eyebrow">
          {project.team_name || 'Capstone team'} · Advisor review
        </p>
        <div className="wf-title-row">
          <h1>{project.title}</h1>
          <Status value={project.status} />
        </div>
        <p>{project.overview}</p>
      </header>
      <nav className="wf-advisor-section-navigation" aria-label="Advisor group sections">
        {[
          { id: 'forms', label: 'Forms' },
          { id: 'statement-letter', label: 'Statement Letter' },
          { id: 'leader-reshuffle', label: 'Leader Reshuffle Req' },
        ].map((item) => (
          <Link
            key={item.id}
            to={item.id === 'forms' ? '?form=' + (stage?.stage_no || 1) : `?view=${item.id}`}
            aria-current={view === item.id ? 'page' : undefined}
          >
            {item.label}
          </Link>
        ))}
      </nav>
      <AdvisorFeaturePanels
        projectId={projectId}
        project={project}
        reshuffle={leader_reshuffle}
        statementLetter={statement_letter}
        canReview={capabilities.review}
        onDone={resource.reload}
        view={view}
      />
      {view === 'forms' ? <>
      <nav
        className="wf-form-navigation"
        aria-label="Select a form to review"
      >
        {stages.map((item) => (
          <Link
            to={`?form=${item.stage_no}`}
            key={item.stage_no}
            aria-current={
              stage?.stage_no === item.stage_no ? 'page' : undefined
            }
            onClick={(event) => {
              event.preventDefault()
              setSearch({ form: item.stage_no })
            }}
          >
            Form {item.stage_no}
            <span>{item.name || stageTitles[item.stage_no] || `Form ${item.stage_no}`}</span>
            <Status value={item.status} />
          </Link>
        ))}
      </nav>
      {stage ? (
        <>
          <div className="wf-form-grid">
            <div className="wf-main-column">
              <section className="wf-panel">
                <div className="wf-title-row">
                  <h2>
                    Form {stage.stage_no} ·{' '}
                    {stage.name ||
                      stageTitles[stage.stage_no] ||
                      `Form ${stage.stage_no}`}
                  </h2>
                  <Status value={stage.status} />
                </div>
                <Deadline stage={stage} />
                <h3>Group notes</h3>
                <p className="wf-pre-wrap">
                  {stage.data.summary || 'No notes yet.'}
                </p>
                {stage.stage_no === 4 && safeVideo && (
                  <a
                    className="wf-button"
                    href={safeVideo}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Open Form 4 video
                  </a>
                )}
                {stage.stage_no === 5 && safeGithub && (
                  <a
                    className="wf-button"
                    href={safeGithub}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Open GitHub / Source code
                  </a>
                )}
              </section>
              <DocumentList
                key={stage.stage_no}
                stage={stage}
                limits={upload_limits}
              />
              <StageActivity stage={stage} />
            </div>
            <aside>
              <ProjectTeam project={project} />
            </aside>
          </div>
          <div className="wf-review-bottom">
            <ReviewActions
              key={stage.stage_no}
              stage={stage}
              canReview={capabilities.review}
              onDone={resource.reload}
            />
            <ChangeRequests
              requests={change_requests}
              canReview={capabilities.review}
              onDone={resource.reload}
            />
          </div>
          <AdvisorPeerReview
            projectId={projectId}
            project={project}
            stage={stage}
            canReview={capabilities.review}
          />
        </>
      ) : (
        <p>No forms have been configured.</p>
      )}
      </> : null}
    </div>
  )
}
