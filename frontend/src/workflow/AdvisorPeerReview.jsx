import { useState } from 'react'
import useApiResource from '../useApiResource.js'
import { Feedback } from './components.jsx'
import { Attachment } from './AdvisorFeaturePanels.jsx'

function mean(values) {
  return values.length
    ? Number((values.reduce((a, b) => a + b, 0) / values.length).toFixed(2))
    : null
}

function displayValue(criterion, response) {
  const value =
    criterion.type === 'rating'
      ? response.scores?.[criterion.key]
      : response.answers?.[criterion.key]
  if (criterion.type === 'yes_no') {
    if (value === 'yes') return criterion.yes_label || 'Yes'
    if (value === 'no') return criterion.no_label || 'No'
  }
  return value ?? '—'
}

function Review({ response, criteria }) {
  return (
    <li className="wf-peer-review-item">
      <div className="wf-peer-review-item-head">
        <strong>From {response.reviewer_name}</strong>
        <span className="wf-muted">
          {response.updated_at
            ? new Date(response.updated_at).toLocaleString()
            : ''}
        </span>
      </div>
      <dl className="wf-peer-criteria">
        {criteria.map((criterion) => (
          <div key={criterion.key}>
            <dt>{criterion.label || criterion.key}</dt>
            <dd>{displayValue(criterion, response)}</dd>
          </div>
        ))}
      </dl>
      {response.comments && (
        <blockquote className="wf-pre-wrap">{response.comments}</blockquote>
      )}
      {response.attachment && (
        <Attachment
          file={{ id: response.id, ...response.attachment }}
          path={`/peer-reviews/${response.id}/file`}
        />
      )}
    </li>
  )
}

function PeerReviewBody({ projectId, project, stage, canReview }) {
  // Loaded once for the whole group; switching forms only re-filters.
  const resource = useApiResource(`/advisor/groups/${projectId}/peer-review`, {
    keepPrevious: true,
  })
  const data = resource.payload?.data
  if (resource.error) {
    return <Feedback error={resource.error} retry={resource.reload} />
  }
  if (!data) return <p role="status">Loading peer-review results…</p>
  if (!data.questionnaire) {
    return <p>No active peer-review questionnaire is available.</p>
  }

  const members = project.members || []
  const criteria = data.questionnaire.criteria || []
  const ratingKeys = criteria
    .filter((criterion) => criterion.type === 'rating')
    .map((criterion) => criterion.key)
  const responses = (canReview ? data.responses || [] : []).filter(
    (item) => Number(item.stage_no) === Number(stage.stage_no),
  )
  const gate = stage.peer_review_after
  const pending = canReview
    ? members.filter(
        (reviewer) =>
          !members.every(
            (target) =>
              String(target.user_id) === String(reviewer.user_id) ||
              responses.some(
                (item) =>
                  String(item.reviewer_id) === String(reviewer.user_id) &&
                  String(item.reviewed_user_id) === String(target.user_id),
              ),
          ),
      )
    : []
  const percent = gate?.total_reviewers
    ? Math.round((gate.completed_reviewers / gate.total_reviewers) * 100)
    : 0

  return (
    <>
      <p className="wf-muted">{data.questionnaire.title}</p>
      {gate &&
        (gate.required ? (
          <div
            className={`wf-peer-progress ${gate.complete ? 'is-complete' : 'is-pending'}`}
            role={gate.complete ? 'status' : 'alert'}
          >
            <p>
              <strong>
                {gate.completed_reviewers} of {gate.total_reviewers} members
                finished
              </strong>
              {gate.complete
                ? ' — peer review is complete.'
                : ' — the group cannot open the next form until everyone finishes.'}
            </p>
            <div className="wf-peer-bar" aria-hidden="true">
              <span style={{ width: `${percent}%` }} />
            </div>
            {!gate.complete && pending.length > 0 && (
              <p>Still pending: {pending.map((member) => member.name).join(', ')}</p>
            )}
          </div>
        ) : (
          <p className="wf-muted">
            Peer review is not required for this group (single member).
          </p>
        ))}
      {!canReview && (
        <p className="wf-muted">
          Individual responses are only available to the assigned advisor or
          Super Admin.
        </p>
      )}
      {canReview && !responses.length && (
        <p>No peer reviews have been submitted for Form {stage.stage_no} yet.</p>
      )}
      {canReview && responses.length > 0 && (
        <div className="wf-peer-grid">
          {members.map((member) => {
            const received = responses.filter(
              (item) => String(item.reviewed_user_id) === String(member.user_id),
            )
            const average = mean(
              ratingKeys
                .map((key) =>
                  mean(
                    received
                      .map((item) => Number(item.scores?.[key]))
                      .filter(Number.isFinite),
                  ),
                )
                .filter((value) => value !== null),
            )
            return (
              <article className="wf-peer-card" key={member.user_id}>
                <header>
                  <div>
                    <h3>{member.name}</h3>
                    <span className="wf-muted">
                      {member.is_leader ? 'Leader' : 'Member'} ·{' '}
                      {received.length}{' '}
                      {received.length === 1 ? 'review' : 'reviews'} received
                    </span>
                  </div>
                  <div className="wf-peer-score" title="Average rating">
                    <strong>{average ?? '—'}</strong>
                    <span>avg</span>
                  </div>
                </header>
                {received.length ? (
                  <ul className="wf-peer-review-list">
                    {received.map((response) => (
                      <Review
                        key={response.id}
                        response={response}
                        criteria={criteria}
                      />
                    ))}
                  </ul>
                ) : (
                  <p className="wf-muted">No reviews received yet.</p>
                )}
              </article>
            )
          })}
        </div>
      )}
    </>
  )
}

export default function AdvisorPeerReview({ projectId, project, stage, canReview }) {
  const [open, setOpen] = useState(false)
  return (
    <section className="wf-panel" aria-labelledby="advisor-peer-review-title">
      <div className="wf-title-row">
        <h2 id="advisor-peer-review-title">
          Peer review · Form {stage.stage_no}
        </h2>
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
        >
          {open ? 'Hide' : 'View'}
        </button>
      </div>
      {open && (
        <PeerReviewBody
          projectId={projectId}
          project={project}
          stage={stage}
          canReview={canReview}
        />
      )}
    </section>
  )
}
