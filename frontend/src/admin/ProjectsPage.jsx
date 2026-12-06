import { useState } from 'react'
import { apiBlob } from '../api.js'
import { adminRequest, formatDate, queryString, statusNames } from './api.js'
import {
  addDaysWibInput,
  formatWibDate,
  isoToWibInput,
  wibInputToIso,
} from './wib.js'
import useApiResource from '../useApiResource.js'
import {
  EmptyRow,
  FormActions,
  Modal,
  Notice,
  Pagination,
  ResourceState,
} from './components.jsx'

const STAGE_STATUS_LABELS = {
  not_started: 'Belum mulai',
  draft: 'Draft',
  submitted: 'Diajukan',
  revision_needed: 'Perlu revisi',
  approved: 'Disetujui',
}

async function openProtectedDocument(docId) {
  const blob = await apiBlob(`/documents/${docId}/file`)
  const blobUrl = URL.createObjectURL(blob)
  window.open(blobUrl, '_blank', 'noopener,noreferrer')
  setTimeout(() => URL.revokeObjectURL(blobUrl), 60000)
}

function ProjectEditor({ project, mode, staff, onClose, onSaved }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  async function submit(event) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const status = form.get('status')
    const unpublish = status === 'unpublish'
    const path = `/admin/projects/${project.id}/${mode === 'advisor' ? 'advisor' : unpublish ? 'unpublish' : 'status'}`
    const body =
      mode === 'advisor'
        ? { advisor_id: form.get('advisor_id') }
        : unpublish
          ? { reason: String(form.get('reason') || '').trim() }
          : { status, reason: String(form.get('reason') || '').trim() }
    setBusy(true)
    setError(null)
    try {
      await adminRequest(path, { method: unpublish ? 'POST' : 'PATCH', body })
      onSaved(
        mode === 'advisor'
          ? 'Pembimbing proyek diperbarui.'
          : 'Status proyek diperbarui.',
      )
    } catch (failure) {
      setError(failure)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      title={mode === 'advisor' ? 'Ganti pembimbing' : 'Override status proyek'}
      busy={busy}
      onClose={onClose}
    >
      <p className="admin-help">{project.title}</p>
      <form className="admin-form" onSubmit={submit}>
        <Notice error={error} />
        {mode === 'advisor' ? (
          <div>
            <label htmlFor="project-advisor">Dosen pembimbing</label>
            <select
              id="project-advisor"
              name="advisor_id"
              defaultValue={
                staff.some((person) => person.id === project.advisor?.id)
                  ? project.advisor.id
                  : ''
              }
              required
            >
              <option value="">Pilih staff / dosen aktif</option>
              {staff.map((person) => (
                <option key={person.id} value={person.id}>
                  {person.name}
                </option>
              ))}
            </select>
          </div>
        ) : (
          <>
            <div>
              <label htmlFor="project-status">Status baru</label>
              <select
                id="project-status"
                name="status"
                required
                defaultValue=""
              >
                <option value="">Pilih status</option>
                {Object.entries(statusNames).map(([value, label]) => (
                  <option key={value} value={value}>
                    {value === 'approved' ? 'Setujui dan terbitkan' : label}
                  </option>
                ))}
                {project.is_published && (
                  <option value="unpublish">Batalkan publikasi (Take down)</option>
                )}
              </select>
            </div>
            <div>
              <label htmlFor="project-reason">Alasan perubahan</label>
              <textarea
                id="project-reason"
                name="reason"
                required
                maxLength={2000}
                rows={3}
              />
            </div>
            <p className="admin-help">
              Status Disetujui dan Terbit akan memublikasikan proyek ke katalog.
              Setiap perubahan dicatat dalam audit.
            </p>
          </>
        )}
        <FormActions busy={busy} onCancel={onClose} />
      </form>
    </Modal>
  )
}

function ProjectHistory({ project, onClose }) {
  const history = useApiResource(`/admin/projects/${project.id}/history`)
  return (
    <Modal title="Riwayat administrasi proyek" onClose={onClose}>
      <p className="admin-help">{project.title}</p>
      <ResourceState resource={history} />
      {history.payload && (
        <ul className="admin-history">
          {!history.payload.data.length && (
            <li>Belum ada perubahan dari panel Admin.</li>
          )}
          {history.payload.data.map((entry) => (
            <li key={entry.id}>
              <strong>
                {entry.action === 'projects.status_overridden'
                  ? 'Status diperbarui'
                  : 'Pembimbing diganti'}
              </strong>
              <span className="admin-cell-secondary">
                {entry.actor_name} — {formatDate(entry.created_at)}
              </span>
              {entry.details.reason && <p>{entry.details.reason}</p>}
              <details>
                <summary>Lihat perubahan</summary>
                <pre>{JSON.stringify(entry.details, null, 2)}</pre>
              </details>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  )
}

function ExtendDeadlineModal({ projectId, stage, onClose, onExtended }) {
  const [newDeadline, setNewDeadline] = useState(() =>
    isoToWibInput(
      stage.deadline || new Date(Date.now() + 7 * 86400000).toISOString(),
    ),
  )
  const [newHardDeadline, setNewHardDeadline] = useState(() =>
    isoToWibInput(stage.hard_deadline) ||
    addDaysWibInput(
      isoToWibInput(
        stage.deadline || new Date(Date.now() + 7 * 86400000).toISOString(),
      ),
      7,
    ),
  )
  const [hardTouched, setHardTouched] = useState(false)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  function handleSoftChange(value) {
    setError(null)
    setNewDeadline(value)
    if (!hardTouched) {
      setNewHardDeadline(addDaysWibInput(value, 7))
    }
  }

  async function submit(event) {
    event.preventDefault()
    if (!newDeadline) {
      setError(new Error('Pilih tanggal dan waktu perpanjangan (WIB).'))
      return
    }
    if (!reason.trim()) {
      setError(new Error('Alasan perpanjangan wajib diisi.'))
      return
    }
    const iso = wibInputToIso(newDeadline)
    const hardIso = newHardDeadline ? wibInputToIso(newHardDeadline) : null
    if (stage.deadline && new Date(iso) < new Date(stage.deadline)) {
      setError(
        new Error(
          'Soft deadline baru tidak boleh lebih awal dari soft deadline saat ini.',
        ),
      )
      return
    }
    if (hardIso && new Date(hardIso) < new Date(iso)) {
      setError(
        new Error(
          'Hard deadline baru tidak boleh lebih awal dari soft deadline baru.',
        ),
      )
      return
    }
    const resolvedHardMs = hardIso
      ? new Date(hardIso).getTime()
      : new Date(iso).getTime() + 7 * 86400000
    const softAdvanced =
      !stage.deadline || new Date(iso) > new Date(stage.deadline)
    const hardAdvanced =
      !stage.hard_deadline ||
      resolvedHardMs > new Date(stage.hard_deadline).getTime()
    if (!softAdvanced && !hardAdvanced) {
      setError(
        new Error(
          'Perpanjang minimal soft deadline atau hard deadline lebih lambat dari batas saat ini.',
        ),
      )
      return
    }

    setBusy(true)
    setError(null)
    try {
      await adminRequest(
        `/admin/groups/${projectId}/stages/${stage.stage_no}/extension`,
        {
          method: 'POST',
          body: {
            new_deadline: iso,
            ...(hardIso ? { new_hard_deadline: hardIso } : {}),
            reason: reason.trim(),
          },
        },
      )
      onExtended(
        `Deadline & batas upload Form ${stage.stage_no} berhasil diperpanjang.`,
      )
    } catch (failure) {
      setError(failure)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      title={`Perpanjang deadline Form ${stage.stage_no}`}
      busy={busy}
      onClose={onClose}
    >
      <p className="admin-help">
        Soft deadline saat ini: <strong>{formatWibDate(stage.deadline)}</strong>
        <br />
        Hard deadline saat ini:{' '}
        <strong>{formatWibDate(stage.hard_deadline)}</strong>
      </p>
      <form className="admin-form" onSubmit={submit}>
        <Notice error={error} />
        <div>
          <label htmlFor="ext-deadline">Soft deadline baru (WIB)</label>
          <input
            id="ext-deadline"
            type="datetime-local"
            required
            value={newDeadline}
            onChange={(event) => handleSoftChange(event.target.value)}
          />
        </div>
        <div>
          <label htmlFor="ext-hard-deadline">
            Hard deadline / tutup upload baru (WIB)
          </label>
          <input
            id="ext-hard-deadline"
            type="datetime-local"
            value={newHardDeadline}
            min={newDeadline || undefined}
            onChange={(event) => {
              setError(null)
              setHardTouched(Boolean(event.target.value))
              setNewHardDeadline(event.target.value)
            }}
          />
          <p className="admin-help">
            Default +7 hari (± 1 minggu) dari soft deadline baru agar grup dapat
            mengunggah kembali.
          </p>
        </div>
        <div>
          <label htmlFor="ext-reason">Alasan perpanjangan</label>
          <textarea
            id="ext-reason"
            rows={3}
            maxLength={2000}
            required
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            placeholder="Contoh: Kendala teknis atau izin sakit anggota tim"
          />
        </div>
        <p className="admin-help">
          Perpanjangan hanya mengubah perhitungan penalti untuk form yang belum
          dikumpulkan. Form yang sudah telat dikumpulkan tetap mencatat riwayat
          sebelumnya.
        </p>
        <FormActions
          busy={busy}
          onCancel={onClose}
          label="Konfirmasi perpanjangan"
        />
      </form>
    </Modal>
  )
}

function TakeDownModal({ project, onClose, onSaved }) {
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  async function submit(event) {
    event.preventDefault()
    if (!reason.trim()) {
      setError(new Error('Alasan take down wajib diisi.'))
      return
    }
    setBusy(true)
    setError(null)
    try {
      await adminRequest(`/admin/projects/${project.id}/take-down`, {
        method: 'POST',
        body: { reason: reason.trim() },
      })
      onSaved('Proyek diturunkan dari katalog publik.')
    } catch (failure) {
      setError(failure)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal title="Take down proyek terbit" busy={busy} onClose={onClose}>
      <p className="admin-help">{project.title}</p>
      <form className="admin-form" onSubmit={submit}>
        <Notice error={error} />
        <div>
          <label htmlFor="td-reason">Alasan take down</label>
          <textarea
            id="td-reason"
            rows={3}
            maxLength={2000}
            required
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
        </div>
        <FormActions
          busy={busy}
          onCancel={onClose}
          label="Take down proyek"
        />
      </form>
    </Modal>
  )
}

function GroupProjectDetailModal({ projectId, onClose, onUpdated }) {
  const detail = useApiResource(`/admin/groups/${projectId}`)
  const [selectedStageNo, setSelectedStageNo] = useState(1)
  const [extendingStage, setExtendingStage] = useState(null)
  const [takingDown, setTakingDown] = useState(false)
  const [docError, setDocError] = useState(null)
  const [notice, setNotice] = useState('')

  const data = detail.payload?.data
  const activeStage =
    data?.stages?.find((item) => item.stage_no === selectedStageNo) ||
    data?.stages?.[0]
  const criteria = data?.peer_review?.questionnaire?.criteria || []
  const ratingCriteria = criteria.filter((c) => (c.type || 'rating') !== 'essay')
  const essayCriteria = criteria.filter((c) => c.type === 'essay')

  async function handleViewDoc(docId) {
    setDocError(null)
    try {
      await openProtectedDocument(docId)
    } catch (failure) {
      setDocError(failure)
    }
  }

  return (
    <Modal title="Detail grup & proyek" busy={false} onClose={onClose}>
      <ResourceState resource={detail} />
      <Notice error={docError} message={notice} />

      {data && (
        <div className="admin-group-detail">
          <div className="admin-group-header">
            <div>
              <h3>{data.project.title}</h3>
              <p className="admin-help">
                Tim: <strong>{data.project.team_name || 'Belum diisi'}</strong>{' '}
                • Pembimbing:{' '}
                <strong>
                  {data.project.advisor?.name || 'Belum ditentukan'}
                </strong>{' '}
                • Tahun ajaran {data.project.period.academic_year}
              </p>
            </div>
            {data.project.is_published && (
              <button
                type="button"
                className="admin-danger"
                onClick={() => setTakingDown(true)}
              >
                Take down
              </button>
            )}
          </div>

          <div className="admin-group-members">
            <strong>Anggota tim:</strong>{' '}
            {data.project.members
              .map((m) => `${m.name}${m.is_leader ? ' (Ketua)' : ''}`)
              .join(', ')}
            {data.project.github_url &&
              /^https?:\/\//i.test(data.project.github_url) && (
                <div style={{ marginTop: '6px' }}>
                  <strong>GitHub / Source Code:</strong>{' '}
                  <a
                    href={data.project.github_url}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {data.project.github_url}
                  </a>
                </div>
              )}
          </div>

          <div className="admin-stage-tabs" role="tablist" aria-label="Pilih form">
            {data.stages.map((stage) => (
              <button
                key={stage.stage_no}
                type="button"
                role="tab"
                aria-selected={stage.stage_no === selectedStageNo}
                className={
                  stage.stage_no === selectedStageNo ? 'admin-primary' : ''
                }
                onClick={() => setSelectedStageNo(stage.stage_no)}
              >
                Form {stage.stage_no}
                {(stage.penalty.applied || stage.overdue) && (
                  <span className="admin-late-dot" title="Terlambat" />
                )}
              </button>
            ))}
          </div>

          {activeStage && (
            <div className="admin-stage-panel">
              <div className="admin-section-heading">
                <div>
                  <strong>
                    Form {activeStage.stage_no}: {activeStage.name}
                  </strong>
                  <p className="admin-help">
                    Status:{' '}
                    <span
                      className={`admin-status-label ${['approved', 'published'].includes(activeStage.status) ? 'is-success' : ''} ${activeStage.status === 'revision_needed' ? 'is-danger' : ''}`}
                    >
                      {STAGE_STATUS_LABELS[activeStage.status] ||
                        activeStage.status}
                    </span>{' '}
                    {activeStage.locked && '• Terkunci'}
                    {activeStage.past_hard_deadline &&
                      ' • Upload ditutup (lewat hard deadline)'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setExtendingStage(activeStage)}
                >
                  Perpanjang deadline
                </button>
              </div>

              <div className="admin-stage-meta-grid">
                <div>
                  <span className="admin-cell-secondary">
                    Soft &amp; Hard deadline
                  </span>
                  <strong>Soft: {formatWibDate(activeStage.deadline)}</strong>
                  <span className="admin-cell-secondary">
                    Hard (tutup upload):{' '}
                    <strong>{formatWibDate(activeStage.hard_deadline)}</strong>
                  </span>
                  {activeStage.deadline_source && (
                    <span className="admin-cell-secondary">
                      Sumber:{' '}
                      {activeStage.deadline_source === 'extension'
                        ? 'Perpanjangan grup'
                        : 'Deadline periode'}
                    </span>
                  )}
                </div>
                <div>
                  <span className="admin-cell-secondary">Status keterlambatan</span>
                  {activeStage.past_hard_deadline ? (
                    <strong className="admin-danger">
                      Tutup upload (lewat hard deadline)
                    </strong>
                  ) : activeStage.penalty.applied ? (
                    <strong className="admin-danger">
                      Terlambat — Penalti {activeStage.penalty.percent}%
                    </strong>
                  ) : activeStage.overdue ? (
                    <strong className="admin-danger">
                      Melewati soft deadline (proyeksi penalti{' '}
                      {activeStage.penalty.percent}%)
                    </strong>
                  ) : (
                    <strong>Tepat waktu (0%)</strong>
                  )}
                </div>
              </div>

              <div className="admin-subsection">
                <strong>
                  Dokumen ({activeStage.documents.length})
                  {activeStage.checklist && (
                    <span className="admin-cell-secondary">
                      {' '}
                      • Checklist wajib: {activeStage.checklist.completed_count}/
                      {activeStage.checklist.required_count} lengkap
                    </span>
                  )}
                </strong>
                {activeStage.checklist?.items?.length > 0 && (
                  <div className="admin-stage-chips">
                    {activeStage.checklist.items.map((item) => (
                      <span
                        key={`${item.doc_type}:${item.member_id || 'group'}`}
                        className={`admin-status-label ${item.complete ? 'is-success' : ''}`}
                      >
                        {item.doc_type}
                        {item.member_name ? ` (${item.member_name})` : ''}:{' '}
                        {item.complete ? 'Lengkap' : 'Belum'}
                      </span>
                    ))}
                  </div>
                )}
                {activeStage.documents.length === 0 ? (
                  <p className="admin-help">Belum ada dokumen aktif.</p>
                ) : (
                  <ul className="admin-doc-list">
                    {activeStage.documents.map((doc) => (
                      <li key={doc.id}>
                        <div>
                          <span>{doc.original_name || doc.doc_type}</span>
                          <span className="admin-cell-secondary">
                            v{doc.version} •{' '}
                            {doc.size_bytes
                              ? `${(doc.size_bytes / (1024 * 1024)).toFixed(2)} MB`
                              : 'ukuran tidak tersedia'}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleViewDoc(doc.id)}
                        >
                          Buka PDF
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="admin-subsection">
                <strong>
                  Riwayat perpanjangan ({activeStage.extensions.length})
                </strong>
                {activeStage.extensions.length === 0 ? (
                  <p className="admin-help">Belum ada perpanjangan deadline.</p>
                ) : (
                  <ul className="admin-history">
                    {activeStage.extensions.map((ext) => (
                      <li key={ext.id}>
                        <strong>
                          Soft: {formatWibDate(ext.new_deadline)}
                          {ext.new_hard_deadline
                            ? ` · Hard: ${formatWibDate(ext.new_hard_deadline)}`
                            : ''}
                        </strong>
                        <span className="admin-cell-secondary">
                          Oleh {ext.granted_by_name || 'Admin'}
                        </span>
                        <p>{ext.reason}</p>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="admin-subsection">
                <strong>Riwayat status ({activeStage.history.length})</strong>
                {activeStage.history.length === 0 ? (
                  <p className="admin-help">Belum ada perubahan status.</p>
                ) : (
                  <ul className="admin-history">
                    {activeStage.history.map((entry) => (
                      <li key={entry.id}>
                        <strong>
                          {entry.from_status} → {entry.to_status}
                        </strong>
                        <span className="admin-cell-secondary">
                          {entry.changed_by_name || 'Sistem'} —{' '}
                          {formatWibDate(entry.created_at)}
                        </span>
                        {entry.note && <p>{entry.note}</p>}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}

          {data.change_requests.length > 0 && (
            <div className="admin-subsection">
              <strong>
                Permintaan revisi setelah publikasi (
                {data.change_requests.length})
              </strong>
              <ul className="admin-history">
                {data.change_requests.map((cr) => (
                  <li key={cr.id}>
                    <strong>{cr.status.toUpperCase()}</strong> —{' '}
                    {cr.requested_by_name}
                    <p>{cr.reason}</p>
                    {cr.review_note && (
                      <span className="admin-cell-secondary">
                        Catatan: {cr.review_note}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {data.peer_review?.questionnaire && (
            <div className="admin-subsection">
              <strong>
                Ringkasan Peer Review ({data.peer_review.questionnaire.title})
              </strong>
              {data.peer_review.summary.length === 0 ? (
                <p className="admin-help">Belum ada anggota.</p>
              ) : (
                <ul className="admin-doc-list">
                  {data.peer_review.summary.map((member) => (
                    <li key={member.user_id}>
                      <div>
                        <span>{member.name}</span>
                        <span className="admin-cell-secondary">
                          {member.response_count} ulasan
                        </span>
                      </div>
                      <strong>
                        {member.overall_average != null
                          ? `Rata-rata ${member.overall_average}`
                          : 'Belum dinilai'}
                      </strong>
                    </li>
                  ))}
                </ul>
              )}

              {data.peer_review.responses?.length > 0 && (
                <details>
                  <summary>
                    Lihat rincian ulasan &amp; jawaban essay (
                    {data.peer_review.responses.length})
                  </summary>
                  <ul className="admin-history">
                    {data.peer_review.responses.map((resp) => (
                      <li key={resp.id}>
                        <strong>
                          {resp.reviewer_name} → {resp.reviewed_user_name}
                        </strong>
                        {ratingCriteria.length > 0 && (
                          <div className="admin-stage-chips">
                            {ratingCriteria.map((criterion) => (
                              <span
                                key={criterion.key}
                                className="admin-status-label"
                              >
                                {criterion.label}:{' '}
                                {resp.scores?.[criterion.key] ?? '-'}
                              </span>
                            ))}
                          </div>
                        )}
                        {essayCriteria.map((criterion) =>
                          resp.answers?.[criterion.key] ? (
                            <p key={criterion.key}>
                              <strong>{criterion.label}:</strong>{' '}
                              {resp.answers[criterion.key]}
                            </p>
                          ) : null,
                        )}
                        {resp.comments && (
                          <p className="admin-cell-secondary">
                            Catatan: {resp.comments}
                          </p>
                        )}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </div>
          )}
        </div>
      )}

      {extendingStage && (
        <ExtendDeadlineModal
          projectId={projectId}
          stage={extendingStage}
          onClose={() => setExtendingStage(null)}
          onExtended={(text) => {
            setExtendingStage(null)
            setNotice(text)
            detail.reload()
            onUpdated()
          }}
        />
      )}

      {takingDown && data && (
        <TakeDownModal
          project={data.project}
          onClose={() => setTakingDown(false)}
          onSaved={(text) => {
            setTakingDown(false)
            setNotice(text)
            detail.reload()
            onUpdated()
          }}
        />
      )}
    </Modal>
  )
}

export default function ProjectsPage() {
  const [filters, setFilters] = useState({
    page: 1,
    keyword: '',
    advisor_id: '',
    period_id: '',
    status: '',
  })
  const result = useApiResource(`/admin/groups?${queryString(filters)}`)
  const lookup = useApiResource('/admin/lookups')
  const periods = useApiResource('/public/periods')
  const [activeProjectId, setActiveProjectId] = useState(null)
  const [editor, setEditor] = useState(null)
  const [history, setHistory] = useState(null)
  const [message, setMessage] = useState('')

  return (
    <section aria-labelledby="admin-projects-title">
      <div className="admin-section-heading">
        <div>
          <h2 id="admin-projects-title">Grup &amp; Proyek Capstone</h2>
          <p>
            Kelola kelompok, dosen pembimbing, status publikasi, progres 5 form,
            penalti keterlambatan, dan perpanjangan deadline.
          </p>
        </div>
      </div>

      <form
        className="admin-filters"
        onSubmit={(event) => {
          event.preventDefault()
          setFilters({
            page: 1,
            ...Object.fromEntries(new FormData(event.currentTarget)),
          })
        }}
      >
        <div className="admin-search">
          <label htmlFor="projects-keyword">Judul atau tim</label>
          <input
            id="projects-keyword"
            type="search"
            name="keyword"
            placeholder="Cari grup atau proyek"
          />
        </div>
        <div>
          <label htmlFor="projects-advisor">Pembimbing</label>
          <select id="projects-advisor" name="advisor_id">
            <option value="">Semua pembimbing</option>
            {(lookup.payload?.data.staff || []).map((person) => (
              <option key={person.id} value={person.id}>
                {person.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="projects-period">Tahun ajaran</label>
          <select id="projects-period" name="period_id">
            <option value="">Semua tahun ajaran</option>
            {(periods.payload?.data || []).map((period) => (
              <option key={period.id} value={period.id}>
                {period.academic_year}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="projects-status">Status</label>
          <select id="projects-status" name="status">
            <option value="">Semua status</option>
            {Object.entries(statusNames).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </div>
        <button type="submit">Cari</button>
      </form>

      <Notice message={message} />
      <ResourceState resource={result} />
      <Notice error={lookup.error} retry={lookup.reload} />

      {result.payload && (
        <>
          <div
            className="admin-table-wrap"
            tabIndex={0}
            role="region"
            aria-label="Tabel grup dan proyek capstone"
          >
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Grup &amp; Proyek</th>
                  <th>Pembimbing</th>
                  <th>Status</th>
                  <th>Form &amp; Penalti</th>
                  <th>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {!result.payload.data.length && <EmptyRow columns={5} />}
                {result.payload.data.map((group) => (
                  <tr key={group.id}>
                    <td>
                      <strong>{group.title}</strong>
                      <span className="admin-cell-secondary">
                        {group.team_name || 'Tanpa nama tim'} • Tahun ajaran{' '}
                        {group.period.academic_year}
                      </span>
                      {group.members?.length > 0 && (
                        <span className="admin-cell-secondary">
                          Anggota:{' '}
                          {group.members.map((m) => m.name).join(', ')}
                        </span>
                      )}
                    </td>
                    <td>
                      {group.advisor?.name || 'Belum ditentukan'}
                      {group.advisor && !group.advisor.is_active && (
                        <span className="admin-cell-secondary admin-danger">
                          Akun nonaktif
                        </span>
                      )}
                    </td>
                    <td>
                      <span
                        className={`admin-status-label ${group.is_published || group.status === 'published' || group.status === 'approved' ? 'is-success' : ''} ${group.status === 'revision_needed' ? 'is-danger' : ''}`}
                      >
                        {statusNames[group.status] || group.status}
                      </span>
                      <span className="admin-cell-secondary">
                        {group.is_published
                          ? 'Tampil di katalog'
                          : 'Belum dipublikasikan'}
                      </span>
                    </td>
                    <td>
                      <div className="admin-stage-chips">
                        {group.stages.map((stage) => (
                          <span
                            key={stage.stage_no}
                            className={`admin-status-label ${stage.status === 'approved' ? 'is-success' : ''} ${stage.status === 'revision_needed' ? 'is-danger' : ''} ${stage.penalty.applied || stage.overdue ? 'is-late' : ''}`}
                            title={`Form ${stage.stage_no}: ${STAGE_STATUS_LABELS[stage.status] || stage.status}`}
                          >
                            F{stage.stage_no}:{' '}
                            {STAGE_STATUS_LABELS[stage.status] || stage.status}
                            {stage.penalty.applied
                              ? ` (-${stage.penalty.percent}%)`
                              : stage.overdue
                                ? ' (Terlambat)'
                                : ''}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td>
                      <div className="admin-row-actions">
                        <button
                          type="button"
                          className="admin-primary"
                          onClick={() => {
                            setMessage('')
                            setActiveProjectId(group.id)
                          }}
                        >
                          Detail &amp; Form
                        </button>
                        <button
                          type="button"
                          disabled={!lookup.payload}
                          onClick={() => {
                            setMessage('')
                            setEditor({ project: group, mode: 'advisor' })
                          }}
                          aria-label={`Ganti pembimbing ${group.title}`}
                        >
                          Pembimbing
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setMessage('')
                            setEditor({ project: group, mode: 'status' })
                          }}
                          aria-label={`Ubah status ${group.title}`}
                        >
                          Status
                        </button>
                        <button
                          type="button"
                          onClick={() => setHistory(group)}
                          aria-label={`Riwayat ${group.title}`}
                        >
                          Riwayat
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination
            pagination={result.payload.pagination}
            onPage={(page) => setFilters((previous) => ({ ...previous, page }))}
          />
        </>
      )}

      {activeProjectId && (
        <GroupProjectDetailModal
          projectId={activeProjectId}
          onClose={() => setActiveProjectId(null)}
          onUpdated={result.reload}
        />
      )}

      {editor && (
        <ProjectEditor
          {...editor}
          staff={lookup.payload?.data.staff || []}
          onClose={() => setEditor(null)}
          onSaved={(text) => {
            setEditor(null)
            setMessage(text)
            result.reload()
          }}
        />
      )}

      {history && (
        <ProjectHistory project={history} onClose={() => setHistory(null)} />
      )}
    </section>
  )
}
