import { Link, Navigate, Outlet, useLocation } from 'react-router-dom'
import { restoreSession, homeForRole } from './session.js'
import useSession from './useSession.js'

export default function RequireRole({ roles }) {
  const session = useSession()
  const location = useLocation()
  if (session.status === 'restoring')
    return <p role="status">Checking your session…</p>
  if (session.status === 'error')
    return (
      <div role="alert">
        <p>{session.error.message}</p>
        <button type="button" onClick={() => restoreSession({ force: true })}>
          Try again
        </button>
      </div>
    )
  if (!session.user)
    return (
      <Navigate
        to="/login"
        replace
        state={{ from: location.pathname + location.search }}
      />
    )
  if (!roles.includes(session.user.role))
    return (
      <section>
        <h1>Access restricted</h1>
        <p>Your account does not have permission to access this page.</p>
        <Link to={homeForRole(session.user.role)}>Back to dashboard</Link>
      </section>
    )
  return <Outlet />
}
