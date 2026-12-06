import { useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import useApiResource from '../useApiResource.js'
import { apiRequest } from '../api.js'
import {
  Deadline,
  Feedback,
  ProjectTeam,
  StageActivity,
  Status,
} from './components.jsx'
import { stageTitles } from './labels.js'
import DocumentList from './DocumentList.jsx'
import './workflow.css'

function ReviewActions({ stage, canReview, onDone }) {
  const [action, setAction] = useState('')
  const [note, setNote] = useState('')
  const [comment, setComment] = useState('')
  const [commentFile, setCommentFile] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const reviewable =
    canReview &&
    !stage.locked &&
    stage.status === 'submitted'
  async function send(event, target, body) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      let payload = body
      if (target === 'comments') {
        payload = new FormData()
        payload.append('body', body.body)
        if (commentFile) payload.append('file', commentFile)
      }
      await apiRequest(`/advisor/stages/${stage.submission_id}/${target}`, {
        method: 'POST',
        body: payload,
      })
      setAction('')
      setComment('')
      setCommentFile(null)
      setNote('')
      onDone()
    } catch (failure) {
      setError(failure)
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="wf-panel">
      <h2>Review Advisor</h2>
      <Feedback error={error} />
      {!canReview && (
        <p>
          Akses baca. Keputusan form hanya dapat dibuat oleh Advisor kelompok
          atau Super Admin.
        </p>
      )}
      {canReview && !reviewable && (
        <p>
          {stage.status === 'approved'
            ? 'Form sudah disetujui.'
            : 'Keputusan tersedia setelah kelompok mengirim form ini.'}
        </p>
      )}
      {reviewable &&
        (!action ? (
          <div className="wf-review-actions">
            <button
              className="wf-button wf-primary"
              type="button"
              onClick={() => setAction('approve')}
              disabled={!stage.checklist.complete}
            >
              Setujui form
            </button>
            <button
              className="wf-danger-outline"
              type="button"
              onClick={() => setAction('request-revision')}
            >
              Minta revisi
            </button>
            {!stage.checklist.complete && (
              <p className="wf-danger">
                Dokumen wajib belum lengkap. Minta kelompok melengkapi
                dokumennya.
              </p>
            )}
          </div>
        ) : (
          <form
            className="wf-form wf-confirm"
            onSubmit={(event) => void send(event, action, { note })}
          >
            <h3>
              {action === 'approve'
                ? 'Konfirmasi persetujuan'
                : 'Permintaan revisi'}
            </h3>
            <p>
              {action === 'approve'
                ? 'Persetujuan membuka form berikutnya. Jika ini form aktif terakhir, proyek akan diterbitkan.'
                : 'Jelaskan bagian yang harus diperbaiki oleh kelompok.'}
            </p>
            <label>
              Catatan {action === 'approve' ? '(opsional)' : '(wajib)'}
              <textarea
                required={action !== 'approve'}
                rows={4}
                maxLength={2000}
                value={note}
                onChange={(event) => setNote(event.target.value)}
                disabled={busy}
              />
            </label>
            <div className="wf-actions">
              <button
                className="wf-button wf-primary"
                type="submit"
                disabled={busy || (action !== 'approve' && !note.trim())}
              >
                {busy
                  ? 'Menyimpan…'
                  : action === 'approve'
                    ? 'Konfirmasi setujui'
                    : 'Kirim revisi'}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => setAction('')}
              >
                Batal
              </button>
            </div>
          </form>
        ))}
      {stage.submission_id && (
        <form
          className="wf-form wf-comment-form"
          onSubmit={(event) => void send(event, 'comments', { body: comment })}
        >
          <label>
            Komentar form
            <textarea
              required
              rows={3}
              maxLength={2000}
              value={comment}
              onChange={(event) => setComment(event.target.value)}
              disabled={busy}
            />
          </label>
          <label>
            Lampiran (opsional)
            <input
              key={commentFile?.name || 'empty-comment-file'}
              type="file"
              accept=".pdf,.png,.jpg,.jpeg,.webp,.txt,.doc,.docx,application/pdf,image/png,image/jpeg,image/webp,text/plain,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
              disabled={busy}
              onChange={(event) => {
                const file = event.target.files?.[0] || null
                if (file && file.size > 20 * 1024 * 1024) {
                  setError(new Error('Lampiran maksimal 20 MB.'))
                  setCommentFile(null)
                  return
                }
                setError(null)
                setCommentFile(file)
              }}
            />
            <span className="wf-muted">
              PDF, image, DOC/DOCX, or TXT · maximum 20 MB
            </span>
          </label>
          {commentFile && (
            <p className="wf-muted">Selected: {commentFile.name}</p>
          )}
          <button type="submit" disabled={busy || !comment.trim()}>
            Kirim komentar
          </button>
        </form>
      )}
    </section>
  )
}

function ChangeRequests({ requests, canReview, onDone }) {
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  async function decide(event, id) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    const form = new FormData(event.currentTarget)
    try {
      await apiRequest(
        `/advisor/change-requests/${id}/${form.get('decision')}`,
        { method: 'POST', body: { note: form.get('note').trim() } },
      )
      onDone()
    } catch (failure) {
      setError(failure)
    } finally {
      setBusy(false)
    }
  }
  if (!requests.length) return null
  return (
    <section className="wf-panel">
      <h2>Permintaan perubahan</h2>
      <Feedback error={error} />
      {requests.map((request) => (
        <article key={request.id} className="wf-activity">
          <strong>
            {request.requested_by_name} · {request.status}
          </strong>
          <p>{request.reason}</p>
          {request.review_note && <p>Keputusan: {request.review_note}</p>}
          {canReview && request.status === 'pending' && (
            <form
              className="wf-form"
              onSubmit={(event) => void decide(event, request.id)}
            >
              <label>
                Keputusan
                <select name="decision" disabled={busy}>
                  <option value="approve">Setujui perubahan</option>
                  <option value="reject">Tolak perubahan</option>
                </select>
              </label>
              <label>
                Catatan
                <textarea
                  name="note"
                  rows={2}
                  maxLength={2000}
                  disabled={busy}
                />
              </label>
              <button type="submit" disabled={busy}>
                Simpan keputusan
              </button>
            </form>
          )}
        </article>
      ))}
    </section>
  )
}

export default function AdvisorReview() {
  const { projectId } = useParams()
  const resource = useApiResource(`/advisor/groups/${projectId}`, {
    keepPrevious: true,
  })
  const [search, setSearch] = useSearchParams()
  if (resource.error)
    return <Feedback error={resource.error} retry={resource.reload} />
  if (!resource.payload) return <p role="status">Memuat dokumen kelompok…</p>
  const { project, stages, capabilities, upload_limits, change_requests } =
    resource.payload.data
  const stage =
    stages.find((item) => String(item.stage_no) === search.get('form')) ||
    stages.find((item) =>
      item.status === 'submitted',
    ) ||
    stages[0]
  const safeVideo = /^https?:\/\//i.test(project.form4_video_url || '')
    ? project.form4_video_url
    : null
  const safeGithub = /^https?:\/\//i.test(project.github_url || '')
    ? project.github_url
    : null
  return (
    <div className="wf-page">
      <title>{`Review ${project.team_name || 'Capstone'} | President University`}</title>
      <Link className="wf-back" to="/advisor">
        Kembali ke daftar kelompok
      </Link>
      <header className="wf-heading">
        <p className="wf-eyebrow">
          {project.team_name || 'Kelompok capstone'} · Advisor review
        </p>
        <div className="wf-title-row">
          <h1>{project.title}</h1>
          <Status value={project.status} />
        </div>
        <p>{project.overview}</p>
      </header>
      <nav
        className="wf-form-navigation"
        aria-label="Pilih form untuk direview"
      >
        {stages.map((item) => (
          <Link
            to={`?form=${item.stage_no}`}
            key={item.stage_no}
            aria-current={
              stage?.stage_no === item.stage_no ? 'page' : undefined
            }
            onClick={(event) => {
              event.preventDefault()
              setSearch({ form: item.stage_no })
            }}
          >
            Form {item.stage_no}
            <span>{item.name || stageTitles[item.stage_no] || `Form ${item.stage_no}`}</span>
            <Status value={item.status} />
          </Link>
        ))}
      </nav>
      {stage ? (
        <>
          <div className="wf-form-grid">
            <div className="wf-main-column">
              <section className="wf-panel">
                <div className="wf-title-row">
                  <h2>
                    Form {stage.stage_no} ·{' '}
                    {stage.name ||
                      stageTitles[stage.stage_no] ||
                      `Form ${stage.stage_no}`}
                  </h2>
                  <Status value={stage.status} />
                </div>
                <Deadline stage={stage} />
                <h3>Catatan kelompok</h3>
                <p className="wf-pre-wrap">
                  {stage.data.summary || 'Belum ada catatan.'}
                </p>
                {stage.stage_no === 4 && safeVideo && (
                  <a
                    className="wf-button"
                    href={safeVideo}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Buka video Form 4
                  </a>
                )}
                {stage.stage_no === 5 && safeGithub && (
                  <a
                    className="wf-button"
                    href={safeGithub}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Buka GitHub / Source Code
                  </a>
                )}
              </section>
              <DocumentList
                key={stage.stage_no}
                stage={stage}
                limits={upload_limits}
              />
              <StageActivity stage={stage} />
            </div>
            <aside>
              <ProjectTeam project={project} />
            </aside>
          </div>
          <div className="wf-review-bottom">
            <ReviewActions
              key={stage.stage_no}
              stage={stage}
              canReview={capabilities.review}
              onDone={resource.reload}
            />
            <ChangeRequests
              requests={change_requests}
              canReview={capabilities.review}
              onDone={resource.reload}
            />
          </div>
        </>
      ) : (
        <p>Belum ada form yang dikonfigurasi.</p>
      )}
    </div>
  )
}
