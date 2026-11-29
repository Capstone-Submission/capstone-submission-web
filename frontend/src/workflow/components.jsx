import { Link } from 'react-router-dom'
import { formatWibDate } from '../admin/wib.js'
import { getStageActivity } from './activity.js'
import { statusLabels } from './labels.js'

export function Status({ value }) {
  return (
    <span className={`wf-status wf-status-${value}`}>
      {statusLabels[value] || value}
    </span>
  )
}

export function Feedback({ error, message, retry }) {
  if (!error && !message) return null
  return (
    <div
      className={`wf-feedback${error ? ' is-error' : ''}`}
      role={error ? 'alert' : 'status'}
    >
      <p>{error?.message || message}</p>
      {error?.details?.map((detail, index) => (
        <p key={index}>{detail.message}</p>
      ))}
      {retry && (
        <button type="button" onClick={retry}>
          Coba lagi
        </button>
      )}
      {error?.status === 401 && <Link to="/login">Log in kembali</Link>}
    </div>
  )
}

export function Deadline({ stage }) {
  return (
    <div
      className={`wf-deadline${stage.overdue || stage.penalty?.applied ? ' is-late' : ''}`}
    >
      <span>
        Deadline{stage.deadline_source === 'extension' ? ' (diperpanjang)' : ''}
      </span>
      <strong>{formatWibDate(stage.deadline)}</strong>
      {stage.penalty?.applied ? (
        <p>Pengumpulan terlambat · Penalti {stage.penalty.percent}%</p>
      ) : stage.penalty?.projected ? (
        <p>Lewat deadline · Penalti pengumpulan {stage.penalty.percent}%</p>
      ) : null}
    </div>
  )
}

export function ProjectTeam({ project }) {
  return (
    <section className="wf-panel" aria-labelledby="team-heading">
      <h2 id="team-heading">Tim proyek</h2>
      <p className="wf-muted">{project.team_name || 'Nama tim belum diisi'}</p>
      <ul className="wf-team">
        {project.members.map((member) => (
          <li key={member.member_id}>
            <div>
              <strong>{member.name}</strong>
              <span>
                {member.student_staff_id} ·{' '}
                {member.study_program?.name || 'Program studi belum diisi'}
              </span>
            </div>
            {member.is_leader && <span className="wf-role">Ketua</span>}
          </li>
        ))}
      </ul>
      <dl className="wf-meta">
        <div>
          <dt>Advisor</dt>
          <dd>{project.advisor?.name || 'Belum ditentukan'}</dd>
        </div>
        <div>
          <dt>Periode</dt>
          <dd>
            {project.period.academic_year} · Semester {project.period.semester}
          </dd>
        </div>
      </dl>
    </section>
  )
}

export function StageActivity({ stage }) {
  const activity = getStageActivity(stage)
  return (
    <section className="wf-panel">
      <h2>Catatan dan riwayat</h2>
      {stage.comments.length === 0 && stage.history.length === 0 ? (
        <p className="wf-muted">Belum ada aktivitas pada form ini.</p>
      ) : null}
      {activity.map(({ type, item }) => (
        <article
          className="wf-activity"
          key={`${type === 'comment' ? 'c' : 'h'}${item.id}`}
        >
          <strong>
            {type === 'comment'
              ? item.author_name
              : statusLabels[item.to_status] || item.to_status}
          </strong>
          <time>{formatWibDate(item.created_at)}</time>
          <p>
            {type === 'comment'
              ? item.body
              : `${item.changed_by_name}${item.note ? `: ${item.note}` : ''}`}
          </p>
        </article>
      ))}
    </section>
  )
}
