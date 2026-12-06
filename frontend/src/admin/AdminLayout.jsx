import { NavLink, Outlet } from 'react-router-dom'
import useApiResource from '../useApiResource.js'
import { AccessDenied, ResourceState } from './components.jsx'
import './admin.css'

const sections = [
  ['users', 'Users'],
  ['projects', 'Groups & Projects'],
  ['categories', 'Categories'],
  ['study-programs', 'Study Programs'],
  ['periods', 'Academic Periods'],
  ['settings', 'File Limits'],
  ['peer-reviews', 'Peer Review'],
  ['comments', 'Comments'],
  ['audit-logs', 'Audit Logs'],
]

export default function AdminLayout() {
  const session = useApiResource('/admin/session')
  if (session.error?.status === 403) return <AccessDenied />
  if (!session.payload) return <ResourceState resource={session} />
  return (
    <div className="admin-page">
      <title>Super Admin | President University</title>
      <header className="admin-heading">
        <h1>Super Admin</h1>
        <p>Capstone administration</p>
      </header>
      <nav className="admin-navigation" aria-label="Super Admin menu">
        {sections.map(([path, label]) => (
          <NavLink key={path} to={`/admin/${path}`}>
            {label}
          </NavLink>
        ))}
      </nav>
      <Outlet context={session.payload.data} />
    </div>
  )
}
