import { useState } from 'react'
import { adminRequest } from './api.js'
import useApiResource from '../useApiResource.js'
import { FormActions, Modal, Notice, ResourceState } from './components.jsx'
import { formatWibDate, isoToWibInput, wibInputToIso } from './wib.js'

function StageDeadlineModal({ stage, onClose, onSaved }) {
  const [name, setName] = useState(stage.name)
  const [deadlineInput, setDeadlineInput] = useState(() =>
    isoToWibInput(stage.default_deadline),
  )
  const [penaltyInput, setPenaltyInput] = useState(
    String(stage.late_penalty_percent ?? 5),
  )
  const [isActive, setIsActive] = useState(Boolean(stage.is_active))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  async function submit(event) {
    event.preventDefault()
    const trimmedName = name.trim()
    if (!trimmedName) {
      setError(new Error('Nama form wajib diisi.'))
      return
    }
    const parsedPenalty = Number(penaltyInput)
    if (
      Number.isNaN(parsedPenalty) ||
      parsedPenalty < 0 ||
      parsedPenalty > 100
    ) {
      setError(new Error('Penalti harus antara 0 dan 100%.'))
      return
    }

    setBusy(true)
    setError(null)
    try {
      await adminRequest(`/admin/form-stages/${stage.id}`, {
        method: 'PATCH',
        body: {
          name: trimmedName,
          default_deadline: deadlineInput ? wibInputToIso(deadlineInput) : null,
          is_active: isActive,
          late_penalty_percent: parsedPenalty,
        },
      })
      onSaved(`Deadline Form ${stage.stage_no} berhasil disimpan.`)
    } catch (failure) {
      setError(failure)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal title={`Atur Form ${stage.stage_no}`} busy={busy} onClose={onClose}>
      <form className="admin-form" onSubmit={submit}>
        <Notice error={error} />
        <div>
          <label htmlFor="stage-name">Nama form</label>
          <input
            id="stage-name"
            type="text"
            maxLength={150}
            required
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </div>
        <div>
          <div className="admin-label-row">
            <label htmlFor="stage-deadline">Deadline default (WIB)</label>
            {deadlineInput && (
              <button
                type="button"
                className="admin-link-button"
                onClick={() => setDeadlineInput('')}
              >
                Kosongkan deadline
              </button>
            )}
          </div>
          <input
            id="stage-deadline"
            type="datetime-local"
            value={deadlineInput}
            onChange={(event) => setDeadlineInput(event.target.value)}
          />
          <p className="admin-help">
            Waktu disimpan dalam zona waktu Indonesia Barat (UTC+7 / WIB).
          </p>
        </div>
        <div>
          <label htmlFor="stage-penalty">Penalti keterlambatan (%)</label>
          <div className="admin-unit-input">
            <input
              id="stage-penalty"
              type="number"
              min={0}
              max={100}
              step="0.5"
              required
              value={penaltyInput}
              onChange={(event) => setPenaltyInput(event.target.value)}
            />
            <span>%</span>
          </div>
        </div>
        <label className="admin-checkbox">
          <input
            type="checkbox"
            checked={isActive}
            onChange={(event) => setIsActive(event.target.checked)}
          />
          Form aktif (diumumkan ke mahasiswa)
        </label>
        <FormActions busy={busy} onCancel={onClose} label="Simpan deadline" />
      </form>
    </Modal>
  )
}

export default function FormDeadlinesPage() {
  const result = useApiResource('/admin/form-stages')
  const [editing, setEditing] = useState(null)
  const [message, setMessage] = useState('')

  return (
    <section aria-labelledby="deadlines-title">
      <div className="admin-section-heading">
        <div>
          <h2 id="deadlines-title">Form Deadlines</h2>
          <p>
            Atur nama, batas waktu pengumpulan (WIB), penalti keterlambatan, dan
            status aktif kelima form.
          </p>
        </div>
      </div>

      <Notice message={message} />
      <ResourceState resource={result} />

      {result.payload && (
        <div
          className="admin-table-wrap"
          tabIndex={0}
          role="region"
          aria-label="Tabel deadline form"
        >
          <table className="admin-table">
            <thead>
              <tr>
                <th>Form</th>
                <th>Deadline (WIB)</th>
                <th>Penalti</th>
                <th>Status</th>
                <th>Aksi</th>
              </tr>
            </thead>
            <tbody>
              {result.payload.data.map((stage) => (
                <tr key={stage.id}>
                  <td>
                    <strong>Form {stage.stage_no}</strong>
                    <span className="admin-cell-secondary">{stage.name}</span>
                  </td>
                  <td>{formatWibDate(stage.default_deadline)}</td>
                  <td>{stage.late_penalty_percent}%</td>
                  <td>
                    <span
                      className={`admin-status-label ${stage.is_active ? 'is-active' : ''}`}
                    >
                      {stage.is_active ? 'Aktif' : 'Belum diumumkan'}
                    </span>
                  </td>
                  <td>
                    <div className="admin-row-actions">
                      <button
                        type="button"
                        onClick={() => {
                          setMessage('')
                          setEditing(stage)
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

      {editing && (
        <StageDeadlineModal
          stage={editing}
          onClose={() => setEditing(null)}
          onSaved={(text) => {
            setEditing(null)
            setMessage(text)
            result.reload()
          }}
        />
      )}
    </section>
  )
}
