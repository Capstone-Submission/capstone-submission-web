import { useState } from 'react'
import { apiRequest } from '../api.js'
import { formatWibDate } from '../admin/wib.js'
import { Feedback } from './components.jsx'

const RESHUFFLE_STATUS_LABELS = {
  pending: 'Awaiting advisor decision',
  approved: 'Approved',
  rejected: 'Rejected',
}

function blockReasonText(eligibility) {
  switch (eligibility.block_reason) {
    case 'INSUFFICIENT_MEMBERS':
      return 'At least two active members are needed in the team to request a leader reshuffle.'
    case 'RESHUFFLE_PENDING':
      return 'A leader reshuffle request is already awaiting an advisor decision.'
    case 'RESHUFFLE_LIMIT_REACHED':
      return `Your group has already used ${eligibility.approved_count} of ${eligibility.max_requests} allowed leader reshuffle(s).`
    case 'RESHUFFLE_STAGE_CLOSED':
      return `Leader reshuffle requests are only open up to Form ${eligibility.max_stage_no}.`
    default:
      return 'Leader reshuffle requests are currently unavailable.'
  }
}

export default function StudentReshuffle({ project, reshuffle, onDone }) {
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [message, setMessage] = useState('')

  if (!reshuffle) return null

  const { eligibility, requests } = reshuffle
  const currentLeader = project.members.find((member) => member.is_leader)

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
      setMessage('Leader reshuffle request submitted to your advisor.')
      onDone()
    } catch (failure) {
      setError(failure)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="wf-panel" aria-labelledby="reshuffle-heading">
      <h2 id="reshuffle-heading">Group leader reshuffle</h2>
      <p className="wf-muted">
        Current leader: <strong>{currentLeader?.name || 'Not assigned'}</strong>
      </p>
      <p className="wf-muted">
        Approved reshuffles: {eligibility.approved_count}/{eligibility.max_requests}{' '}
        · Allowed up to Form {eligibility.max_stage_no}
      </p>
      <Feedback error={error} message={message} />
      {eligibility.allowed ? (
        <form className="wf-form" onSubmit={submit}>
          <p>
            Any team member can request a leader change. Your advisor will
            choose the new group leader if approved.
          </p>
          <label>
            Reason for reshuffle
            <textarea
              required
              maxLength={2000}
              rows={3}
              value={reason}
              disabled={busy}
              onChange={(event) => setReason(event.target.value)}
              placeholder="Explain why the group needs a new leader"
            />
          </label>
          <button
            className="wf-button wf-primary"
            type="submit"
            disabled={busy || !reason.trim()}
          >
            {busy ? 'Submitting…' : 'Request leader reshuffle'}
          </button>
        </form>
      ) : (
        <p className="wf-muted">{blockReasonText(eligibility)}</p>
      )}
      {requests.map((item) => (
        <article className="wf-activity" key={item.id}>
          <header className="wf-activity-header">
            <div>
              <strong>{RESHUFFLE_STATUS_LABELS[item.status] || item.status}</strong>
              <span className="wf-activity-byline">
                Requested by {item.requested_by_name}
              </span>
            </div>
            <time>{formatWibDate(item.created_at)}</time>
          </header>
          <p>{item.reason}</p>
          {item.status === 'approved' && item.new_leader_name && (
            <p className="wf-muted">
              New leader: <strong>{item.new_leader_name}</strong>
            </p>
          )}
          {item.review_note && (
            <p className="wf-muted">Advisor note: {item.review_note}</p>
          )}
        </article>
      ))}
    </section>
  )
}
