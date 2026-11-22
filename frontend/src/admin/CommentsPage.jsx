import { useState } from 'react'
import { adminRequest, queryString } from './api.js'
import useApiResource from '../useApiResource.js'
import { EmptyRow, Notice, Pagination, ResourceState } from './components.jsx'

export default function CommentsPage() {
  const [filters, setFilters] = useState({ page: 1, is_hidden: '' })
  const result = useApiResource(`/admin/comments?${queryString(filters)}`)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [message, setMessage] = useState('')
  async function toggle(comment) {
    setBusy(true)
    setError(null)
    setMessage('')
    try {
      await adminRequest(`/admin/comments/${comment.id}`, {
        method: 'PATCH',
        body: { is_hidden: !comment.is_hidden },
      })
      setMessage(
        comment.is_hidden
          ? 'Komentar ditampilkan kembali.'
          : 'Komentar disembunyikan.',
      )
      result.reload()
    } catch (failure) {
      setError(failure)
    } finally {
      setBusy(false)
    }
  }
  return (
    <section aria-labelledby="comments-title">
      <div className="admin-section-heading">
        <div>
          <h2 id="comments-title">Moderasi komentar</h2>
          <p>Kelola visibilitas komentar pada proyek.</p>
        </div>
      </div>
      <div className="admin-filters">
        <div>
          <label htmlFor="comment-filter">Visibilitas</label>
          <select
            id="comment-filter"
            value={filters.is_hidden}
            onChange={(event) =>
              setFilters({ page: 1, is_hidden: event.target.value })
            }
          >
            <option value="">Semua komentar</option>
            <option value="false">Ditampilkan</option>
            <option value="true">Disembunyikan</option>
          </select>
        </div>
      </div>
      <Notice error={error} message={message} />
      <ResourceState resource={result} />
      {result.payload && (
        <>
          <div
            className="admin-table-wrap"
            tabIndex={0}
            role="region"
            aria-label="Tabel komentar"
          >
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Komentar</th>
                  <th>Proyek</th>
                  <th>Status</th>
                  <th>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {!result.payload.data.length && (
                  <EmptyRow columns={4}>
                    Belum ada komentar untuk pilihan ini.
                  </EmptyRow>
                )}
                {result.payload.data.map((comment) => (
                  <tr key={comment.id}>
                    <td>
                      <strong>{comment.author_name}</strong>
                      <p className="admin-comment-body">{comment.body}</p>
                    </td>
                    <td>{comment.project_title}</td>
                    <td>
                      {comment.is_hidden ? 'Disembunyikan' : 'Ditampilkan'}
                    </td>
                    <td>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => toggle(comment)}
                        aria-label={`${comment.is_hidden ? 'Tampilkan' : 'Sembunyikan'} komentar ${comment.id}`}
                      >
                        {comment.is_hidden ? 'Tampilkan' : 'Sembunyikan'}
                      </button>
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
    </section>
  )
}
