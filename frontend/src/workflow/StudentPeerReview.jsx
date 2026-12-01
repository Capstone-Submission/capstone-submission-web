import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { apiRequest } from '../api.js'
import useApiResource from '../useApiResource.js'
import { Feedback } from './components.jsx'

function PeerReviewForm({ questionnaire, stageNo, teammate, response, onSaved }) {
  const [scores, setScores] = useState(response?.scores || {})
  const [answers, setAnswers] = useState(response?.answers || {})
  const [comments, setComments] = useState(response?.comments || '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [message, setMessage] = useState('')

  async function submit(event) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    setMessage('')
    try {
      await apiRequest('/student/peer-review', {
        method: 'POST',
        body: {
          questionnaire_id: questionnaire.id,
          stage_no: stageNo,
          reviewed_user_id: teammate.id,
          scores,
          answers,
          comments,
        },
      })
      setMessage('Peer review tersimpan.')
      onSaved()
    } catch (failure) {
      setError(failure)
    } finally {
      setBusy(false)
    }
  }

  return (
    <article className="wf-panel wf-peer-review-card">
      <header className="wf-peer-review-heading">
        <div>
          <h2>{teammate.name}</h2>
          <p className="wf-muted">
            {teammate.student_staff_id}
            {teammate.is_leader ? ' · Ketua kelompok' : ''}
          </p>
        </div>
        <span className="wf-role">Anggota yang dinilai</span>
      </header>
      <Feedback error={error} message={message} />
      <form className="wf-form" onSubmit={submit}>
        {questionnaire.criteria.map((criterion) => (
          <fieldset
            className="wf-peer-review-question"
            key={criterion.key}
            disabled={busy}
          >
            <legend>{criterion.label}</legend>
            {criterion.type === 'yes_no' ? (
              <>
                <div className="wf-peer-review-options">
                  {[
                    ['yes', criterion.yes_label || 'Yes'],
                    ['no', criterion.no_label || 'No'],
                  ].map(([value, label]) => (
                    <label key={value}>
                      <input
                        type="radio"
                        name={`${teammate.id}-${criterion.key}`}
                        value={value}
                        required={criterion.required !== false}
                        checked={answers[criterion.key] === value}
                        onChange={() =>
                          setAnswers((previous) => {
                            const next = {
                              ...previous,
                              [criterion.key]: value,
                            }
                            if (value === 'yes') {
                              delete next[`${criterion.key}_reason`]
                            }
                            return next
                          })
                        }
                      />
                      <span>{label}</span>
                    </label>
                  ))}
                </div>
                {answers[criterion.key] === 'no' && (
                  <label>
                    Alasan (wajib, minimal 100 karakter)
                    <textarea
                      required
                      minLength={100}
                      maxLength={2000}
                      rows={4}
                      value={answers[`${criterion.key}_reason`] || ''}
                      onChange={(event) =>
                        setAnswers((previous) => ({
                          ...previous,
                          [`${criterion.key}_reason`]: event.target.value,
                        }))
                      }
                    />
                    <span className="wf-muted">
                      {(answers[`${criterion.key}_reason`] || '').trim().length}
                      /100 karakter minimum
                    </span>
                  </label>
                )}
              </>
            ) : criterion.type === 'essay' ? (
              <label>
                Jawaban
                <textarea
                  required={criterion.required !== false}
                  maxLength={criterion.max_length || 2000}
                  rows={3}
                  value={answers[criterion.key] || ''}
                  onChange={(event) =>
                    setAnswers((previous) => ({
                      ...previous,
                      [criterion.key]: event.target.value,
                    }))
                  }
                />
              </label>
            ) : (
              <label>
                Skor
                <select
                  required={criterion.required !== false}
                  value={scores[criterion.key] ?? ''}
                  onChange={(event) =>
                    setScores((previous) => ({
                      ...previous,
                      [criterion.key]: Number(event.target.value),
                    }))
                  }
                >
                  <option value="">Pilih skor</option>
                  {Array.from(
                    {
                      length:
                        Number(criterion.max_score || 5) -
                        Number(criterion.min_score || 1) +
                        1,
                    },
                    (_, index) =>
                      Number(criterion.min_score || 1) + index,
                  ).map((score) => (
                    <option key={score} value={score}>
                      {score}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {criterion.description && (
              <p className="wf-muted">{criterion.description}</p>
            )}
          </fieldset>
        ))}
        <label>
          Catatan tambahan (opsional)
          <textarea
            rows={2}
            maxLength={2000}
            value={comments}
            onChange={(event) => setComments(event.target.value)}
          />
        </label>
        <div className="wf-actions">
          <button className="wf-button wf-primary" disabled={busy}>
            {busy ? 'Menyimpan…' : response ? 'Perbarui peer review' : 'Simpan peer review'}
          </button>
        </div>
      </form>
    </article>
  )
}

export default function StudentPeerReview() {
  const { stageNo } = useParams()
  const stageNumber = Number(stageNo)
  const resource = useApiResource(
    `/student/peer-review?stage_no=${stageNumber}`,
  )
  const state = resource.payload?.data
  const members = state?.teammates || []
  const responses = state?.my_responses || []
  const completion = state?.completion

  return (
    <>
      <title>Peer Review | President University</title>
      <Link className="wf-back" to="/student">
        Kembali ke dashboard
      </Link>
      <header className="wf-heading">
        <p className="wf-eyebrow">Capstone submission · Peer review</p>
        <h1>Peer review setelah Form {stageNumber}</h1>
        <p>
          {stageNumber < 5
            ? 'Nilai setiap anggota lain secara terpisah. Semua anggota kelompok harus menyelesaikan peer review sebelum form berikutnya terbuka.'
            : 'Nilai setiap anggota lain secara terpisah untuk melengkapi penilaian akhir kelompok.'}
        </p>
      </header>
      <Feedback
        error={resource.error}
        message={resource.loading ? 'Memuat peer review…' : ''}
        retry={resource.reload}
      />
      {state && !state.stage.available && (
        <div className="wf-feedback">
          <p>
            Kirim Form {stageNumber} terlebih dahulu. Peer review baru tersedia
            setelah form dikirim.
          </p>
        </div>
      )}
      {state?.stage.available && !state.questionnaire && (
        <div className="wf-feedback is-error">
          <p>Belum ada kuesioner peer review aktif. Hubungi Admin.</p>
        </div>
      )}
      {state?.stage.available && state.questionnaire && (
        <>
          <section className="wf-panel" aria-live="polite">
            <h2>{state.questionnaire.title}</h2>
            {state.questionnaire.description && (
              <p>{state.questionnaire.description}</p>
            )}
            <p className="wf-muted">
              Peer review Anda: {completion.completed_reviews}/
              {completion.required_reviews} anggota lain selesai. Progres
              kelompok: {completion.completed_reviewers}/
              {completion.total_reviewers} anggota selesai.
            </p>
          </section>
          {members.length ? (
            members.map((teammate) => (
              <PeerReviewForm
                key={teammate.id}
                questionnaire={state.questionnaire}
                stageNo={stageNumber}
                teammate={teammate}
                response={responses.find(
                  (item) =>
                    String(item.reviewed_user_id) === String(teammate.id),
                )}
                onSaved={resource.reload}
              />
            ))
          ) : (
            <section className="wf-panel">
              <h2>Tidak ada anggota lain untuk dinilai</h2>
              <p className="wf-muted">
                Kelompok satu orang tidak memerlukan peer review.
              </p>
            </section>
          )}
        </>
      )}
    </>
  )
}
