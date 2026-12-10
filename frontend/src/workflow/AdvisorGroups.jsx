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
      <title>Capstone Groups | President University</title>
      <header className="wf-heading">
        <p className="wf-eyebrow">Capstone review · Advisor</p>
        <h1>Capstone Groups</h1>
        <p>Track submissions and reviews for each group's forms.</p>
      </header>
      <div className="wf-navigation" role="group" aria-label="Group scope">
        <button
          type="button"
          aria-pressed={filters.scope === 'mine'}
          onClick={() =>
            setFilters((previous) => ({ ...previous, scope: 'mine', page: 1 }))
          }
        >
          My advisees
        </button>
        <button
          type="button"
          aria-pressed={filters.scope === 'all'}
          onClick={() =>
            setFilters((previous) => ({ ...previous, scope: 'all', page: 1 }))
          }
        >
          All groups
        </button>
      </div>
      <form className="wf-filters wf-form" onSubmit={search}>
        <label>
          Search groups or projects
          <input
            name="keyword"
            type="search"
            placeholder="Project title or team name"
            defaultValue={filters.keyword}
            maxLength={255}
          />
        </label>
        <label>
          Status
          <select name="status" defaultValue="">
            <option value="">All statuses</option>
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
          Apply
        </button>
      </form>
      {groups.loading ? (
        <p role="status">Loading groups…</p>
      ) : groups.error ? (
        <Feedback error={groups.error} retry={groups.reload} />
      ) : (
        <>
          <p className="wf-result-count">
            {groups.payload.pagination.total} groups
            {filters.scope === 'mine' ? ' assigned to you' : ''}
          </p>
          {!groups.payload.data.length ? (
            <section className="wf-panel">
              <h2>No matching groups</h2>
              <p>Try another search term or view all groups.</p>
            </section>
          ) : (
            <div className="wf-group-list">
              {groups.payload.data.map((group) => (
                <article className="wf-group-card" key={group.id}>
                  <div className="wf-group-card-main">
                    <header className="wf-group-card-header">
                    <p className="wf-eyebrow">
                      {group.team_name || 'Capstone team'} ·{' '}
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
                        <dt>Students</dt>
                        <dd className="wf-group-students">
                          {group.members.map((member) => (
                            <span key={member.id}>{member.name}</span>
                          ))}
                        </dd>
                      </div>
                      <div>
                        <dt>Advisor</dt>
                        <dd>{group.advisor?.name || 'Not assigned'}</dd>
                        {!group.is_assigned_advisor && (
                          <span className="wf-group-access">Read-only access</span>
                        )}
                      </div>
                    </dl>
                  </div>
                  <div className="wf-group-summary">
                    <Status value={advisorGroupStatus(group)} />
                    <ol
                      className="wf-mini-stages"
                      aria-label="Form statuses"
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
                        ? 'Open review'
                        : 'View project'}
                    </Link>
                  </div>
                </article>
              ))}
            </div>
          )}
          {groups.payload.pagination.pages > 1 && (
            <nav className="wf-pagination" aria-label="Group pagination">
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
                Previous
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
                Next
              </button>
            </nav>
          )}
        </>
      )}
    </div>
  )
}
