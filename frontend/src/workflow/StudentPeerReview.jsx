import { useEffect, useState } from 'react'
import {
  Link,
  useNavigate,
  useOutletContext,
  useParams,
} from 'react-router-dom'
import { apiBlob, apiRequest } from '../api.js'
import useApiResource from '../useApiResource.js'
import { Feedback } from './components.jsx'
import { fileSize } from './labels.js'

function PeerReviewForm({ questionnaire, stageNo, teammate, response, onSaved }) {
  const [scores, setScores] = useState(response?.scores || {})
  const [answers, setAnswers] = useState(response?.answers || {})
  const [comments, setComments] = useState(response?.comments || '')
  const [attachment, setAttachment] = useState(null)
  const [attachmentOpenBusy, setAttachmentOpenBusy] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  useEffect(
    () => () => {
      if (attachment?.previewUrl) URL.revokeObjectURL(attachment.previewUrl)
    },
    [attachment],
  )

  async function openExistingAttachment() {
    if (!response?.id) return
    setAttachmentOpenBusy(true)
    setError(null)
    try {
      const blob = await apiBlob(`/peer-reviews/${response.id}/file`)
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.target = '_blank'
      anchor.rel = 'noopener noreferrer'
      anchor.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
    } catch (failure) {
      setError(failure)
    } finally {
      setAttachmentOpenBusy(false)
    }
  }

  async function submit(event) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      let body
      if (attachment) {
        body = new FormData()
        body.append('questionnaire_id', questionnaire.id)
        body.append('stage_no', String(stageNo))
        body.append('reviewed_user_id', teammate.id)
        body.append('scores', JSON.stringify(scores))
        body.append('answers', JSON.stringify(answers))
        body.append('comments', comments)
        body.append('file', attachment.file)
      } else {
        body = {
          questionnaire_id: questionnaire.id,
          stage_no: stageNo,
          reviewed_user_id: teammate.id,
          scores,
          answers,
          comments,
        }
      }
      await apiRequest('/student/peer-review', {
        method: 'POST',
        body,
      })
      onSaved()
    } catch (failure) {
      setError(failure)
    } finally {
      setBusy(false)
    }
  }

  if (response) {
    return (
      <article className="wf-panel wf-peer-review-card wf-peer-review-completed">
        <h2>{teammate.name}</h2>
        <p>This peer review is completed and cannot be changed.</p>
        {response.attachment && (
          <div className="wf-comment-attachment">
            <span>
              Attachment: <strong>{response.attachment.original_name}</strong>
            </span>
            <button
              type="button"
              onClick={() => void openExistingAttachment()}
              disabled={attachmentOpenBusy}
            >
              {attachmentOpenBusy ? 'Opening…' : 'View attachment'}
            </button>
          </div>
        )}
        <Feedback error={error} />
      </article>
    )
  }

  return (
    <article className="wf-panel wf-peer-review-card">
      <header className="wf-peer-review-heading">
        <div>
          <h2>{teammate.name}</h2>
          <p className="wf-muted">
            {teammate.student_staff_id}
            {teammate.is_leader ? ' · Group leader' : ''}
          </p>
        </div>
        <span className="wf-role">Teammate being reviewed</span>
      </header>
      <Feedback error={error} />
      <form className="wf-form" onSubmit={submit}>
        {questionnaire.criteria.map((criterion) => (
          <fieldset
            className="wf-peer-review-question"
            key={criterion.key}
            disabled={busy}
          >
            <legend>{criterion.label}</legend>
            {criterion.type === 'yes_no' ? (
              <>
                <div className="wf-peer-review-options">
                  {[
                    ['yes', criterion.yes_label || 'Yes'],
                    ['no', criterion.no_label || 'No'],
                  ].map(([value, label]) => (
                    <label key={value}>
                      <input
                        type="radio"
                        name={`${teammate.id}-${criterion.key}`}
                        value={value}
                        required={criterion.required !== false}
                        checked={answers[criterion.key] === value}
                        onChange={() =>
                          setAnswers((previous) => {
                            const next = {
                              ...previous,
                              [criterion.key]: value,
                            }
                            if (value === 'yes') {
                              delete next[`${criterion.key}_reason`]
                            }
                            return next
                          })
                        }
                      />
                      <span>{label}</span>
                    </label>
                  ))}
                </div>
                {answers[criterion.key] === 'no' && (
                  <label>
                    Reason (required, at least 100 characters)
                    <textarea
                      required
                      minLength={100}
                      maxLength={2000}
                      rows={4}
                      value={answers[`${criterion.key}_reason`] || ''}
                      onChange={(event) =>
                        setAnswers((previous) => ({
                          ...previous,
                          [`${criterion.key}_reason`]: event.target.value,
                        }))
                      }
                    />
                    <span className="wf-muted">
                      {(answers[`${criterion.key}_reason`] || '').trim().length}
                      /100 characters minimum
                    </span>
                  </label>
                )}
              </>
            ) : criterion.type === 'essay' ? (
              <label>
                Answer
                <textarea
                  required={criterion.required !== false}
                  maxLength={criterion.max_length || 2000}
                  rows={3}
                  value={answers[criterion.key] || ''}
                  onChange={(event) =>
                    setAnswers((previous) => ({
                      ...previous,
                      [criterion.key]: event.target.value,
                    }))
                  }
                />
              </label>
            ) : (
              <label>
                Score
                <select
                  required={criterion.required !== false}
                  value={scores[criterion.key] ?? ''}
                  onChange={(event) =>
                    setScores((previous) => ({
                      ...previous,
                      [criterion.key]: Number(event.target.value),
                    }))
                  }
                >
                  <option value="">Choose a score</option>
                  {Array.from(
                    {
                      length:
                        Number(criterion.max_score || 5) -
                        Number(criterion.min_score || 1) +
                        1,
                    },
                    (_, index) =>
                      Number(criterion.min_score || 1) + index,
                  ).map((score) => (
                    <option key={score} value={score}>
                      {score}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {criterion.description && (
              <p className="wf-muted">{criterion.description}</p>
            )}
          </fieldset>
        ))}
        <label>
          Additional comments (optional)
          <textarea
            rows={2}
            maxLength={2000}
            value={comments}
            onChange={(event) => setComments(event.target.value)}
          />
        </label>
        <label>
          Supporting file or image (optional)
          <input
            key={attachment?.file?.name || `empty-pr-${teammate.id}`}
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
          <div className="wf-review-attachment-preview" role="status">
            {attachment.previewUrl ? (
              <img
                src={attachment.previewUrl}
                alt={`Preview of ${attachment.file.name}`}
              />
            ) : (
              <span className="wf-review-file-icon" aria-hidden="true">
                {attachment.file.name.split('.').pop()?.toUpperCase() || 'FILE'}
              </span>
            )}
            <div className="wf-review-attachment-meta">
              <strong>{attachment.file.name}</strong>
              <span>{fileSize(attachment.file.size)} · Ready to upload</span>
            </div>
            <button
              type="button"
              className="wf-review-attachment-remove"
              disabled={busy}
              onClick={() => setAttachment(null)}
            >
              Remove
            </button>
          </div>
        )}
        <div className="wf-actions">
          <button className="wf-button wf-primary" disabled={busy}>
            {busy ? 'Submitting…' : 'Submit peer review'}
          </button>
        </div>
      </form>
    </article>
  )
}

export default function StudentPeerReview() {
  const { stageNo } = useParams()
  const navigate = useNavigate()
  const { reload } = useOutletContext()
  const stageNumber = Number(stageNo)
  const resource = useApiResource(
    `/student/peer-review?stage_no=${stageNumber}`,
  )
  const state = resource.payload?.data
  const members = state?.teammates || []
  const responses = state?.my_responses || []
  const completion = state?.completion

  function handleSaved() {
    reload()
    navigate('/student', { replace: true })
  }

  return (
    <>
      <title>Peer Review | President University</title>
      <Link className="wf-back" to="/student">
        Back to dashboard
      </Link>
      <header className="wf-heading">
        <p className="wf-eyebrow">Capstone submission · Peer review</p>
        <h1>Peer review after Form {stageNumber}</h1>
        <p>
          {stageNumber < 5
            ? 'Rate each teammate separately. Every team member must complete peer review before the next form opens.'
            : 'Rate each teammate separately to complete the team\'s final review.'}
        </p>
      </header>
      <Feedback
        error={resource.error}
        message={resource.loading ? 'Loading peer review…' : ''}
        retry={resource.reload}
      />
      {state && !state.stage.available && (
        <div className="wf-feedback">
          <p>
            Submit Form {stageNumber} first. Peer review becomes available after
            the form is submitted.
          </p>
        </div>
      )}
      {state?.stage.available && !state.questionnaire && (
        <div className="wf-feedback is-error">
          <p>No active peer review questionnaire is available. Contact an Admin.</p>
        </div>
      )}
      {state?.stage.available && state.questionnaire && (
        !members.length ? (
          <section className="wf-panel">
            <h2>No teammates to review</h2>
            <p className="wf-muted">
              A one-person team does not need peer review.
            </p>
          </section>
        ) : completion.my_complete ? (
          <section className="wf-panel wf-peer-review-completed">
            <h2>Peer review completed</h2>
            <p>
              Your reviews for all teammates are complete. Team progress:{' '}
              {completion.completed_reviewers}/{completion.total_reviewers}{' '}
              members.
            </p>
          </section>
        ) : (
          <>
            <section className="wf-panel" aria-live="polite">
              <h2>{state.questionnaire.title}</h2>
              {state.questionnaire.description && (
                <p>{state.questionnaire.description}</p>
              )}
              <p className="wf-muted">
                Your peer review: {completion.completed_reviews}/
                {completion.required_reviews} teammates complete. Team progress:
                {completion.completed_reviewers}/{completion.total_reviewers}{' '}
                members complete.
              </p>
            </section>
            {members.map((teammate) => (
              <PeerReviewForm
                key={teammate.id}
                questionnaire={state.questionnaire}
                stageNo={stageNumber}
                teammate={teammate}
                response={responses.find(
                  (item) =>
                    String(item.reviewed_user_id) === String(teammate.id),
                )}
                onSaved={handleSaved}
              />
            ))}
          </>
        )
      )}
    </>
  )
}
