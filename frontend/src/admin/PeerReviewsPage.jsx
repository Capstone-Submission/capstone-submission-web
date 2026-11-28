import { useState } from 'react'
import { adminRequest, formatDate } from './api.js'
import useApiResource from '../useApiResource.js'
import { FormActions, Modal, Notice, ResourceState } from './components.jsx'

function QuestionnaireModal({ item, onClose, onSaved }) {
  const isNew = !item.id
  const [title, setTitle] = useState(item.title || '')
  const [description, setDescription] = useState(item.description || '')
  const [isActive, setIsActive] = useState(item.is_active ?? true)
  const [criteria, setCriteria] = useState(() =>
    item.criteria?.length
      ? item.criteria.map((c) => ({ ...c }))
      : [
          {
            key: 'contribution',
            label: 'Kontribusi teknis & penyelesaian tugas',
            min_score: 1,
            max_score: 5,
          },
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

  function addCriterion() {
    setCriteria((previous) => [
      ...previous,
      {
        key: `criterion_${previous.length + 1}`,
        label: '',
        min_score: 1,
        max_score: 5,
      },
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
      setError(new Error('Minimal harus ada 1 kriteria penilaian.'))
      return
    }
    const cleanCriteria = criteria.map((row) => ({
      key: row.key.trim().toLowerCase().replace(/[^a-z0-9_]/g, '_'),
      label: row.label.trim(),
      min_score: Number(row.min_score),
      max_score: Number(row.max_score),
    }))
    if (cleanCriteria.some((c) => !c.key || !c.label || c.max_score <= c.min_score)) {
      setError(
        new Error(
          'Pastikan setiap kriteria memiliki key, label, dan nilai maks > min.',
        ),
      )
      return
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
            <strong>Kriteria penilaian (skala skor)</strong>
            <button type="button" onClick={addCriterion}>
              Tambah kriteria
            </button>
          </div>
          {criteria.map((row, index) => (
            <div key={index} className="admin-criterion-card">
              <div className="admin-form-grid">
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
              </div>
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
              {criteria.length > 1 && (
                <button
                  type="button"
                  className="admin-danger"
                  onClick={() => removeCriterion(index)}
                >
                  Hapus kriteria
                </button>
              )}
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
          <p>Kelola kuesioner evaluasi antar-anggota kelompok capstone.</p>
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
                <th>Kriteria</th>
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
              {result.payload.data.map((item) => (
                <tr key={item.id}>
                  <td>
                    <strong>{item.title}</strong>
                    {item.description && (
                      <span className="admin-cell-secondary">
                        {item.description}
                      </span>
                    )}
                  </td>
                  <td>{(item.criteria || []).length} kriteria</td>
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
              ))}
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
