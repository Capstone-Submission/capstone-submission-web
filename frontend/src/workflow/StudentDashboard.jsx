import { Link, useOutletContext } from 'react-router-dom'
import { Deadline, ProjectTeam, Status } from './components.jsx'
import { lockedMessage, stageDescriptions, stageTitles } from './labels.js'
import StudentChanges from './StudentChanges.jsx'

export default function StudentDashboard() {
  const { project, workflow, reload } = useOutletContext()
  const approved = workflow.stages.filter(
    (stage) => stage.status === 'approved',
  ).length
  return (
    <>
      <title>Dashboard Student | President University</title>
      <header className="wf-heading">
        <p className="wf-eyebrow">Capstone submission · Student</p>
        <h1>{project.title}</h1>
        <p>
          {project.my_membership.is_leader
            ? 'Ketua kelompok'
            : 'Anggota kelompok'}{' '}
          · {project.team_name || 'Tim capstone'}
        </p>
      </header>
      <div className="wf-progress">
        <div>
          <strong>
            {approved} dari {workflow.stages.length} form disetujui
          </strong>
          <span>Form berikutnya terbuka setelah persetujuan Advisor.</span>
        </div>
        <progress
          value={approved}
          max={workflow.stages.length || 5}
          aria-label="Form disetujui"
        />
      </div>
      <div className="wf-dashboard-grid">
        <section className="wf-stage-list" aria-label="Lima form capstone">
          {workflow.stages.map((stage) => (
            <article className="wf-stage-card" key={stage.stage_no}>
              <span className="wf-stage-number" aria-hidden="true">
                {String(stage.stage_no).padStart(2, '0')}
              </span>
              <div className="wf-stage-content">
                <div className="wf-title-row">
                  <h2>
                    Form {stage.stage_no} · {stageTitles[stage.stage_no]}
                  </h2>
                  <Status value={stage.status} />
                </div>
                <p>{stageDescriptions[stage.stage_no]}</p>
                <Deadline stage={stage} />
                <div className="wf-stage-bottom">
                  <span>
                    {stage.checklist.completed_count}/
                    {stage.checklist.required_count} dokumen wajib lengkap
                  </span>
                  <Link
                    className="wf-button"
                    to={`/student/forms/${stage.stage_no}`}
                  >
                    {stage.locked
                      ? 'Lihat persyaratan'
                      : stage.status === 'approved'
                        ? 'Lihat form'
                        : 'Buka form'}
                  </Link>
                </div>
                {stage.locked && (
                  <p className="wf-lock">{lockedMessage(stage)}</p>
                )}
              </div>
            </article>
          ))}
        </section>
        <aside>
          <ProjectTeam project={project} />
          <section className="wf-panel">
            <h2>Sebelum mengumpulkan</h2>
            <p>
              Anggota dapat menyimpan draft dan mengunggah dokumen. Hanya ketua
              kelompok yang dapat mengirim form ke Advisor.
            </p>
            <Link to="/student/statement-letter">Buat surat pernyataan</Link>
          </section>
          <StudentChanges
            project={project}
            requests={workflow.change_requests}
            onDone={reload}
          />
        </aside>
      </div>
    </>
  )
}
