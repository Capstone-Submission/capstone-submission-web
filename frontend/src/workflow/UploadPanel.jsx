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
      return setError(new Error('Pilih dokumen berformat PDF.'))
    if (!next.size || next.size > maxMb * 1024 * 1024)
      return setError(
        new Error(`Ukuran PDF harus lebih dari 0 dan maksimal ${maxMb} MB.`),
      )
    if (
      usedBytes - Number(replacing?.size_bytes || 0) + next.size >
      limits.total_project_mb * 1024 * 1024
    )
      return setError(new Error('File ini melampaui batas penyimpanan proyek.'))
    const header = new TextDecoder().decode(
      await next.slice(0, 5).arrayBuffer(),
    )
    if (header !== '%PDF-')
      return setError(
        new Error('Isi file tidak dikenali sebagai PDF. Pilih PDF yang valid.'),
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
            'Pengunggahan dibatalkan. Muat ulang daftar sebelum mengunggah kembali.',
          ),
        )
      else setError(failure)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="wf-upload wf-form" onSubmit={upload} aria-busy={busy}>
      <h3>{replacing ? 'Ganti versi dokumen' : 'Unggah PDF'}</h3>
      {replacing && (
        <p>Versi sebelumnya akan diarsipkan setelah unggahan berhasil.</p>
      )}
      <Feedback error={error} />
      {!allowed ? (
        <>
          <p role="alert">
            PDF untuk jenis dokumen ini dinonaktifkan. Hubungi Admin untuk
            pengaturan format.
          </p>
          <button type="button" onClick={onCancel}>
            Batal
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
                  setError(new Error('Unggah satu PDF setiap kali.'))
                else void choose(event.dataTransfer.files[0])
              }
            }}
          >
            <label htmlFor={inputId}>
              {file ? file.name : 'Pilih PDF atau tarik file ke sini'}
            </label>
            <p>{file ? fileSize(file.size) : `PDF · Maksimal ${maxMb} MB`}</p>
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
            Terpakai {fileSize(usedBytes)} dari {limits.total_project_mb} MB
            untuk seluruh proyek.
          </p>
          {busy && <p role="status">Mengunggah {file?.name}…</p>}
          <div className="wf-actions">
            <button
              className="wf-button wf-primary"
              disabled={!file || busy}
              type="submit"
            >
              {busy
                ? 'Mengunggah…'
                : replacing
                  ? 'Unggah versi baru'
                  : 'Unggah dokumen'}
            </button>
            {busy ? (
              <button type="button" onClick={() => controller.current?.abort()}>
                Batalkan unggahan
              </button>
            ) : (
              <button type="button" onClick={onCancel}>
                Batal
              </button>
            )}
          </div>
        </>
      )}
    </form>
  )
}
