import { useState } from 'react'
import { apiRequest } from '../api.js'
import { formatWibDate } from '../admin/wib.js'
import { Feedback } from './components.jsx'

const RESHUFFLE_STATUS_LABELS = {
  pending: 'Pending review',
  approved: 'Approved',
  rejected: 'Rejected',
}

function blockReasonText(eligibility) {
  switch (eligibility.block_reason) {
    case 'INSUFFICIENT_MEMBERS':
      return 'At least two active members are needed in the team to request a leader reshuffle.'
    case 'RESHUFFLE_PENDING':
      return 'Your request is being reviewed. You can submit another request after your advisor makes a decision.'
    case 'RESHUFFLE_LIMIT_REACHED':
      return `Your group has used all ${eligibility.max_requests} allowed leader reshuffle(s).`
    case 'RESHUFFLE_STAGE_CLOSED':
      return `Requests are available only through Form ${eligibility.max_stage_no}. Your group has passed this stage.`
    default:
      return 'Leader reshuffle requests are currently unavailable.'
  }
}

function StatusBadge({ status }) {
  return (
    <span className={`wf-reshuffle-status wf-reshuffle-status-${status}`}>
      <span className="wf-reshuffle-status-dot" aria-hidden="true" />
      {RESHUFFLE_STATUS_LABELS[status] || status}
    </span>
  )
}

export default function StudentReshuffle({ project, reshuffle, onDone }) {
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [message, setMessage] = useState('')

  if (!reshuffle) return null

  const { eligibility, requests = [] } = reshuffle

  async function submit(event) {
    event.preventDefault()
    if (!reason.trim()) return
    setBusy(true)
    setError(null)
    setMessage('')
    try {
      await apiRequest('/student/project/reshuffle', {
        method: 'POST',
        body: { reason: reason.trim() },
      })
      setReason('')
      setMessage('Your request has been sent to your advisor.')
      onDone()
    } catch (failure) {
      setError(failure)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="wf-panel wf-reshuffle-card" aria-labelledby="reshuffle-heading">
      <div className="wf-reshuffle-heading">
        <div>
          <p className="wf-reshuffle-eyebrow">TEAM MANAGEMENT</p>
          <h2 id="reshuffle-heading">Group leader reshuffle</h2>
          <p className="wf-reshuffle-intro">
            Request an advisor-reviewed change to your team leader.
          </p>
        </div>
      </div>


      <div className="wf-reshuffle-policy" aria-label="Reshuffle policy">
        <div>
          <strong>{eligibility.approved_count}<span>/{eligibility.max_requests}</span></strong>
          <small>Approved changes used</small>
        </div>
        <div className="wf-reshuffle-policy-divider" />
        <div>
          <strong>Form {eligibility.max_stage_no}</strong>
          <small>Last eligible form</small>
        </div>
      </div>

      <Feedback error={error} message={message} />

      {eligibility.allowed ? (
        <form className="wf-reshuffle-form" onSubmit={submit}>
          <div className="wf-reshuffle-form-heading">
            <strong>Request a leader change</strong>
            <span>Advisor approval required</span>
          </div>
          <p>
            Any active team member can submit a request. Explain the reason clearly;
            your advisor will review it and select the replacement leader if approved.
          </p>
          <label htmlFor="student-reshuffle-reason">Reason for request</label>
          <textarea
            id="student-reshuffle-reason"
            required
            maxLength={2000}
            rows={4}
            value={reason}
            disabled={busy}
            onChange={(event) => setReason(event.target.value)}
            placeholder="Describe why your team is requesting a change of leader..."
          />
          <div className="wf-reshuffle-form-footer">
            <small>{reason.length}/2000 characters</small>
            <button
              className="wf-button wf-primary"
              type="submit"
              disabled={busy || !reason.trim()}
            >
              {busy ? 'Submitting…' : 'Submit request'}
              {!busy && <span aria-hidden="true"> →</span>}
            </button>
          </div>
        </form>
      ) : (
        <div className="wf-reshuffle-unavailable" role="status">
          <span className="wf-reshuffle-unavailable-icon" aria-hidden="true">i</span>
          <div>
            <strong>Request unavailable</strong>
            <p>{blockReasonText(eligibility)}</p>
          </div>
        </div>
      )}

      <div className="wf-reshuffle-history">
        <div className="wf-reshuffle-history-heading">
          <strong>Request history</strong>
          <span>{requests.length}</span>
        </div>
        {requests.length === 0 ? (
          <p className="wf-reshuffle-empty">No leader reshuffle requests have been submitted by this group.</p>
        ) : (
          <div className="wf-reshuffle-request-list">
            {requests.map((item) => (
              <article className="wf-reshuffle-request" key={item.id}>
                <div className="wf-reshuffle-request-top">
                  <div>
                    <strong>{item.requested_by_name || 'Team member'}</strong>
                    <small>{formatWibDate(item.created_at)}</small>
                  </div>
                  <StatusBadge status={item.status} />
                </div>
                <p>{item.reason}</p>
                {item.status === 'approved' && item.new_leader_name && (
                  <div className="wf-reshuffle-outcome">
                    New group leader: <strong>{item.new_leader_name}</strong>
                  </div>
                )}
                {item.review_note && (
                  <div className="wf-reshuffle-advisor-note">
                    <strong>Advisor note</strong>
                    <p>{item.review_note}</p>
                  </div>
                )}
              </article>
            ))}
          </div>
        )}
      </div>
    </section>
  )
}
