import { useEffect, useId, useRef, useState } from 'react'
import { apiRequest } from '../api.js'
import { Feedback } from './components.jsx'
import { fileSize } from './labels.js'

export default function UploadPanel({
  stage,
  limits,
  usedBytes,
  docType,
  replacing,
  onDone,
  onCancel,
}) {
  const [file, setFile] = useState(null)
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  const [dragging, setDragging] = useState(false)
  const controller = useRef(null)
  const input = useRef(null)
  const inputId = useId()
  const rule = limits.document_limits[docType]
  const maxMb = Math.min(
    limits.max_upload_mb,
    rule?.max_mb ?? limits.total_project_mb,
  )
  const allowed = !rule || rule.extensions.includes('pdf')
  useEffect(() => () => controller.current?.abort(), [])

  async function choose(next) {
    setError(null)
    setFile(null)
    if (!next) return
    if (
      !/\.pdf$/i.test(next.name) ||
      (next.type && next.type !== 'application/pdf')
    )
      return setError(new Error('Choose a PDF document.'))
    if (!next.size || next.size > maxMb * 1024 * 1024)
      return setError(
        new Error(`The PDF must be larger than 0 and no more than ${maxMb} MB.`),
      )
    if (
      usedBytes - Number(replacing?.size_bytes || 0) + next.size >
      limits.total_project_mb * 1024 * 1024
    )
      return setError(new Error('This file exceeds the project storage limit.'))
    const header = new TextDecoder().decode(
      await next.slice(0, 5).arrayBuffer(),
    )
    if (header !== '%PDF-')
      return setError(
        new Error('The file contents are not a valid PDF. Choose another file.'),
      )
    setFile(next)
  }

  async function upload(event) {
    event.preventDefault()
    if (!file || busy) return
    setBusy(true)
    setError(null)
    controller.current = new AbortController()
    const body = new FormData()
    body.append('file', file)
    body.append('doc_type', docType)
    if (replacing) body.append('replace_document_id', replacing.id)
    try {
      await apiRequest(`/student/stages/${stage.stage_no}/documents`, {
        method: 'POST',
        body,
        signal: controller.current.signal,
      })
      onDone()
    } catch (failure) {
      if (failure.name === 'AbortError')
        setError(
          new Error(
            'Upload cancelled. Refresh the list before trying again.',
          ),
        )
      else setError(failure)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="wf-upload wf-form" onSubmit={upload} aria-busy={busy}>
      <h3>{replacing ? 'Replace document version' : 'Upload PDF'}</h3>
      {replacing && (
        <p>The previous version will be archived after the upload succeeds.</p>
      )}
      <Feedback error={error} />
      {!allowed ? (
        <>
          <p role="alert">
            PDF uploads for this document type are disabled. Contact an Admin
            to update the format settings.
          </p>
          <button type="button" onClick={onCancel}>
            Cancel
          </button>
        </>
      ) : (
        <>
          <div
            className={`wf-dropzone${dragging ? ' is-dragging' : ''}`}
            onDragOver={(event) => {
              event.preventDefault()
              if (!busy) setDragging(true)
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(event) => {
              event.preventDefault()
              setDragging(false)
              if (!busy) {
                if (event.dataTransfer.files.length !== 1)
                  setError(new Error('Upload one PDF at a time.'))
                else void choose(event.dataTransfer.files[0])
              }
            }}
          >
            <label htmlFor={inputId}>
              {file ? file.name : 'Choose a PDF or drop it here'}
            </label>
            <p>{file ? fileSize(file.size) : `PDF · Max ${maxMb} MB`}</p>
            <input
              ref={input}
              id={inputId}
              type="file"
              accept=".pdf,application/pdf"
              disabled={busy}
              onChange={(event) => void choose(event.target.files[0])}
            />
          </div>
          <p className="wf-muted">
            {fileSize(usedBytes)} of {limits.total_project_mb} MB used across the
            project.
          </p>
          {busy && <p role="status">Uploading {file?.name}…</p>}
          <div className="wf-actions">
            <button
              className="wf-button wf-primary"
              disabled={!file || busy}
              type="submit"
            >
              {busy
                ? 'Uploading…'
                : replacing
                  ? 'Upload new version'
                  : 'Upload document'}
            </button>
            {busy ? (
              <button type="button" onClick={() => controller.current?.abort()}>
                Cancel upload
              </button>
            ) : (
              <button type="button" onClick={onCancel}>
                Cancel
              </button>
            )}
          </div>
        </>
      )}
    </form>
  )
}
