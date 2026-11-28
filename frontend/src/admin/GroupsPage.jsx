import { useState } from 'react'
import { adminRequest, queryString, statusNames } from './api.js'
import { formatWibDate, isoToWibInput, wibInputToIso } from './wib.js'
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
  under_review: 'Direview',
  revision_needed: 'Perlu revisi',
  approved: 'Disetujui',
}

async function openProtectedDocument(docId) {
  const base = (import.meta.env.VITE_API_URL || 'http://localhost:4000').replace(
    /\/$/,
    '',
  )
  const token = localStorage.getItem('auth_token')
  const response = await fetch(`${base}/api/documents/${docId}/file`, {
    credentials: 'include',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  })
  if (!response.ok) {
    const payload = await response.json().catch(() => null)
    throw new Error(payload?.message || 'Gagal membuka dokumen.')
  }
  const blob = await response.blob()
  const blobUrl = URL.createObjectURL(blob)
  window.open(blobUrl, '_blank', 'noopener,noreferrer')
  setTimeout(() => URL.revokeObjectURL(blobUrl), 60000)
}

function ExtendDeadlineModal({ projectId, stage, onClose, onExtended }) {
  const [newDeadline, setNewDeadline] = useState(() =>
    isoToWibInput(stage.deadline || new Date(Date.now() + 7 * 86400000).toISOString()),
  )
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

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
    if (stage.deadline && new Date(iso) <= new Date(stage.deadline)) {
      setError(
        new Error(
          'Deadline baru harus lebih lambat dari deadline yang sedang berlaku.',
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
          body: { new_deadline: iso, reason: reason.trim() },
        },
      )
      onExtended(`Deadline Form ${stage.stage_no} berhasil diperpanjang.`)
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
        Deadline aktif saat ini: <strong>{formatWibDate(stage.deadline)}</strong>
      </p>
      <form className="admin-form" onSubmit={submit}>
        <Notice error={error} />
        <div>
          <label htmlFor="ext-deadline">Deadline baru (WIB)</label>
          <input
            id="ext-deadline"
            type="datetime-local"
            required
            value={newDeadline}
            onChange={(event) => setNewDeadline(event.target.value)}
          />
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

function GroupDetailModal({ projectId, onClose, onUpdated }) {
  const detail = useApiResource(`/admin/groups/${projectId}`)
  const [selectedStageNo, setSelectedStageNo] = useState(1)
  const [extendingStage, setExtendingStage] = useState(null)
  const [takingDown, setTakingDown] = useState(false)
  const [docError, setDocError] = useState(null)
  const [notice, setNotice] = useState('')

  const data = detail.payload?.data
  const activeStage = data?.stages?.find(
    (item) => item.stage_no === selectedStageNo,
  )

  async function handleViewDoc(docId) {
    setDocError(null)
    try {
      await openProtectedDocument(docId)
    } catch (failure) {
      setDocError(failure)
    }
  }

  return (
    <Modal title="Detail grup capstone" busy={false} onClose={onClose}>
      <ResourceState resource={detail} />
      <Notice error={docError} message={notice} />

      {data && (
        <div className="admin-group-detail">
          <div className="admin-group-header">
            <div>
              <h3>{data.project.title}</h3>
              <p className="admin-help">
                Tim: <strong>{data.project.team_name || 'Belum diisi'}</strong> •
                Pembimbing:{' '}
                <strong>{data.project.advisor?.name || 'Belum ditentukan'}</strong>{' '}
                • Periode {data.project.period.academic_year} Sem{' '}
                {data.project.period.semester}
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
                    <span className="admin-status-label is-active">
                      {STAGE_STATUS_LABELS[activeStage.status] ||
                        activeStage.status}
                    </span>{' '}
                    {activeStage.locked && '• Terkunci'}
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
                  <span className="admin-cell-secondary">Deadline berlaku</span>
                  <strong>{formatWibDate(activeStage.deadline)}</strong>
                  {activeStage.deadline_source && (
                    <span className="admin-cell-secondary">
                      Sumber:{' '}
                      {activeStage.deadline_source === 'extension'
                        ? 'Perpanjangan'
                        : 'Default'}
                    </span>
                  )}
                </div>
                <div>
                  <span className="admin-cell-secondary">Status keterlambatan</span>
                  {activeStage.penalty.applied ? (
                    <strong className="admin-danger">
                      Terlambat — Penalti {activeStage.penalty.percent}%
                    </strong>
                  ) : activeStage.overdue ? (
                    <strong className="admin-danger">
                      Melewati deadline (proyeksi penalti{' '}
                      {activeStage.penalty.percent}%)
                    </strong>
                  ) : (
                    <strong>Tepat waktu (0%)</strong>
                  )}
                </div>
              </div>

              <div className="admin-subsection">
                <strong>Dokumen ({activeStage.documents.length})</strong>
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
                        <strong>{formatWibDate(ext.new_deadline)}</strong>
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

export default function GroupsPage() {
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

  return (
    <section aria-labelledby="groups-title">
      <div className="admin-section-heading">
        <div>
          <h2 id="groups-title">Grup Capstone</h2>
          <p>
            Pantau progres 5 form, penalti keterlambatan, dan perpanjangan
            deadline tiap kelompok.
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
          <label htmlFor="groups-keyword">Judul atau tim</label>
          <input
            id="groups-keyword"
            type="search"
            name="keyword"
            placeholder="Cari grup atau proyek"
          />
        </div>
        <div>
          <label htmlFor="groups-advisor">Advisor</label>
          <select id="groups-advisor" name="advisor_id">
            <option value="">Semua advisor</option>
            {(lookup.payload?.data.staff || []).map((person) => (
              <option key={person.id} value={person.id}>
                {person.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="groups-period">Periode</label>
          <select id="groups-period" name="period_id">
            <option value="">Semua periode</option>
            {(periods.payload?.data || []).map((period) => (
              <option key={period.id} value={period.id}>
                {period.academic_year} Sem {period.semester}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="groups-status">Status proyek</label>
          <select id="groups-status" name="status">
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

      <ResourceState resource={result} />

      {result.payload && (
        <>
          <div
            className="admin-table-wrap"
            tabIndex={0}
            role="region"
            aria-label="Tabel grup capstone"
          >
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Grup &amp; Proyek</th>
                  <th>Advisor</th>
                  <th>Form &amp; Penalti</th>
                  <th>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {!result.payload.data.length && <EmptyRow columns={4} />}
                {result.payload.data.map((group) => (
                  <tr key={group.id}>
                    <td>
                      <strong>{group.title}</strong>
                      <span className="admin-cell-secondary">
                        {group.team_name || 'Tanpa nama tim'} •{' '}
                        {group.period.academic_year} Sem {group.period.semester}
                      </span>
                    </td>
                    <td>{group.advisor?.name || 'Belum ditentukan'}</td>
                    <td>
                      <div className="admin-stage-chips">
                        {group.stages.map((stage) => (
                          <span
                            key={stage.stage_no}
                            className={`admin-status-label ${stage.status === 'approved' ? 'is-active' : ''} ${stage.penalty.applied || stage.overdue ? 'is-late' : ''}`}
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
                          onClick={() => setActiveProjectId(group.id)}
                        >
                          Lihat detail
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
        <GroupDetailModal
          projectId={activeProjectId}
          onClose={() => setActiveProjectId(null)}
          onUpdated={result.reload}
        />
      )}
    </section>
  )
}
