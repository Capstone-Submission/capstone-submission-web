import { useState } from 'react'
import { adminRequest, formatDate } from './api.js'
import useApiResource from '../useApiResource.js'
import { FormActions, Modal, Notice, ResourceState } from './components.jsx'

function toEditorCriterion(c) {
  const type =
    c.type === 'essay' ? 'essay' : c.type === 'yes_no' ? 'yes_no' : 'rating'
  return {
    key: c.key || '',
    label: c.label || '',
    type,
    required: c.required ?? true,
    min_score: c.min_score ?? 1,
    max_score: c.max_score ?? 5,
    max_length: c.max_length ?? 1000,
    yes_label: c.yes_label || 'Yes',
    no_label: c.no_label || 'No',
  }
}

function QuestionnaireModal({ item, onClose, onSaved }) {
  const isNew = !item.id
  const [title, setTitle] = useState(item.title || '')
  const [description, setDescription] = useState(item.description || '')
  const [isActive, setIsActive] = useState(item.is_active ?? true)
  const [criteria, setCriteria] = useState(() =>
    item.criteria?.length
      ? item.criteria.map(toEditorCriterion)
      : [
          toEditorCriterion({
            key: 'communication',
            label:
              'Do all of your capstone project members communicate actively and effectively in various capstone project professional contexts?',
            type: 'yes_no',
            required: true,
            yes_label: 'Yes',
            no_label:
              'No, the following student did not communicate actively and effectively in various professional contexts.',
          }),
          toEditorCriterion({
            key: 'professional_responsibility',
            label:
              'Do all of your capstone project members fulfil their duties in realizing the capstone project professionally, and responsibly, following legal and ethical principles?',
            type: 'yes_no',
            required: true,
            yes_label: 'Yes',
            no_label:
              'No, the following student did not fulfil their duties in realizing the capstone project professionally, and responsibly, following legal and ethical principles.',
          }),
          toEditorCriterion({
            key: 'role_effectiveness',
            label:
              'Do the capstone leader and/or capstone project members conduct capstone project activities effectively and efficiently according to their role?',
            type: 'yes_no',
            required: true,
            yes_label: 'Yes',
            no_label:
              'No, the following student did not fulfil their duties in conducting capstone project activities effectively and efficiently according to their role.',
          }),
        ],
  )
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  function updateCriterion(index, field, value) {
    setCriteria((previous) =>
      previous.map((row, idx) =>
        idx === index ? { ...row, [field]: value } : row,
      ),
    )
  }

  function addCriterion(type) {
    setCriteria((previous) => [
      ...previous,
      toEditorCriterion({
        key: `${type === 'essay' ? 'essay' : type === 'yes_no' ? 'yes_no' : 'criterion'}_${previous.length + 1}`,
        label: '',
        type,
        required: type !== 'essay',
        min_score: 1,
        max_score: 5,
        max_length: 1000,
        yes_label: 'Yes',
        no_label: 'No',
      }),
    ])
  }

  function removeCriterion(index) {
    setCriteria((previous) => previous.filter((_, idx) => idx !== index))
  }

  async function submit(event) {
    event.preventDefault()
    if (!title.trim()) {
      setError(new Error('Judul kuesioner wajib diisi.'))
      return
    }
    if (!criteria.length) {
      setError(new Error('Minimal harus ada 1 pertanyaan penilaian.'))
      return
    }

    const cleanCriteria = criteria.map((row) => {
      const key = row.key.trim().toLowerCase().replace(/[^a-z0-9_]/g, '_')
      const label = row.label.trim()
      if (row.type === 'essay') {
        return {
          key,
          label,
          type: 'essay',
          required: Boolean(row.required),
          max_length: Number(row.max_length || 1000),
        }
      }
      if (row.type === 'yes_no') {
        return {
          key,
          label,
          type: 'yes_no',
          required: Boolean(row.required),
          yes_label: row.yes_label.trim(),
          no_label: row.no_label.trim(),
        }
      }
      return {
        key,
        label,
        type: 'rating',
        required: Boolean(row.required),
        min_score: Number(row.min_score),
        max_score: Number(row.max_score),
      }
    })

    for (const q of cleanCriteria) {
      if (!q.key || !q.label) {
        setError(new Error('Pastikan setiap pertanyaan memiliki kode key dan label.'))
        return
      }
      if (q.type === 'rating' && q.max_score <= q.min_score) {
        setError(new Error(`Pada "${q.label}", skor maks harus lebih besar dari skor min.`))
        return
      }
      if (q.type === 'essay' && (Number.isNaN(q.max_length) || q.max_length < 10 || q.max_length > 5000)) {
        setError(new Error(`Batas karakter "${q.label}" harus antara 10 dan 5000.`))
        return
      }
      if (q.type === 'yes_no' && (!q.yes_label || !q.no_label)) {
        setError(new Error(`Pilihan Yes/No pada "${q.label}" wajib diisi.`))
        return
      }
    }

    setBusy(true)
    setError(null)
    try {
      await adminRequest(
        isNew
          ? '/admin/peer-reviews/questionnaires'
          : `/admin/peer-reviews/questionnaires/${item.id}`,
        {
          method: isNew ? 'POST' : 'PATCH',
          body: {
            title: title.trim(),
            description: description.trim(),
            criteria: cleanCriteria,
            is_active: isActive,
          },
        },
      )
      onSaved('Kuesioner peer review berhasil disimpan.')
    } catch (failure) {
      setError(failure)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      title={isNew ? 'Buat kuesioner peer review' : 'Ubah kuesioner peer review'}
      busy={busy}
      onClose={onClose}
    >
      <form className="admin-form" onSubmit={submit}>
        <Notice error={error} />
        <div>
          <label htmlFor="pr-title">Judul kuesioner</label>
          <input
            id="pr-title"
            type="text"
            maxLength={200}
            required
            value={title}
            onChange={(event) => setTitle(event.target.value)}
          />
        </div>
        <div>
          <label htmlFor="pr-desc">Deskripsi</label>
          <textarea
            id="pr-desc"
            rows={2}
            maxLength={2000}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
          />
        </div>

        <div className="admin-criteria-list">
          <div className="admin-label-row">
            <strong>Pertanyaan kuesioner</strong>
            <div className="admin-row-actions">
              <button type="button" onClick={() => addCriterion('rating')}>
                + Pertanyaan skala
              </button>
              <button type="button" onClick={() => addCriterion('essay')}>
                + Pertanyaan essay
              </button>
              <button type="button" onClick={() => addCriterion('yes_no')}>
                + Pertanyaan Yes/No
              </button>
            </div>
          </div>

          {criteria.map((row, index) => (
            <div key={index} className="admin-criterion-card">
              <div className="admin-form-grid">
                <div>
                  <label htmlFor={`c-type-${index}`}>Tipe pertanyaan</label>
                  <select
                    id={`c-type-${index}`}
                    value={row.type}
                    onChange={(event) =>
                      updateCriterion(index, 'type', event.target.value)
                    }
                  >
                    <option value="rating">Skala penilaian (Rating)</option>
                    <option value="essay">Pertanyaan Essay (Teks)</option>
                    <option value="yes_no">Pertanyaan Yes/No</option>
                  </select>
                </div>
                <div>
                  <label htmlFor={`c-key-${index}`}>Kode key</label>
                  <input
                    id={`c-key-${index}`}
                    type="text"
                    required
                    value={row.key}
                    onChange={(event) =>
                      updateCriterion(index, 'key', event.target.value)
                    }
                  />
                </div>
              </div>

              <div>
                <label htmlFor={`c-label-${index}`}>Label pertanyaan</label>
                <input
                  id={`c-label-${index}`}
                  type="text"
                  required
                  value={row.label}
                  onChange={(event) =>
                    updateCriterion(index, 'label', event.target.value)
                  }
                />
              </div>

              {row.type === 'yes_no' ? (
                <div className="admin-form-grid">
                  <div>
                    <label htmlFor={`c-yes-${index}`}>Label Yes</label>
                    <input
                      id={`c-yes-${index}`}
                      type="text"
                      maxLength={300}
                      required
                      value={row.yes_label}
                      onChange={(event) =>
                        updateCriterion(index, 'yes_label', event.target.value)
                      }
                    />
                  </div>
                  <div>
                    <label htmlFor={`c-no-${index}`}>Label No</label>
                    <input
                      id={`c-no-${index}`}
                      type="text"
                      maxLength={500}
                      required
                      value={row.no_label}
                      onChange={(event) =>
                        updateCriterion(index, 'no_label', event.target.value)
                      }
                    />
                  </div>
                </div>
              ) : row.type === 'essay' ? (
                <div>
                  <label htmlFor={`c-maxlen-${index}`}>Maksimal karakter</label>
                  <input
                    id={`c-maxlen-${index}`}
                    type="number"
                    min={10}
                    max={5000}
                    required
                    value={row.max_length}
                    onChange={(event) =>
                      updateCriterion(index, 'max_length', event.target.value)
                    }
                  />
                </div>
              ) : (
                <div className="admin-form-grid">
                  <div>
                    <label htmlFor={`c-min-${index}`}>Skor min</label>
                    <input
                      id={`c-min-${index}`}
                      type="number"
                      min={0}
                      max={9}
                      required
                      value={row.min_score}
                      onChange={(event) =>
                        updateCriterion(index, 'min_score', event.target.value)
                      }
                    />
                  </div>
                  <div>
                    <label htmlFor={`c-max-${index}`}>Skor maks</label>
                    <input
                      id={`c-max-${index}`}
                      type="number"
                      min={1}
                      max={10}
                      required
                      value={row.max_score}
                      onChange={(event) =>
                        updateCriterion(index, 'max_score', event.target.value)
                      }
                    />
                  </div>
                </div>
              )}

              <div className="admin-label-row">
                <label className="admin-checkbox">
                  <input
                    type="checkbox"
                    checked={Boolean(row.required)}
                    onChange={(event) =>
                      updateCriterion(index, 'required', event.target.checked)
                    }
                  />
                  Wajib diisi
                </label>

                {criteria.length > 1 && (
                  <button
                    type="button"
                    className="admin-danger"
                    onClick={() => removeCriterion(index)}
                  >
                    Hapus pertanyaan
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>

        <label className="admin-checkbox">
          <input
            type="checkbox"
            checked={isActive}
            onChange={(event) => setIsActive(event.target.checked)}
          />
          Aktifkan kuesioner ini untuk pengisian mahasiswa
        </label>
        <FormActions busy={busy} onCancel={onClose} />
      </form>
    </Modal>
  )
}

export default function PeerReviewsPage() {
  const result = useApiResource('/admin/peer-reviews/questionnaires')
  const [editor, setEditor] = useState(null)
  const [message, setMessage] = useState('')

  return (
    <section aria-labelledby="peer-review-title">
      <div className="admin-section-heading">
        <div>
          <h2 id="peer-review-title">Peer Review</h2>
          <p>
            Kelola kuesioner evaluasi antar-anggota kelompok capstone (skala
            penilaian maupun pertanyaan essay).
          </p>
        </div>
        <button
          type="button"
          className="admin-primary"
          onClick={() => {
            setMessage('')
            setEditor({})
          }}
        >
          Buat kuesioner
        </button>
      </div>

      <Notice message={message} />
      <ResourceState resource={result} />

      {result.payload && (
        <div
          className="admin-table-wrap"
          tabIndex={0}
          role="region"
          aria-label="Daftar kuesioner peer review"
        >
          <table className="admin-table">
            <thead>
              <tr>
                <th>Judul kuesioner</th>
                <th>Pertanyaan</th>
                <th>Status</th>
                <th>Diperbarui</th>
                <th>Aksi</th>
              </tr>
            </thead>
            <tbody>
              {!result.payload.data.length && (
                <tr>
                  <td colSpan={5} className="admin-empty">
                    Belum ada kuesioner peer review.
                  </td>
                </tr>
              )}
              {result.payload.data.map((item) => {
                const list = item.criteria || []
                const essayCount = list.filter((c) => c.type === 'essay').length
                const yesNoCount = list.filter((c) => c.type === 'yes_no').length
                const ratingCount = list.length - essayCount - yesNoCount
                return (
                  <tr key={item.id}>
                    <td>
                      <strong>{item.title}</strong>
                      {item.description && (
                        <span className="admin-cell-secondary">
                          {item.description}
                        </span>
                      )}
                    </td>
                    <td>
                      {list.length} pertanyaan
                      <span className="admin-cell-secondary">
                        {ratingCount} skala • {yesNoCount} Yes/No • {essayCount} essay
                      </span>
                    </td>
                    <td>
                      <span
                        className={`admin-status-label ${item.is_active ? 'is-active' : ''}`}
                      >
                        {item.is_active ? 'Aktif' : 'Nonaktif'}
                      </span>
                    </td>
                    <td>{formatDate(item.updated_at)}</td>
                    <td>
                      <div className="admin-row-actions">
                        <button
                          type="button"
                          onClick={() => {
                            setMessage('')
                            setEditor(item)
                          }}
                        >
                          Ubah
                        </button>
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      {editor && (
        <QuestionnaireModal
          item={editor}
          onClose={() => setEditor(null)}
          onSaved={(text) => {
            setEditor(null)
            setMessage(text)
            result.reload()
          }}
        />
      )}
    </section>
  )
}
