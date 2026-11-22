import { useState } from 'react'
import { formatDate, queryString } from './api.js'
import useApiResource from '../useApiResource.js'
import { EmptyRow, Pagination, ResourceState } from './components.jsx'

export default function AuditPage() {
  const [filters, setFilters] = useState({ page: 1, action: '', user_id: '' })
  const result = useApiResource(`/admin/audit-logs?${queryString(filters)}`)
  return (
    <section aria-labelledby="audit-title">
      <div className="admin-section-heading">
        <div>
          <h2 id="audit-title">Audit log</h2>
          <p>Telusuri perubahan data dan akun beserta pelakunya.</p>
        </div>
        <button type="button" onClick={result.reload}>
          Muat ulang
        </button>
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
          <label htmlFor="audit-action">Aksi</label>
          <input
            id="audit-action"
            name="action"
            placeholder="Contoh users.updated"
          />
        </div>
        <div>
          <label htmlFor="audit-user">ID pengguna (opsional)</label>
          <input
            id="audit-user"
            name="user_id"
            inputMode="numeric"
            pattern="[1-9][0-9]*"
          />
        </div>
        <button type="submit">Terapkan filter</button>
      </form>
      <ResourceState resource={result} />
      {result.payload && (
        <>
          <div
            className="admin-table-wrap"
            tabIndex={0}
            role="region"
            aria-label="Tabel audit log"
          >
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Waktu</th>
                  <th>Pengguna</th>
                  <th>Aksi</th>
                  <th>Target</th>
                  <th>Perubahan</th>
                </tr>
              </thead>
              <tbody>
                {!result.payload.data.length && (
                  <EmptyRow columns={5}>
                    Belum ada aktivitas untuk filter ini.
                  </EmptyRow>
                )}
                {result.payload.data.map((entry) => (
                  <tr key={entry.id}>
                    <td>{formatDate(entry.created_at)}</td>
                    <td>
                      {entry.actor?.name || 'Sistem'}
                      {entry.actor && (
                        <span className="admin-cell-secondary">
                          ID {entry.actor.id}
                        </span>
                      )}
                    </td>
                    <td>{entry.action}</td>
                    <td className="admin-id">{entry.target}</td>
                    <td>
                      <details>
                        <summary>Lihat detail</summary>
                        <pre>{JSON.stringify(entry.details, null, 2)}</pre>
                      </details>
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
