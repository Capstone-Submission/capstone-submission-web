import { useEffect, useId, useRef } from 'react'
import { Link, Navigate, useLocation } from 'react-router-dom'

export function Notice({ error, message, retry }) {
  const location = useLocation()
  if (error?.status === 401)
    return <Navigate to="/login" state={{ from: location.pathname }} replace />
  if (!error && !message) return null
  return (
    <div
      className={`admin-notice ${error ? 'is-error' : ''}`}
      role={error ? 'alert' : 'status'}
    >
      <p>{error?.message || message}</p>
      {error?.details?.map((detail, index) => (
        <p key={index}>
          {detail.field} — {detail.message}
        </p>
      ))}
      {error && retry && (
        <button type="button" onClick={retry}>
          Try again
        </button>
      )}
    </div>
  )
}

export function ResourceState({ resource }) {
  if (resource.loading)
    return (
      <p className="admin-loading" role="status">
        Loading data…
      </p>
    )
  return <Notice error={resource.error} retry={resource.reload} />
}

export function Pagination({ pagination, onPage }) {
  if (!pagination || pagination.pages < 2) return null
  return (
    <nav className="admin-pagination" aria-label="Data pagination">
      <span>
        Page {pagination.page} of {pagination.pages}
      </span>
      <button
        type="button"
        disabled={pagination.page <= 1}
        onClick={() => onPage(pagination.page - 1)}
      >
        Previous
      </button>
      <button
        type="button"
        disabled={pagination.page >= pagination.pages}
        onClick={() => onPage(pagination.page + 1)}
      >
        Next
      </button>
    </nav>
  )
}

export function Modal({ title, busy, onClose, children }) {
  const dialog = useRef(null)
  const titleId = useId()
  useEffect(() => {
    const element = dialog.current
    element.showModal()
    return () => element.close()
  }, [])
  return (
    <dialog
      ref={dialog}
      className="admin-dialog"
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault()
        if (!busy) onClose()
      }}
    >
      <div className="admin-dialog-header">
        <h2 id={titleId}>{title}</h2>
        <button
          type="button"
          disabled={busy}
          onClick={onClose}
          aria-label="Close dialog"
        >
          Close
        </button>
      </div>
      {children}
    </dialog>
  )
}

export function FormActions({ busy, onCancel, label = 'Save changes' }) {
  return (
    <div className="admin-form-actions">
      {onCancel && (
        <button type="button" disabled={busy} onClick={onCancel}>
          Cancel
        </button>
      )}
      <button className="admin-primary" type="submit" disabled={busy}>
        {busy ? 'Saving…' : label}
      </button>
    </div>
  )
}

export function EmptyRow({
  columns,
  children = 'No matching records. Adjust your search or add a new record.',
}) {
  return (
    <tr>
      <td className="admin-empty" colSpan={columns}>
        {children}
      </td>
    </tr>
  )
}

export function AccessDenied() {
  return (
    <div className="admin-access">
      <h1>Access restricted</h1>
      <p>This page requires a Super Admin account.</p>
      <Link to="/">Back to catalog</Link>
    </div>
  )
}
