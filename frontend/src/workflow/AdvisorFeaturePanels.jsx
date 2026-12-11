import { lazy, Suspense, useEffect, useState } from 'react'
import { apiBlob, apiRequest } from '../api.js'
import useApiResource from '../useApiResource.js'
import { Feedback, Status } from './components.jsx'
import { fileSize } from './labels.js'

const PdfViewer = lazy(() => import('./PdfViewer.jsx'))

function saveBlob(blob, filename) {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename || 'attachment'
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function Attachment({ file, path }) {
  const [mode, setMode] = useState(null)
  const [imageUrl, setImageUrl] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const isPdf = file.mime_type === 'application/pdf' || /\.pdf$/i.test(file.original_name || '')
  const isImage = String(file.mime_type || '').startsWith('image/')
  useEffect(() => () => { if (imageUrl) URL.revokeObjectURL(imageUrl) }, [imageUrl])

  async function retrieve(download) {
    setBusy(true); setError(null)
    try {
      if (!download && isPdf) {
        setMode('pdf')
      } else {
        const blob = await apiBlob(path)
        if (download || !isImage) saveBlob(blob, file.original_name)
        else {
          if (imageUrl) URL.revokeObjectURL(imageUrl)
          setImageUrl(URL.createObjectURL(blob)); setMode('image')
        }
      }
    } catch (failure) { setError(failure) }
    finally { setBusy(false) }
  }

  return (
    <div className="wf-advisor-attachment">
      <div className="wf-advisor-attachment-info"><strong>{file.original_name || 'Attachment'}</strong><span>{fileSize(file.size_bytes)} · {file.mime_type || 'File'}</span></div>
      <div className="wf-actions">
        <button type="button" disabled={busy} onClick={() => void retrieve(false)}>{busy ? 'Loading…' : isPdf || isImage ? 'View' : 'Open'}</button>
        <button type="button" disabled={busy} onClick={() => void retrieve(true)}>Download</button>
      </div>
      <Feedback error={error} />
      {mode === 'pdf' && <Suspense fallback={<p role="status">Loading PDF viewer…</p>}><PdfViewer document={{ id: file.id, original_name: file.original_name }} filePath={path} onClose={() => setMode(null)} /></Suspense>}
      {mode === 'image' && imageUrl && <dialog className="wf-advisor-image-dialog" open onClick={(event) => { if (event.target === event.currentTarget) setMode(null) }}><div><div className="wf-title-row"><strong>{file.original_name || 'Image attachment'}</strong><button type="button" onClick={() => setMode(null)}>Close</button></div><img src={imageUrl} alt={file.original_name || 'Peer-review attachment'} /></div></dialog>}
    </div>
  )
}

export function AdvisorFeaturePanels({ projectId, project, reshuffle, statementLetter, canReview, onDone, view }) {
  const [leaders, setLeaders] = useState({})
  const [reshuffleNotes, setReshuffleNotes] = useState({})
  const [reshuffleBusy, setReshuffleBusy] = useState(null)
  const [reshuffleError, setReshuffleError] = useState(null)
  const [letterNote, setLetterNote] = useState(statementLetter?.review_note || '')
  const [letterBusy, setLetterBusy] = useState(false)
  const [letterError, setLetterError] = useState(null)
  const [letterMessage, setLetterMessage] = useState(null)
  const peer = useApiResource(`/advisor/groups/${projectId}/peer-review`, { keepPrevious: true })
  const peerData = peer.payload?.data
  const requests = reshuffle?.requests || []
  const members = project.members || []

  async function decideReshuffle(request, decision) {
    if (decision === 'approve' && !leaders[request.id]) { setReshuffleError(new Error('Select a replacement group leader before approving.')); return }
    setReshuffleBusy(request.id); setReshuffleError(null)
    try {
      await apiRequest(`/advisor/reshuffle-requests/${request.id}/${decision}`, {
        method: 'POST', body: { ...(decision === 'approve' ? { new_leader_id: leaders[request.id] } : {}), ...(reshuffleNotes[request.id]?.trim() ? { note: reshuffleNotes[request.id].trim() } : {}) },
      })
      onDone()
    } catch (failure) { setReshuffleError(failure) }
    finally { setReshuffleBusy(null) }
  }

  async function decideLetter(decision) {
    setLetterBusy(true); setLetterError(null); setLetterMessage(null)
    try {
      await apiRequest(`/advisor/groups/${projectId}/statement-letter/${decision === 'approve' ? 'approve' : 'request-revision'}`, { method: 'POST', body: { note: letterNote.trim() } })
      setLetterMessage(decision === 'approve' ? 'Statement letter approved.' : 'Revision requested.')
      onDone()
    } catch (failure) { setLetterError(failure) }
    finally { setLetterBusy(false) }
  }

  const criteria = peerData?.questionnaire?.criteria || []
  const responses = canReview ? peerData?.responses || [] : []

  return <>
    {view !== 'forms' && <div className="wf-advisor-feature-grid">
      {view === 'leader-reshuffle' && <section className="wf-panel" aria-labelledby="reshuffle-review-title">
        <div className="wf-title-row"><h2 id="reshuffle-review-title">Group leader reshuffle</h2><span className="wf-muted">{reshuffle?.eligibility ? `${reshuffle.eligibility.approved_count}/${reshuffle.eligibility.max_requests} approved` : ''}</span></div>
        {reshuffle?.eligibility && <p className="wf-muted">Requests are allowed through Form {reshuffle.eligibility.max_stage_no}.</p>}
        <Feedback error={reshuffleError} />
        {!requests.length && <p>No leader reshuffle requests have been submitted.</p>}
        {requests.map((request) => <article className="wf-activity wf-advisor-decision-card" key={request.id}>
          <div className="wf-title-row"><strong>Request from {request.requested_by_name}</strong><Status value={request.status} /></div>
          <p className="wf-pre-wrap">{request.reason}</p>
          <p className="wf-muted">Current leader: {request.current_leader_name || 'Not assigned'}</p>
          {request.status !== 'pending' && <p className="wf-muted">{request.status === 'approved' ? `New leader: ${request.new_leader_name || 'Updated'}` : 'Request rejected'}{request.review_note ? ` · ${request.review_note}` : ''}</p>}
          {canReview && request.status === 'pending' && <div className="wf-form wf-advisor-decision-form">
            <label>Select replacement leader<select value={leaders[request.id] || ''} disabled={reshuffleBusy === request.id} onChange={(event) => setLeaders((old) => ({ ...old, [request.id]: event.target.value }))}>
              <option value="">Choose a group member</option>{members.filter((member) => String(member.user_id) !== String(request.current_leader_id)).map((member) => <option key={member.user_id} value={member.user_id}>{member.name}</option>)}
            </select></label>
            <label>Advisor note (optional)<textarea rows={2} maxLength={2000} value={reshuffleNotes[request.id] || ''} onChange={(event) => setReshuffleNotes((old) => ({ ...old, [request.id]: event.target.value }))} disabled={reshuffleBusy === request.id} /></label>
            <div className="wf-actions"><button type="button" className="wf-primary" disabled={reshuffleBusy === request.id || !leaders[request.id]} onClick={() => void decideReshuffle(request, 'approve')}>{reshuffleBusy === request.id ? 'Saving…' : 'Approve & change leader'}</button><button type="button" className="wf-danger-outline" disabled={reshuffleBusy === request.id} onClick={() => void decideReshuffle(request, 'reject')}>Reject</button></div>
          </div>}
        </article>)}
      </section>}

      {view === 'statement-letter' && <section className="wf-panel" aria-labelledby="statement-letter-review-title">
        <div className="wf-title-row"><h2 id="statement-letter-review-title">Statement letter</h2><Status value={statementLetter?.status || 'not_started'} /></div>
        {!statementLetter || statementLetter.status === 'not_started' ? <p>The group has not started its statement letter submission.</p> : <>
          <dl className="wf-meta"><div><dt>Submitted by</dt><dd>{statementLetter.submitted_by_name || '—'}</dd></div><div><dt>Submitted at</dt><dd>{statementLetter.submitted_at ? new Date(statementLetter.submitted_at).toLocaleString() : '—'}</dd></div><div><dt>City / date</dt><dd>{[statementLetter.city, statementLetter.letter_date].filter(Boolean).join(' · ') || '—'}</dd></div></dl>
          {statementLetter.declaration && <div className="wf-advisor-letter-declaration"><h3>Declaration</h3><p className="wf-pre-wrap">{statementLetter.declaration}</p></div>}
          {statementLetter.note && <p className="wf-pre-wrap"><strong>Student note:</strong> {statementLetter.note}</p>}
          {statementLetter.active_document && <Attachment file={statementLetter.active_document} path={`/statement-letters/${statementLetter.active_document.id}/file`} />}
          {statementLetter.review_note && <p className="wf-muted">Previous advisor note: {statementLetter.review_note}</p>}
          {canReview && statementLetter.status === 'submitted' && <div className="wf-form wf-advisor-decision-form">
            <label>Advisor note (required for revision)<textarea rows={3} maxLength={2000} value={letterNote} onChange={(event) => setLetterNote(event.target.value)} disabled={letterBusy} /></label>
            <div className="wf-actions"><button type="button" className="wf-primary" disabled={letterBusy} onClick={() => void decideLetter('approve')}>{letterBusy ? 'Saving…' : 'Approve statement letter'}</button><button type="button" className="wf-danger-outline" disabled={letterBusy || !letterNote.trim()} onClick={() => void decideLetter('request_revision')}>Request revision</button></div>
          </div>}
          {statementLetter.history?.length > 0 && <details className="wf-advisor-history"><summary>Review history ({statementLetter.history.length})</summary>{statementLetter.history.map((entry) => <p key={entry.id}><strong>{entry.changed_by_name || 'User'}:</strong> {entry.from_status} → {entry.to_status}{entry.note ? ` · ${entry.note}` : ''}</p>)}</details>}
        </>}
        <Feedback error={letterError} message={letterMessage} />
      </section>}
    </div>}

    {view === 'forms' && <section className="wf-panel" aria-labelledby="advisor-peer-review-title">
      <div className="wf-title-row"><h2 id="advisor-peer-review-title">Peer review</h2><button type="button" onClick={peer.reload}>Refresh</button></div>
      {peer.error && <Feedback error={peer.error} retry={peer.reload} />}
      {!peerData && !peer.error && <p role="status">Loading peer-review results…</p>}
      {peerData && !peerData.questionnaire && <p>No active peer-review questionnaire is available.</p>}
      {peerData?.questionnaire && <>
        <p className="wf-muted">{peerData.questionnaire.title}</p>
        {peerData.summary?.length ? <div className="wf-table-wrap"><table className="wf-advisor-peer-table"><thead><tr><th>Student</th><th>Responses</th><th>Average score</th><th>Role</th></tr></thead><tbody>{peerData.summary.map((item) => <tr key={item.user_id}><td>{item.name}</td><td>{item.response_count}</td><td>{item.overall_average ?? '—'}</td><td>{item.is_leader ? 'Leader' : 'Member'}</td></tr>)}</tbody></table></div> : <p>No peer-review responses have been submitted.</p>}
        {canReview && responses.map((response) => <article className="wf-activity wf-advisor-peer-response" key={response.id}>
          <div className="wf-title-row"><strong>{response.reviewer_name} reviewed {response.reviewed_user_name}</strong><span className="wf-muted">Form {response.stage_no}</span></div>
          {criteria.map((criterion) => { const value = criterion.type === 'rating' ? response.scores?.[criterion.key] : response.answers?.[criterion.key]; const displayValue = criterion.type === 'yes_no' ? (value === 'yes' ? criterion.yes_label || 'Yes' : value === 'no' ? criterion.no_label || 'No' : value) : value; return <p key={criterion.key}><strong>{criterion.label || criterion.key}:</strong> {displayValue ?? '—'}</p> })}
          {response.comments && <p className="wf-pre-wrap">{response.comments}</p>}
          {response.attachment && <Attachment file={{ id: response.id, ...response.attachment }} path={`/peer-reviews/${response.id}/file`} />}
          <p className="wf-muted">Submitted {response.updated_at ? new Date(response.updated_at).toLocaleString() : ''}</p>
        </article>)}
        {!canReview && <p className="wf-muted">Individual responses are only available to the assigned advisor or Super Admin.</p>}
      </>}
    </section>}
  </>
}
