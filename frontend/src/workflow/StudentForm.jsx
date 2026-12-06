import { useState } from 'react'
import { Link, useOutletContext, useParams } from 'react-router-dom'
import { apiBlob, apiRequest } from '../api.js'
import { formatWibDate } from '../admin/wib.js'
import { Deadline, Feedback, StageActivity, Status } from './components.jsx'
import {
  documentLabels,
  lockedMessage,
  stageDescriptions,
  stageTitles,
} from './labels.js'
import DocumentList from './DocumentList.jsx'

function FormEditor({ project, workflow, stage, reload }) {
  const [teamName, setTeamName] = useState(project.team_name || '')
  const [overview, setOverview] = useState(project.overview || '')
  const [summary, setSummary] = useState(stage.data.summary || '')
  const [video, setVideo] = useState(project.form4_video_url || '')
  const [youtube, setYoutube] = useState(project.youtube_url || '')
  const [githubUrl, setGithubUrl] = useState(project.github_url || '')
  const [note, setNote] = useState('')
  const [error, setError] = useState(null)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [templateBusy, setTemplateBusy] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const usedBytes = workflow.stages
    .flatMap((item) => item.documents)
    .reduce((sum, doc) => sum + Number(doc.size_bytes || 0), 0)
  const dirty =
    summary !== (stage.data.summary || '') ||
    (stage.stage_no === 1 &&
      (teamName !== (project.team_name || '') ||
        overview !== (project.overview || ''))) ||
    (stage.stage_no === 4 &&
      (video !== (project.form4_video_url || '') ||
        youtube !== (project.youtube_url || ''))) ||
    (stage.stage_no === 5 && githubUrl !== (project.github_url || ''))

  async function save(event) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    const body = { data: { summary } }
    if (stage.stage_no === 1)
      Object.assign(body, { team_name: teamName, overview })
    if (stage.stage_no === 4)
      Object.assign(body, {
        form4_video_url: video || null,
        youtube_url: youtube || null,
      })
    if (stage.stage_no === 5)
      Object.assign(body, {
        github_url: githubUrl.trim() || null,
      })
    try {
      await apiRequest(`/student/stages/${stage.stage_no}`, {
        method: 'PUT',
        body,
      })
      setMessage('Draft tersimpan.')
      reload()
    } catch (failure) {
      setError(failure)
    } finally {
      setBusy(false)
    }
  }
  async function submit(event) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await apiRequest(`/student/stages/${stage.stage_no}/submit`, {
        method: 'POST',
        body: { note },
      })
      reload()
    } catch (failure) {
      setError(failure)
    } finally {
      setBusy(false)
    }
  }

  async function downloadTemplate() {
    setTemplateBusy(true)
    setError(null)
    try {
      const blob = await apiBlob(`/student/stages/${stage.stage_no}/template`)
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = `FORM ${stage.stage_no}.docx`
      document.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
      setMessage(`Template Form ${stage.stage_no} berhasil diunduh.`)
    } catch (failure) {
      setError(failure)
    } finally {
      setTemplateBusy(false)
    }
  }

  return (
    <>
      <title>{`Form ${stage.stage_no} | President University`}</title>
      <Link className="wf-back" to="/student">
        Kembali ke dashboard
      </Link>
      <header className="wf-heading">
        <p className="wf-eyebrow">
          {project.team_name || 'Capstone submission'}
        </p>
        <div className="wf-title-row">
          <h1>
            Form {stage.stage_no} ·{' '}
            {stage.name || stageTitles[stage.stage_no] || `Form ${stage.stage_no}`}
          </h1>
          <Status value={stage.status} />
        </div>
        <p>{stageDescriptions[stage.stage_no]}</p>
      </header>
      <Feedback error={error} message={message} />
      {stage.locked && (
        <div className="wf-feedback">
          <p>{lockedMessage(stage)}</p>
        </div>
      )}
      {stage.past_hard_deadline &&
        !stage.locked &&
        stage.status !== 'approved' &&
        stage.status !== 'submitted' && (
          <div className="wf-feedback is-error" role="alert">
            <p>
              Hard deadline telah lewat ({formatWibDate(stage.hard_deadline)}).
              Pengunggahan dokumen dan pengumpulan form telah ditutup. Hubungi
              Admin untuk perpanjangan deadline jika diperlukan.
            </p>
          </div>
        )}
      <section className="wf-panel wf-template-panel">
        <div className="wf-title-row">
          <h2>Template Form {stage.stage_no}</h2>
          <button
            className="wf-button wf-primary"
            type="button"
            onClick={downloadTemplate}
            disabled={templateBusy}
          >
            {templateBusy ? 'Mengunduh…' : 'Unduh template DOCX'}
          </button>
        </div>
        <p>{stageDescriptions[stage.stage_no]}</p>
        <p className="wf-muted">
          Lengkapi template secara offline, simpan atau ekspor menjadi PDF, lalu
          unggah pada bagian dokumen form di bawah.
          {stage.stage_no === 5 &&
            ' Pastikan seluruh jenis dokumen pada checklist Form 5 juga terpenuhi.'}
        </p>
      </section>
      <div className="wf-form-grid">
        <div className="wf-main-column">
          <section className="wf-panel">
            <h2>Isi form</h2>
            <form className="wf-form" onSubmit={save}>
              <fieldset disabled={!stage.can_edit || busy}>
                <legend className="sr-only">Draft Form {stage.stage_no}</legend>
                {stage.stage_no === 1 && (
                  <>
                    <label>
                      Nama tim
                      <input
                        value={teamName}
                        required
                        maxLength={150}
                        onChange={(event) => setTeamName(event.target.value)}
                      />
                    </label>
                    <label>
                      Ringkasan proyek
                      <textarea
                        required
                        rows={5}
                        maxLength={5000}
                        value={overview}
                        onChange={(event) => setOverview(event.target.value)}
                      />
                    </label>
                  </>
                )}
                <label>
                  Catatan form
                  <textarea
                    rows={4}
                    maxLength={5000}
                    value={summary}
                    onChange={(event) => setSummary(event.target.value)}
                    placeholder="Jelaskan isi dokumen atau perkembangan proyek."
                  />
                </label>
                {stage.stage_no === 4 && (
                  <>
                    <label>
                      Tautan video Form 4
                      <input
                        type="url"
                        maxLength={500}
                        value={video}
                        onChange={(event) => setVideo(event.target.value)}
                        placeholder="https://…"
                      />
                    </label>
                    <label>
                      Tautan YouTube
                      <input
                        type="url"
                        maxLength={500}
                        value={youtube}
                        onChange={(event) => setYoutube(event.target.value)}
                        placeholder="https://www.youtube.com/…"
                      />
                    </label>
                  </>
                )}
                {stage.stage_no === 5 && (
                  <label>
                    Tautan GitHub / Source Code (wajib sebelum kirim Form 5)
                    <input
                      type="url"
                      maxLength={500}
                      value={githubUrl}
                      onChange={(event) => setGithubUrl(event.target.value)}
                      placeholder="https://github.com/…"
                    />
                  </label>
                )}
              </fieldset>
              {stage.stage_no === 5 &&
                /^https?:\/\//i.test(project.github_url || '') && (
                  <p className="wf-muted">
                    Repositori tersimpan:{' '}
                    <a
                      href={project.github_url}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {project.github_url}
                    </a>
                  </p>
                )}
              {stage.can_edit && (
                <div className="wf-actions">
                  <button
                    className="wf-button wf-primary"
                    type="submit"
                    disabled={busy || !dirty}
                  >
                    {busy ? 'Menyimpan…' : 'Simpan draft'}
                  </button>
                  {dirty && (
                    <span className="wf-muted">
                      Ada perubahan yang belum disimpan.
                    </span>
                  )}
                </div>
              )}
            </form>
          </section>
          <DocumentList
            stage={{ ...stage, my_member_id: project.my_membership.member_id }}
            limits={workflow.upload_limits}
            usedBytes={usedBytes}
            canEdit={Boolean(stage.can_upload ?? stage.can_edit) && !busy && !dirty}
            onUploaded={reload}
          />
          {dirty && (
            <p className="wf-muted">
              Simpan draft terlebih dahulu untuk mengunggah atau mengirim form.
            </p>
          )}
          <StageActivity stage={stage} />
        </div>
        <aside>
          <section className="wf-panel">
            <h2>Pengumpulan</h2>
            <Deadline stage={stage} />
            <p className="wf-muted">
              {stage.checklist.completed_count}/{stage.checklist.required_count}{' '}
              dokumen wajib lengkap.
            </p>
            {(!stage.checklist.complete ||
              (stage.stage_no === 5 &&
                !/^https?:\/\//i.test(project.github_url || ''))) && (
              <ul className="wf-missing">
                {stage.checklist.items
                  .filter((item) => !item.complete)
                  .map((item) => (
                    <li key={`${item.doc_type}:${item.member_id}`}>
                      {workflow.upload_limits?.document_limits?.[item.doc_type]
                        ?.label ||
                        documentLabels[item.doc_type] ||
                        `PDF Form ${stage.stage_no}`}
                      {item.member_name ? ` (${item.member_name})` : ''}
                    </li>
                  ))}
                {stage.stage_no === 5 &&
                  !/^https?:\/\//i.test(project.github_url || '') && (
                    <li key="github_url">
                      Tautan GitHub / Source Code (simpan di draft Form 5)
                    </li>
                  )}
              </ul>
            )}
            {!project.my_membership.is_leader && (
              <p>Hanya ketua kelompok yang dapat mengirim form.</p>
            )}
            {stage.status === 'submitted' ? (
              <p>Form telah dikirim dan sedang menunggu keputusan Advisor.</p>
            ) : stage.status === 'approved' ? (
              <p>Form sudah disetujui. Dokumen dapat dibaca kembali.</p>
            ) : null}
            {project.my_membership.is_leader && stage.can_submit && (
              <>
                {!confirming ? (
                  <button
                    className="wf-button wf-primary"
                    type="button"
                    disabled={
                      !stage.checklist.complete ||
                      (stage.stage_no === 5 &&
                        !/^https?:\/\//i.test(project.github_url || '')) ||
                      dirty ||
                      busy
                    }
                    onClick={() => setConfirming(true)}
                  >
                    Kirim ke Advisor
                  </button>
                ) : (
                  <form className="wf-form wf-confirm" onSubmit={submit}>
                    <p>
                      Kirim Form {stage.stage_no} untuk direview
                      {stage.penalty.projected
                        ? ` dengan penalti ${stage.penalty.percent}%`
                        : ''}
                      ?
                    </p>
                    <label>
                      Catatan untuk Advisor (opsional)
                      <textarea
                        rows={3}
                        maxLength={2000}
                        value={note}
                        onChange={(event) => setNote(event.target.value)}
                      />
                    </label>
                    <div className="wf-actions">
                      <button
                        className="wf-button wf-primary"
                        disabled={busy}
                        type="submit"
                      >
                        {busy ? 'Mengirim…' : 'Konfirmasi kirim'}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => setConfirming(false)}
                      >
                        Batal
                      </button>
                    </div>
                  </form>
                )}
              </>
            )}
          </section>
          <section className="wf-panel">
            <h2>Surat pernyataan</h2>
            <p>
              Buat PDF berisi data proyek dan anggota, lalu cetak untuk
              ditandatangani.
            </p>
            <Link to="/student/statement-letter">Buka generator surat</Link>
          </section>
        </aside>
      </div>
    </>
  )
}

export default function StudentForm() {
  const context = useOutletContext()
  const { stageNo } = useParams()
  const stage = context.workflow.stages.find(
    (item) => String(item.stage_no) === stageNo,
  )
  if (!stage)
    return (
      <section>
        <h1>Form tidak ditemukan</h1>
        <Link to="/student">Kembali ke dashboard</Link>
      </section>
    )
  return <FormEditor key={stage.stage_no} {...context} stage={stage} />
}
