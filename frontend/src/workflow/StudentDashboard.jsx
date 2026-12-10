import { Link, useOutletContext } from 'react-router-dom'
import { Deadline, ProjectTeam, Status } from './components.jsx'
import { lockedMessage, stageDescriptions, stageTitles } from './labels.js'
import StudentChanges from './StudentChanges.jsx'
import StudentReshuffle from './StudentReshuffle.jsx'

export default function StudentDashboard() {
  const { project, workflow, reload } = useOutletContext()
  const approved = workflow.stages.filter(
    (stage) => stage.status === 'approved',
  ).length
  return (
    <>
      <title>Student Dashboard | President University</title>
      <header className="wf-heading">
        <p className="wf-eyebrow">Capstone submission · Student</p>
        <h1>{project.title}</h1>
        <p>
          {project.my_membership.is_leader
            ? 'Group leader'
            : 'Group member'}{' '}
          · {project.team_name || 'Capstone team'}
        </p>
      </header>
      <div className="wf-progress">
        <div>
          <strong>
            {approved} of {workflow.stages.length} forms approved
          </strong>
          <span>
            The next form opens after Advisor approval and completed team peer
            review.
          </span>
        </div>
        <progress
          value={approved}
          max={workflow.stages.length || 5}
          aria-label="Approved forms"
        />
      </div>
      <div className="wf-dashboard-grid">
        <section className="wf-stage-list" aria-label="Capstone forms">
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
                  {(stage.description ?? stageDescriptions[stage.stage_no]) && (
                    <p>
                      {stage.description ?? stageDescriptions[stage.stage_no]}
                    </p>
                  )}
                  <Deadline stage={stage} />
                  <div className="wf-stage-bottom">
                    <span>
                      {stage.checklist.completed_count}/
                      {stage.checklist.required_count} required documents complete
                    </span>
                    <Link
                      className="wf-button"
                      to={`/student/forms/${stage.stage_no}`}
                    >
                      {stage.locked
                        ? 'View requirements'
                        : stage.status === 'approved'
                          ? 'View form'
                          : 'Open form'}
                    </Link>
                  </div>
                  {stage.locked && (
                    <p className="wf-lock">{lockedMessage(stage)}</p>
                  )}
                </div>
              </article>
              {stage.has_submitted && (
                !stage.peer_review_after?.required ? (
                  <section
                    className="wf-peer-review-step"
                    aria-label={`Peer review after Form ${stage.stage_no}`}
                  >
                    <p className="wf-peer-review-progress">
                      Peer review is not required for this team.
                    </p>
                  </section>
                ) : stage.peer_review_after.complete ? (
                  <details
                    className="wf-peer-review-step wf-peer-review-collapsed"
                  >
                    <summary>
                      <strong>
                        Peer review after Form {stage.stage_no} is completed
                      </strong>
                      <span>
                        {stage.peer_review_after.completed_reviewers}/
                        {stage.peer_review_after.total_reviewers} members
                      </span>
                    </summary>
                    <p>All team members completed this peer review.</p>
                  </details>
                ) : (
                  <section
                    className="wf-peer-review-step"
                    aria-label={`Peer review after Form ${stage.stage_no}`}
                  >
                    <div className="wf-peer-review-step-heading">
                      <span className="wf-step-label">
                        Peer review · next step
                      </span>
                      <h3>Peer review after Form {stage.stage_no}</h3>
                    </div>
                    <p>
                      {stage.stage_no < workflow.stages.length
                        ? 'Each member rates the other team members before the next form can open.'
                        : 'Each member can complete the final peer review for the other team members.'}
                    </p>
                    <p className="wf-peer-review-progress">
                      {stage.peer_review_after.completed_reviewers}/
                      {stage.peer_review_after.total_reviewers} members have
                      completed peer review
                    </p>
                    <div className="wf-stage-bottom">
                      <span>Form submitted; peer review is available.</span>
                      <Link
                        className="wf-button wf-peer-review-button"
                        to={`/student/peer-review/${stage.stage_no}`}
                      >
                        Complete peer review
                      </Link>
                    </div>
                  </section>
                )
              )}
            </div>
          ))}
        </section>
        <aside>
          <ProjectTeam project={project} />
          <section className="wf-panel" aria-labelledby="statement-card-heading">
            <div className="wf-title-row">
              <h2 id="statement-card-heading">Statement letter</h2>
              {workflow.statement_letter && (
                <Status value={workflow.statement_letter.status} />
              )}
            </div>
            <p>
              Separate submission from the main forms. Generate the draft PDF,
              collect signatures, and upload the signed PDF for advisor review.
            </p>
            <Link className="wf-button" to="/student/statement-letter">
              Open statement letter
            </Link>
          </section>
          <StudentReshuffle
            project={project}
            reshuffle={workflow.leader_reshuffle}
            onDone={reload}
          />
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
