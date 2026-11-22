import { useState } from 'react'
import { adminRequest, formatDate, queryString, statusNames } from './api.js'
import useApiResource from '../useApiResource.js'
import {
  EmptyRow,
  FormActions,
  Modal,
  Notice,
  Pagination,
  ResourceState,
} from './components.jsx'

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
          ? { reason: form.get('reason').trim() }
          : { status, reason: form.get('reason').trim() }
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
                  <option value="unpublish">Batalkan publikasi</option>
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

export default function ProjectsPage() {
  const [filters, setFilters] = useState({ page: 1, keyword: '', status: '' })
  const result = useApiResource(`/admin/projects?${queryString(filters)}`)
  const lookup = useApiResource('/admin/lookups')
  const [editor, setEditor] = useState(null)
  const [history, setHistory] = useState(null)
  const [message, setMessage] = useState('')
  return (
    <section aria-labelledby="admin-projects-title">
      <div className="admin-section-heading">
        <div>
          <h2 id="admin-projects-title">Proyek</h2>
          <p>Ganti pembimbing dan tangani perubahan status khusus.</p>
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
            placeholder="Cari proyek"
          />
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
            aria-label="Tabel proyek"
          >
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Proyek</th>
                  <th>Pembimbing</th>
                  <th>Status</th>
                  <th>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {!result.payload.data.length && <EmptyRow columns={4} />}
                {result.payload.data.map((project) => (
                  <tr key={project.id}>
                    <td>
                      <strong>{project.title}</strong>
                      <span className="admin-cell-secondary">
                        {project.team_name} — {project.period.academic_year}
                      </span>
                    </td>
                    <td>
                      {project.advisor?.name || 'Belum ditentukan'}
                      {project.advisor && !project.advisor.is_active && (
                        <span className="admin-cell-secondary admin-danger">
                          Akun nonaktif
                        </span>
                      )}
                    </td>
                    <td>
                      {statusNames[project.status] || project.status}
                      <span className="admin-cell-secondary">
                        {project.is_published
                          ? 'Tampil di katalog'
                          : 'Belum dipublikasikan'}
                      </span>
                    </td>
                    <td>
                      <div className="admin-row-actions">
                        <button
                          type="button"
                          disabled={!lookup.payload}
                          onClick={() => {
                            setMessage('')
                            setEditor({ project, mode: 'advisor' })
                          }}
                          aria-label={`Ganti pembimbing ${project.title}`}
                        >
                          Pembimbing
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setMessage('')
                            setEditor({ project, mode: 'status' })
                          }}
                          aria-label={`Ubah status ${project.title}`}
                        >
                          Status
                        </button>
                        <button
                          type="button"
                          onClick={() => setHistory(project)}
                          aria-label={`Riwayat ${project.title}`}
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
