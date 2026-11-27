import { NavLink, Outlet } from 'react-router-dom'
import useApiResource from '../useApiResource.js'
import { AccessDenied, ResourceState } from './components.jsx'
import './admin.css'

const sections = [
  ['users', 'Pengguna'],
  ['groups', 'Grup'],
  ['projects', 'Proyek'],
  ['form-stages', 'Form Deadlines'],
  ['categories', 'Kategori'],
  ['study-programs', 'Program studi'],
  ['periods', 'Periode'],
  ['settings', 'Batas file'],
  ['peer-reviews', 'Peer Review'],
  ['comments', 'Komentar'],
  ['audit-logs', 'Audit log'],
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
        <p>Administrasi capstone</p>
      </header>
      <nav className="admin-navigation" aria-label="Menu Super Admin">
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
