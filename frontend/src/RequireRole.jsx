import { Link, Navigate, Outlet, useLocation } from 'react-router-dom'
import { restoreSession, homeForRole } from './session.js'
import useSession from './useSession.js'

export default function RequireRole({ roles }) {
  const session = useSession()
  const location = useLocation()
  if (session.status === 'restoring')
    return <p role="status">Memeriksa sesi…</p>
  if (session.status === 'error')
    return (
      <div role="alert">
        <p>{session.error.message}</p>
        <button type="button" onClick={() => restoreSession({ force: true })}>
          Coba lagi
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
        <h1>Akses terbatas</h1>
        <p>Akun ini tidak memiliki akses ke halaman tersebut.</p>
        <Link to={homeForRole(session.user.role)}>Kembali ke dashboard</Link>
      </section>
    )
  return <Outlet />
}
