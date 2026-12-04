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
          <span>
            Form berikutnya terbuka setelah persetujuan Advisor dan peer review
            kelompok selesai.
          </span>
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
            <div className="wf-stage-sequence" key={stage.stage_no}>
              <article className="wf-stage-card">
                <div className="wf-stage-content">
                  <div className="wf-title-row">
                    <h2>
                      Form {stage.stage_no} ·{' '}
                      {stage.name ||
                        stageTitles[stage.stage_no] ||
                        `Form ${stage.stage_no}`}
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
              {stage.has_submitted && (
                <section
                  className="wf-peer-review-step"
                  aria-label={`Peer review setelah Form ${stage.stage_no}`}
                >
                  <div className="wf-peer-review-step-heading">
                    <span className="wf-step-label">
                      Peer review · langkah berikutnya
                    </span>
                    <h3>Peer review setelah Form {stage.stage_no}</h3>
                  </div>
                  <p>
                    {stage.stage_no < workflow.stages.length
                      ? 'Setiap anggota menilai anggota kelompok lainnya sebelum form berikutnya dapat dibuka.'
                      : 'Setiap anggota dapat menyelesaikan penilaian akhir untuk anggota kelompok lainnya.'}
                  </p>
                  {!stage.peer_review_after?.required ? (
                    <p className="wf-peer-review-progress">
                      Peer review tidak diperlukan untuk kelompok ini.
                    </p>
                  ) : (
                    <>
                      <p className="wf-peer-review-progress">
                        {stage.peer_review_after.completed_reviewers}/
                        {stage.peer_review_after.total_reviewers} anggota telah
                        menyelesaikan peer review
                        {stage.peer_review_after.complete ? ' · Selesai' : ''}
                      </p>
                      <div className="wf-stage-bottom">
                        <span>
                          Form telah dikirim; peer review dapat diisi.
                        </span>
                        <Link
                          className="wf-button wf-peer-review-button"
                          to={`/student/peer-review/${stage.stage_no}`}
                        >
                          {stage.peer_review_after.complete
                            ? 'Lihat peer review'
                            : 'Isi peer review'}
                        </Link>
                      </div>
                    </>
                  )}
                </section>
              )}
            </div>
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
