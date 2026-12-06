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
          ? 'Comment is visible again.'
          : 'Comment has been hidden.',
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
          <h2 id="comments-title">Comment moderation</h2>
          <p>Manage comment visibility on projects.</p>
        </div>
      </div>
      <div className="admin-filters">
        <div>
          <label htmlFor="comment-filter">Visibility</label>
          <select
            id="comment-filter"
            value={filters.is_hidden}
            onChange={(event) =>
              setFilters({ page: 1, is_hidden: event.target.value })
            }
          >
            <option value="">All comments</option>
            <option value="false">Visible</option>
            <option value="true">Hidden</option>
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
            aria-label="Comments table"
          >
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Comment</th>
                  <th>Project</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {!result.payload.data.length && (
                  <EmptyRow columns={4}>
                    No comments match this selection.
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
                      {comment.is_hidden ? 'Hidden' : 'Visible'}
                    </td>
                    <td>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => toggle(comment)}
                        aria-label={`${comment.is_hidden ? 'Show' : 'Hide'} comment ${comment.id}`}
                      >
                        {comment.is_hidden ? 'Show' : 'Hide'}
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
