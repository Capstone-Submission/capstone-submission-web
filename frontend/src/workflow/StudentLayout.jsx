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
        <h1>No project assigned</h1>
        <p>
          Your account is not assigned to a capstone team. Contact the Super
          Admin to be added to a team.
        </p>
        <Link to="/">Back to catalog</Link>
      </section>
    )
  if (project.error || workflow.error)
    return <Feedback error={project.error || workflow.error} retry={reload} />
  if (!project.payload || !workflow.payload)
    return <p role="status">Loading your project and forms…</p>
  return (
    <div className="wf-page">
      <nav className="wf-navigation" aria-label="Student menu">
        <NavLink to="/student" end>
          Dashboard
        </NavLink>
        <NavLink to="/student/statement-letter">Statement letter</NavLink>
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
