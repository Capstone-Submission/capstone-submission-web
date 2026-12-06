import { Link } from 'react-router-dom'
import { formatWibDate } from '../admin/wib.js'
import { getStageActivity } from './activity.js'
import { statusLabels } from './labels.js'

const activityRoleLabels = {
  student: 'Mahasiswa',
  staff: 'Advisor',
  super_admin: 'Admin',
}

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
  const closedPending =
    stage.past_hard_deadline &&
    stage.status !== 'approved' &&
    stage.status !== 'submitted'
  return (
    <div
      className={`wf-deadline${closedPending || stage.overdue || stage.penalty?.applied ? ' is-late' : ''}`}
    >
      <span>
        Soft deadline
        {stage.deadline_source === 'extension' ? ' (diperpanjang)' : ''}
      </span>
      <strong>{formatWibDate(stage.deadline)}</strong>
      {stage.hard_deadline && (
        <>
          <span style={{ marginTop: '6px', display: 'block' }}>
            Hard deadline (tutup upload)
            {stage.hard_deadline_source === 'extension' ? ' (diperpanjang)' : ''}
          </span>
          <strong>{formatWibDate(stage.hard_deadline)}</strong>
        </>
      )}
      {closedPending ? (
        <p>Lewat hard deadline · Pengunggahan dan pengiriman form ditutup.</p>
      ) : stage.past_hard_deadline && stage.status === 'submitted' ? (
        <p>Form telah dikirim · Batas edit/unggah (hard deadline) telah lewat.</p>
      ) : stage.penalty?.applied ? (
        <p>Pengumpulan terlambat · Penalti {stage.penalty.percent}%</p>
      ) : stage.penalty?.projected ? (
        <p>
          Lewat soft deadline · Penalti pengumpulan {stage.penalty.percent}%
        </p>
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
          <dt>Tahun ajaran</dt>
          <dd>{project.period.academic_year}</dd>
        </div>
      </dl>
    </section>
  )
}

function ActivityCard({ type, item }) {
  const isComment = type === 'comment'
  const authorName = isComment ? item.author_name : item.changed_by_name
  const authorRole =
    activityRoleLabels[isComment ? item.author_role : item.changed_by_role]
  const statusLabel = statusLabels[item.to_status] || item.to_status

  return (
    <article
      className="wf-activity"
      key={`${isComment ? 'c' : 'h'}${item.id}`}
    >
      <header className="wf-activity-header">
        <div>
          <strong>{authorName}</strong>
          <span
            className={`wf-activity-byline${!isComment && item.to_status === 'revision_needed' ? ' is-revision' : ''}`}
          >
            {isComment
              ? (authorRole || 'Pengguna')
              : `${authorRole ? `${authorRole} · ` : ''}${statusLabel}`}
          </span>
        </div>
        <time>{formatWibDate(item.created_at)}</time>
      </header>
      {(isComment || item.note) && (
        <p>{isComment ? item.body : item.note}</p>
      )}
    </article>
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
        <ActivityCard
          key={`${type === 'comment' ? 'c' : 'h'}${item.id}`}
          type={type}
          item={item}
        />
      ))}
    </section>
  )
}
