import { lazy, Suspense, useId, useRef, useState } from 'react'
import { Link, useOutletContext } from 'react-router-dom'
import { apiRequest } from '../api.js'
import { formatWibDate } from '../admin/wib.js'
import useApiResource from '../useApiResource.js'
import { Feedback, Status } from './components.jsx'
import { fileSize, statusLabels } from './labels.js'

const PdfViewer = lazy(() => import('./PdfViewer.jsx'))

const declarationText =
  "We declare that this capstone project is our team's work. All sources, quotations, and assistance used have been credited correctly. We are responsible for the submitted report and supporting documents."

function StatementUploadPanel({ doc, canUpload, busy, onUploaded, submissionStatus }) {
  const [file, setFile] = useState(null)
  const [error, setError] = useState(null)
  const [uploading, setUploading] = useState(false)
  const [dragging, setDragging] = useState(false)
  const inputId = useId()
  const controller = useRef(null)

  async function choose(next) {
    setError(null)
    setFile(null)
    if (!next) return
    if (
      !/\.pdf$/i.test(next.name) ||
      (next.type && next.type !== 'application/pdf')
    ) {
      setError(new Error('Choose a PDF document.'))
      return
    }
    if (!next.size || next.size > 100 * 1024 * 1024) {
      setError(new Error('The PDF must be larger than 0 and no more than 100 MB.'))
      return
    }
    const header = new TextDecoder().decode(
      await next.slice(0, 5).arrayBuffer(),
    )
    if (header !== '%PDF-') {
      setError(
        new Error('The file contents are not a valid PDF. Choose another file.'),
      )
      return
    }
    setFile(next)
  }

  async function upload(event) {
    event.preventDefault()
    if (!file || uploading) return
    setUploading(true)
    setError(null)
    controller.current = new AbortController()
    const body = new FormData()
    body.append('file', file)
    try {
      await apiRequest('/student/statement-letter/document', {
        method: 'POST',
        body,
        signal: controller.current.signal,
      })
      setFile(null)
      onUploaded()
    } catch (failure) {
      if (failure.name === 'AbortError') {
        setError(new Error('Upload cancelled.'))
      } else {
        setError(failure)
      }
    } finally {
      setUploading(false)
    }
  }

  if (!canUpload) return null

  return (
    <form className="wf-upload wf-form" onSubmit={upload} aria-busy={uploading}>
      <h3>{doc ? 'Replace signed statement PDF' : 'Upload signed statement PDF'}</h3>
      {doc && (
        <p className="wf-muted">
          The current file will be moved to previous versions after upload.
          {submissionStatus === 'submitted' &&
            ' Your submission stays in the advisor\'s review queue.'}
        </p>
      )}
      <Feedback error={error} />
      <div
        className={`wf-dropzone${dragging ? ' is-dragging' : ''}`}
        onDragOver={(event) => {
          event.preventDefault()
          if (!uploading && !busy) setDragging(true)
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault()
          setDragging(false)
          if (!uploading && !busy) {
            if (event.dataTransfer.files.length !== 1) {
              setError(new Error('Upload one PDF at a time.'))
            } else {
              void choose(event.dataTransfer.files[0])
            }
          }
        }}
      >
        <label htmlFor={inputId}>
          {file ? file.name : 'Choose signed statement PDF or drop it here'}
        </label>
        <p>{file ? fileSize(file.size) : 'PDF · Max 100 MB'}</p>
        <input
          id={inputId}
          type="file"
          accept=".pdf,application/pdf"
          disabled={uploading || busy}
          onChange={(event) => void choose(event.target.files[0])}
        />
      </div>
      <div className="wf-actions">
        <button
          className="wf-button wf-primary"
          type="submit"
          disabled={!file || uploading || busy}
        >
          {uploading
            ? 'Uploading…'
            : doc
              ? 'Upload replacement PDF'
              : 'Upload signed PDF'}
        </button>
        {uploading && (
          <button type="button" onClick={() => controller.current?.abort()}>
            Cancel upload
          </button>
        )}
      </div>
    </form>
  )
}

export default function StatementLetter() {
  const { project, reload: reloadWorkspace } = useOutletContext()
  const submissionResource = useApiResource('/student/statement-letter', {
    keepPrevious: true,
  })
  const submission = submissionResource.payload?.data
  const isLeader = Boolean(project.my_membership?.is_leader)

  const [city, setCity] = useState('Cikarang')
  const [date, setDate] = useState(() =>
    new Intl.DateTimeFormat('en-CA', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      timeZone: 'Asia/Jakarta',
    }).format(new Date()),
  )
  const [declaration, setDeclaration] = useState(declarationText)
  const [submitNote, setSubmitNote] = useState('')
  const [confirmingSubmit, setConfirmingSubmit] = useState(false)
  const [viewing, setViewing] = useState(null)
  const [busy, setBusy] = useState(false)
  const [submitBusy, setSubmitBusy] = useState(false)
  const [error, setError] = useState(null)
  const [message, setMessage] = useState('')

  function refreshAll() {
    submissionResource.reload()
    reloadWorkspace()
  }

  async function generate(event) {
    event.preventDefault()
    if (!city.trim() || !declaration.trim() || !date) return
    setBusy(true)
    setError(null)
    setMessage('')
    try {
      const { createStatementPdf } = await import('./statement-pdf.js')
      const bytes = await createStatementPdf({
        project,
        city: city.trim(),
        date,
        declaration: declaration.trim(),
      })
      const url = URL.createObjectURL(
        new Blob([bytes], { type: 'application/pdf' }),
      )
      const link = document.createElement('a')
      link.href = url
      link.download = `statement-letter-${project.id}.pdf`
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 60000)
      if (submission?.can_edit) {
        await apiRequest('/student/statement-letter', {
          method: 'PUT',
          body: {
            city: city.trim(),
            letter_date: date,
            declaration: declaration.trim(),
          },
        }).catch(() => {})
        refreshAll()
      }
      setMessage(
        'The draft statement PDF is ready. Print it for team signatures, then upload the signed PDF below.',
      )
    } catch (failure) {
      setError(failure)
    } finally {
      setBusy(false)
    }
  }

  async function submitSignedLetter(event) {
    event.preventDefault()
    setSubmitBusy(true)
    setError(null)
    setMessage('')
    try {
      await apiRequest('/student/statement-letter/submit', {
        method: 'POST',
        body: submitNote.trim() ? { note: submitNote.trim() } : {},
      })
      setConfirmingSubmit(false)
      setSubmitNote('')
      setMessage('Statement letter submitted to your advisor.')
      refreshAll()
    } catch (failure) {
      setError(failure)
    } finally {
      setSubmitBusy(false)
    }
  }

  return (
    <>
      <title>Statement Letter | President University</title>
      <Link className="wf-back" to="/student">
        Back to dashboard
      </Link>
      <header className="wf-heading">
        <p className="wf-eyebrow">Student · Separate statement letter form</p>
        <div className="wf-title-row">
          <h1>Statement letter</h1>
          {submission && <Status value={submission.status} />}
        </div>
        <p>
          This form is separate from the main sequential forms (Forms 1–5/6).
          Generate the draft PDF, collect team signatures, and upload the
          signed PDF for advisor review.
        </p>
      </header>
      <Feedback
        error={error || submissionResource.error}
        message={message}
        retry={submissionResource.error ? submissionResource.reload : undefined}
      />

      {submission && (
        <section
          className="wf-panel"
          aria-labelledby="statement-submission-heading"
        >
          <div className="wf-title-row">
            <h2 id="statement-submission-heading">
              Signed statement letter submission
            </h2>
          </div>

          {submission.status === 'revision_needed' && submission.review_note && (
            <div className="wf-feedback is-error" role="alert">
              <p>
                <strong>Revision requested:</strong> {submission.review_note}
              </p>
            </div>
          )}
          {submission.status === 'approved' && (
            <p>
              This statement letter has been approved by your advisor
              {submission.reviewed_by_name
                ? ` (${submission.reviewed_by_name})`
                : ''}
              .
            </p>
          )}
          {submission.status === 'submitted' && (
            <p>
              Your signed statement letter was submitted and is awaiting advisor
              review. You can still replace the PDF below without waiting; the
              advisor will review the latest version.
            </p>
          )}

          {submission.active_document ? (
            <div className="wf-document">
              <div>
                <strong>{submission.active_document.original_name}</strong>
                <p>
                  {fileSize(submission.active_document.size_bytes)} · Version{' '}
                  {submission.active_document.version} ·{' '}
                  {submission.active_document.uploaded_by_name || 'Team leader'}
                </p>
              </div>
              <div className="wf-actions">
                <button
                  type="button"
                  onClick={() => setViewing(submission.active_document)}
                >
                  View PDF
                </button>
              </div>
            </div>
          ) : (
            <p className="wf-muted">No signed statement letter PDF uploaded yet.</p>
          )}

          {!isLeader && (
            <p className="wf-muted">
              Only the group leader can upload or submit the signed statement
              letter.
            </p>
          )}

          <StatementUploadPanel
            doc={submission.active_document}
            canUpload={submission.can_upload}
            submissionStatus={submission.status}
            busy={submitBusy}
            onUploaded={() => {
              setMessage('Signed statement letter PDF uploaded.')
              refreshAll()
            }}
          />

          {submission.can_submit && (
            <div className="wf-confirm">
              {!confirmingSubmit ? (
                <button
                  className="wf-button wf-primary"
                  type="button"
                  disabled={submitBusy}
                  onClick={() => setConfirmingSubmit(true)}
                >
                  Submit statement letter to advisor
                </button>
              ) : (
                <form className="wf-form" onSubmit={submitSignedLetter}>
                  <label>
                    Note for advisor (optional)
                    <textarea
                      rows={2}
                      maxLength={2000}
                      value={submitNote}
                      disabled={submitBusy}
                      onChange={(event) => setSubmitNote(event.target.value)}
                    />
                  </label>
                  <div className="wf-actions">
                    <button
                      className="wf-button wf-primary"
                      type="submit"
                      disabled={submitBusy}
                    >
                      {submitBusy ? 'Submitting…' : 'Confirm submission'}
                    </button>
                    <button
                      type="button"
                      disabled={submitBusy}
                      onClick={() => setConfirmingSubmit(false)}
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}

          {submission.archived_documents?.length > 0 && (
            <details className="wf-archive">
              <summary>
                Previous versions ({submission.archived_documents.length})
              </summary>
              {submission.archived_documents.map((doc) => (
                <div className="wf-document" key={doc.id}>
                  <div>
                    <strong>{doc.original_name}</strong>
                    <p>
                      {fileSize(doc.size_bytes)} · Version {doc.version}
                    </p>
                  </div>
                  <button type="button" onClick={() => setViewing(doc)}>
                    View PDF
                  </button>
                </div>
              ))}
            </details>
          )}

          {submission.history?.length > 0 && (
            <details className="wf-archive">
              <summary>
                Submission history ({submission.history.length})
              </summary>
              {submission.history.map((entry) => (
                <article className="wf-activity" key={entry.id}>
                  <header className="wf-activity-header">
                    <div>
                      <strong>{entry.changed_by_name || 'User'}</strong>
                      <span className="wf-activity-byline">
                        {statusLabels[entry.to_status] || entry.to_status}
                      </span>
                    </div>
                    <time>{formatWibDate(entry.created_at)}</time>
                  </header>
                  {entry.note && <p>{entry.note}</p>}
                </article>
              ))}
            </details>
          )}
        </section>
      )}

      <div className="wf-form-grid">
        <section className="wf-panel">
          <h2>Generate draft PDF</h2>
          <form className="wf-form" onSubmit={generate}>
            <fieldset disabled={busy}>
              <legend className="sr-only">Statement letter details</legend>
              <label>
                City
                <input
                  required
                  maxLength={100}
                  value={city}
                  onChange={(event) => setCity(event.target.value)}
                />
              </label>
              <label>
                Date
                <input
                  required
                  type="date"
                  value={date}
                  onChange={(event) => setDate(event.target.value)}
                />
              </label>
              <label>
                Declaration
                <textarea
                  required
                  rows={8}
                  maxLength={5000}
                  value={declaration}
                  onChange={(event) => setDeclaration(event.target.value)}
                />
              </label>
            </fieldset>
            <button
              className="wf-button wf-primary"
              type="submit"
              disabled={busy}
            >
              {busy ? 'Creating PDF…' : 'Download draft statement PDF'}
            </button>
          </form>
          <p className="wf-muted">
            This generated PDF is a draft for printing and signatures. Upload
            the signed copy in the submission section above.
          </p>
        </section>
        <aside>
          <section className="wf-panel wf-letter-preview">
            <img
              src="/president-university.jpg"
              alt="President University"
              width="60"
              height="60"
            />
            <h2>Capstone Project Statement</h2>
            <dl className="wf-meta">
              <div>
                <dt>Title</dt>
                <dd>{project.title}</dd>
              </div>
              <div>
                <dt>Team</dt>
                <dd>{project.team_name || 'Not set'}</dd>
              </div>
              <div>
                <dt>Advisor</dt>
                <dd>{project.advisor?.name || 'Not assigned'}</dd>
              </div>
            </dl>
            <p>{declaration}</p>
            <p>
              {city} · {date}
            </p>
            <p className="wf-muted">
              Signature space is provided for {project.members.length} team
              members.
            </p>
          </section>
        </aside>
      </div>

      {viewing && (
        <Suspense fallback={<p role="status">Loading PDF viewer…</p>}>
          <PdfViewer
            document={viewing}
            filePath={`/statement-letters/${viewing.id}/file`}
            onClose={() => setViewing(null)}
          />
        </Suspense>
      )}
    </>
  )
}
