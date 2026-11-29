import { Link, NavLink, Outlet } from 'react-router-dom'
import useApiResource from '../useApiResource.js'
import { Feedback } from './components.jsx'
import './workflow.css'

export default function StudentLayout() {
  const project = useApiResource('/student/project', { keepPrevious: true })
  const workflow = useApiResource('/student/project/stages', {
    keepPrevious: true,
  })
  const reload = () => {
    project.reload()
    workflow.reload()
  }
  if (project.error?.status === 404)
    return (
      <section className="wf-page">
        <h1>Proyek belum tersedia</h1>
        <p>
          Akunmu belum terdaftar dalam kelompok capstone. Hubungi Super Admin
          untuk penempatan kelompok.
        </p>
        <Link to="/">Kembali ke katalog</Link>
      </section>
    )
  if (project.error || workflow.error)
    return <Feedback error={project.error || workflow.error} retry={reload} />
  if (!project.payload || !workflow.payload)
    return <p role="status">Memuat proyek dan lima form…</p>
  return (
    <div className="wf-page">
      <nav className="wf-navigation" aria-label="Menu Student">
        <NavLink to="/student" end>
          Dashboard
        </NavLink>
        <NavLink to="/student/statement-letter">Surat pernyataan</NavLink>
      </nav>
      <Outlet
        context={{
          project: project.payload.data,
          workflow: workflow.payload.data,
          reload,
        }}
      />
    </div>
  )
}
