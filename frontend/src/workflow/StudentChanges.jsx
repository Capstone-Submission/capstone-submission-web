import { useState } from 'react'
import { apiRequest } from '../api.js'
import { Feedback } from './components.jsx'

export default function StudentChanges({ project, requests, onDone }) {
  const [reason, setReason] = useState('')
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  const pending = requests.some((request) => request.status === 'pending')
  if (
    !project.is_published &&
    project.status !== 'approved' &&
    !requests.length
  )
    return null
  async function submit(event) {
    event.preventDefault()
    setError(null)
    setBusy(true)
    try {
      await apiRequest('/student/project/change-requests', {
        method: 'POST',
        body: { reason: reason.trim() },
      })
      setReason('')
      onDone()
    } catch (failure) {
      setError(failure)
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="wf-panel">
      <h2>Changes after approval</h2>
      <Feedback error={error} />
      {pending ? (
        <p>Your change request is waiting for an Advisor decision.</p>
      ) : project.my_membership.is_leader &&
        (project.is_published || project.status === 'approved') ? (
        <form className="wf-form" onSubmit={submit}>
          <p>
            Explain the change so the Advisor can reopen the latest form.
          </p>
          <label>
            Reason for change
            <textarea
              required
              maxLength={2000}
              rows={3}
              value={reason}
              disabled={busy}
              onChange={(event) => setReason(event.target.value)}
            />
          </label>
          <button type="submit" disabled={busy || !reason.trim()}>
            {busy ? 'Submitting…' : 'Submit change request'}
          </button>
        </form>
      ) : null}
      {requests.map((request) => (
        <article className="wf-activity" key={request.id}>
          <strong>
            {
              {
                pending: 'Awaiting decision',
                approved: 'Approved',
                rejected: 'Rejected',
              }[request.status]
            }
          </strong>
          <p>{request.reason}</p>
          {request.review_note && <p>Advisor note: {request.review_note}</p>}
        </article>
      ))}
    </section>
  )
}
