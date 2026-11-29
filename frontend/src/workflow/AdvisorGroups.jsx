import { useState } from 'react'
import { Link } from 'react-router-dom'
import useApiResource from '../useApiResource.js'
import { queryString } from '../admin/api.js'
import { Feedback, Status } from './components.jsx'
import { advisorGroupStatus, statusLabels } from './labels.js'
import './workflow.css'

export default function AdvisorGroups() {
  const [filters, setFilters] = useState({
    scope: 'mine',
    keyword: '',
    status: '',
    page: 1,
    limit: 10,
  })
  const groups = useApiResource(`/advisor/groups?${queryString(filters)}`)
  function search(event) {
    event.preventDefault()
    const values = new FormData(event.currentTarget)
    setFilters((previous) => ({
      ...previous,
      keyword: values.get('keyword').trim(),
      status: values.get('status'),
      page: 1,
    }))
  }
  return (
    <div className="wf-page">
      <title>Kelompok Capstone | President University</title>
      <header className="wf-heading">
        <p className="wf-eyebrow">Capstone review · Advisor</p>
        <h1>Kelompok capstone</h1>
        <p>Pantau pengumpulan dan review lima form setiap kelompok.</p>
      </header>
      <div className="wf-navigation" role="group" aria-label="Lingkup kelompok">
        <button
          type="button"
          aria-pressed={filters.scope === 'mine'}
          onClick={() =>
            setFilters((previous) => ({ ...previous, scope: 'mine', page: 1 }))
          }
        >
          Bimbingan saya
        </button>
        <button
          type="button"
          aria-pressed={filters.scope === 'all'}
          onClick={() =>
            setFilters((previous) => ({ ...previous, scope: 'all', page: 1 }))
          }
        >
          Semua kelompok
        </button>
      </div>
      <form className="wf-filters wf-form" onSubmit={search}>
        <label>
          Cari kelompok atau proyek
          <input
            name="keyword"
            type="search"
            placeholder="Judul proyek atau nama tim"
            defaultValue={filters.keyword}
            maxLength={255}
          />
        </label>
        <label>
          Status
          <select name="status" defaultValue="">
            <option value="">Semua status</option>
            {Object.entries(statusLabels)
              .filter(([key]) => key !== 'not_started')
              .map(([value, label]) => (
                <option value={value} key={value}>
                  {label}
                </option>
              ))}
          </select>
        </label>
        <button className="wf-button wf-primary" type="submit">
          Tampilkan
        </button>
      </form>
      {groups.loading ? (
        <p role="status">Memuat kelompok…</p>
      ) : groups.error ? (
        <Feedback error={groups.error} retry={groups.reload} />
      ) : (
        <>
          <p className="wf-result-count">
            {groups.payload.pagination.total} kelompok
            {filters.scope === 'mine' ? ' dalam bimbinganmu' : ''}
          </p>
          {!groups.payload.data.length ? (
            <section className="wf-panel">
              <h2>Belum ada kelompok yang sesuai</h2>
              <p>Coba kata kunci lain atau tampilkan semua kelompok.</p>
            </section>
          ) : (
            <div className="wf-group-list">
              {groups.payload.data.map((group) => (
                <article className="wf-group-card" key={group.id}>
                  <div className="wf-group-card-main">
                    <header className="wf-group-card-header">
                    <p className="wf-eyebrow">
                      {group.team_name || 'Tim capstone'} ·{' '}
                      {group.period.academic_year}
                    </p>
                    <h2>
                      <Link to={`/advisor/groups/${group.id}`}>
                        {group.title}
                      </Link>
                    </h2>
                    </header>
                    <dl className="wf-group-people">
                      <div>
                        <dt>Mahasiswa</dt>
                        <dd className="wf-group-students">
                          {group.members.map((member) => (
                            <span key={member.id}>{member.name}</span>
                          ))}
                        </dd>
                      </div>
                      <div>
                        <dt>Advisor</dt>
                        <dd>{group.advisor?.name || 'Belum ditentukan'}</dd>
                        {!group.is_assigned_advisor && (
                          <span className="wf-group-access">Akses baca</span>
                        )}
                      </div>
                    </dl>
                  </div>
                  <div className="wf-group-summary">
                    <Status value={advisorGroupStatus(group)} />
                    <ol
                      className="wf-mini-stages"
                      aria-label="Status lima form"
                    >
                      {group.stages.map((stage) => (
                        <li
                          key={stage.stage_no}
                          className={`is-${stage.status}`}
                          title={`Form ${stage.stage_no}: ${statusLabels[stage.status]}`}
                        >
                          <span className="sr-only">Form </span>
                          {stage.stage_no}
                          <span className="sr-only">
                            : {statusLabels[stage.status]}
                          </span>
                        </li>
                      ))}
                    </ol>
                    <Link
                      className="wf-button"
                      to={`/advisor/groups/${group.id}`}
                    >
                      {group.is_assigned_advisor
                        ? 'Buka review'
                        : 'Lihat proyek'}
                    </Link>
                  </div>
                </article>
              ))}
            </div>
          )}
          {groups.payload.pagination.pages > 1 && (
            <nav className="wf-pagination" aria-label="Halaman kelompok">
              <button
                type="button"
                disabled={filters.page <= 1}
                onClick={() =>
                  setFilters((previous) => ({
                    ...previous,
                    page: previous.page - 1,
                  }))
                }
              >
                Sebelumnya
              </button>
              <span>
                {filters.page} / {groups.payload.pagination.pages}
              </span>
              <button
                type="button"
                disabled={filters.page >= groups.payload.pagination.pages}
                onClick={() =>
                  setFilters((previous) => ({
                    ...previous,
                    page: previous.page + 1,
                  }))
                }
              >
                Berikutnya
              </button>
            </nav>
          )}
        </>
      )}
    </div>
  )
}
