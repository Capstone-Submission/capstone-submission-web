import { useState } from 'react'
import { Link } from 'react-router-dom'
import { formatWibDate } from '../admin/wib.js'
import { apiBlob } from '../api.js'
import { getStageActivity } from './activity.js'
import { statusLabels } from './labels.js'

const activityRoleLabels = {
  student: 'Student',
  staff: 'Advisor',
  super_admin: 'Super Admin',
}

export function Status({ value }) {
  return (
    <span className={`wf-status wf-status-${value}`}>
      {statusLabels[value] || value}
    </span>
  )
}

export function Feedback({ error, message, retry }) {
  if (!error && !message) return null
  return (
    <div
      className={`wf-feedback${error ? ' is-error' : ''}`}
      role={error ? 'alert' : 'status'}
    >
      <p>{error?.message || message}</p>
      {error?.details?.map((detail, index) => (
        <p key={index}>{detail.message}</p>
      ))}
      {retry && (
        <button type="button" onClick={retry}>
          Try again
        </button>
      )}
      {error?.status === 401 && <Link to="/login">Log in again</Link>}
    </div>
  )
}

export function Deadline({ stage }) {
  const closedPending =
    stage.past_hard_deadline &&
    stage.status !== 'approved' &&
    stage.status !== 'submitted'
  return (
    <div
      className={`wf-deadline${closedPending || stage.overdue || stage.penalty?.applied ? ' is-late' : ''}`}
    >
      <span>
        Soft deadline
        {stage.deadline_source === 'extension' ? ' (extended)' : ''}
      </span>
      <strong>{formatWibDate(stage.deadline)}</strong>
      {stage.hard_deadline && (
        <>
          <span style={{ marginTop: '6px', display: 'block' }}>
            Hard deadline (upload cutoff)
            {stage.hard_deadline_source === 'extension' ? ' (extended)' : ''}
          </span>
          <strong>{formatWibDate(stage.hard_deadline)}</strong>
        </>
      )}
      {closedPending ? (
        <p>Past hard deadline · Uploads and form submission are closed.</p>
      ) : stage.past_hard_deadline && stage.status === 'submitted' ? (
        <p>Submitted · Edit and upload window (hard deadline) has closed.</p>
      ) : stage.penalty?.applied ? (
        <p>Submitted late · {stage.penalty.percent}% penalty</p>
      ) : stage.penalty?.projected ? (
        <p>Past soft deadline · {stage.penalty.percent}% submission penalty</p>
      ) : null}
    </div>
  )
}

export function ProjectTeam({ project }) {
  return (
    <section className="wf-panel" aria-labelledby="team-heading">
      <h2 id="team-heading">Project team</h2>
      <p className="wf-muted">{project.team_name || 'Team name not set'}</p>
      <ul className="wf-team">
        {project.members.map((member) => (
          <li key={member.member_id}>
            <div>
              <strong>{member.name}</strong>
              <span>
                {member.student_staff_id} ·{' '}
                {member.study_program?.name || 'Study program not set'}
              </span>
            </div>
            {member.is_leader && <span className="wf-role">Leader</span>}
          </li>
        ))}
      </ul>
      <dl className="wf-meta">
        <div>
          <dt>Advisor</dt>
          <dd>{project.advisor?.name || 'Not assigned'}</dd>
        </div>
        <div>
          <dt>Academic year</dt>
          <dd>{project.period.academic_year}</dd>
        </div>
      </dl>
    </section>
  )
}

function ActivityCard({ type, item, attachment }) {
  const isComment = type === 'comment'
  const authorName = isComment ? item.author_name : item.changed_by_name
  const authorRole =
    activityRoleLabels[isComment ? item.author_role : item.changed_by_role]
  const statusLabel = statusLabels[item.to_status] || item.to_status

  return (
    <article
      className="wf-activity"
      key={`${isComment ? 'c' : 'h'}${item.id}`}
    >
      <header className="wf-activity-header">
        <div>
          <strong>{authorName}</strong>
          <span
            className={`wf-activity-byline${!isComment && item.to_status === 'revision_needed' ? ' is-revision' : ''}`}
          >
            {isComment
              ? (authorRole || 'User')
              : `${authorRole ? `${authorRole} · ` : ''}${statusLabel}`}
          </span>
        </div>
        <time>{formatWibDate(item.created_at)}</time>
      </header>
      {(isComment || item.note) && (
        <p>{isComment ? item.body : item.note}</p>
      )}
      {isComment && item.attachment && (
        <CommentAttachment comment={item} />
      )}
      {!isComment && attachment?.attachment && (
        <CommentAttachment comment={attachment} />
      )}
    </article>
  )
}

function CommentAttachment({ comment }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function openAttachment() {
    setBusy(true)
    setError('')
    try {
      const blob = await apiBlob(`/advisor/comments/${comment.id}/file`)
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.target = '_blank'
      anchor.rel = 'noopener noreferrer'
      anchor.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
    } catch (failure) {
      setError(failure.message || 'Attachment could not be opened.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="wf-comment-attachment">
      <span>
        Attachment: <strong>{comment.attachment.original_name}</strong>
      </span>
      <button type="button" onClick={() => void openAttachment()} disabled={busy}>
        {busy ? 'Opening…' : 'View attachment'}
      </button>
      {error && <span className="wf-danger">{error}</span>}
    </div>
  )
}

export function StageActivity({ stage }) {
  const activity = getStageActivity(stage)
  return (
    <section className="wf-panel">
      <h2>Notes and history</h2>
      {stage.comments.length === 0 && stage.history.length === 0 ? (
        <p className="wf-muted">No activity on this form yet.</p>
      ) : null}
      {activity.map((activityItem) => (
        <ActivityCard
          key={`${activityItem.type === 'comment' ? 'c' : 'h'}${activityItem.item.id}`}
          type={activityItem.type}
          item={activityItem.item}
          attachment={activityItem.attachment}
        />
      ))}
    </section>
  )
}
