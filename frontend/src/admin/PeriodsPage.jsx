import { useState } from 'react'
import { adminRequest } from './api.js'
import useApiResource from '../useApiResource.js'
import {
  EmptyRow,
  FormActions,
  Modal,
  Notice,
  ResourceState,
} from './components.jsx'
import { formatWibDate, isoToWibInput, wibInputToIso } from './wib.js'

const semesterLabel = (semester) => (Number(semester) === 1 ? 'Ganjil' : 'Genap')

function PeriodEditorModal({ record, onClose, onSaved }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  async function submit(event) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const body = {
      academic_year: String(form.get('academic_year') || '').trim(),
      semester: Number(form.get('semester')),
    }
    setBusy(true)
    setError(null)
    try {
      await adminRequest(`/admin/periods${record.id ? `/${record.id}` : ''}`, {
        method: record.id ? 'PATCH' : 'POST',
        body,
      })
      onSaved('Data periode tersimpan.')
    } catch (failure) {
      setError(failure)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      title={record.id ? 'Ubah periode akademik' : 'Tambah periode akademik'}
      busy={busy}
      onClose={onClose}
    >
      <form className="admin-form" onSubmit={submit}>
        <Notice error={error} />
        <div>
          <label htmlFor="period-year">Tahun akademik</label>
          <input
            id="period-year"
            name="academic_year"
            defaultValue={record.academic_year || ''}
            placeholder="2026/2027"
            pattern="[0-9]{4}/[0-9]{4}"
            required
          />
        </div>
        <div>
          <label htmlFor="period-semester">Semester</label>
          <select
            id="period-semester"
            name="semester"
            defaultValue={record.semester || 1}
          >
            <option value="1">Ganjil</option>
            <option value="2">Genap</option>
          </select>
        </div>
        <FormActions busy={busy} onCancel={onClose} />
      </form>
    </Modal>
  )
}

function DeletePeriodModal({ record, onClose, onSaved }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  async function submit(event) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await adminRequest(`/admin/periods/${record.id}`, { method: 'DELETE' })
      onSaved('Periode dihapus.')
    } catch (failure) {
      setError(failure)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal title="Hapus periode" busy={busy} onClose={onClose}>
      <form className="admin-form" onSubmit={submit}>
        <p>
          {record.academic_year} semester {semesterLabel(record.semester)}
        </p>
        <p className="admin-help">
          Periode dapat dihapus jika belum digunakan oleh proyek mana pun.
        </p>
        <Notice error={error} />
        <FormActions busy={busy} onCancel={onClose} label="Hapus periode" />
      </form>
    </Modal>
  )
}

function PeriodDeadlinesModal({ period, allPeriods, onClose, onSaved }) {
  const [rows, setRows] = useState(() =>
    (period.stages || []).map((stage) => ({
      stage_id: stage.stage_id,
      stage_no: stage.stage_no,
      name: stage.name,
      deadlineInput: isoToWibInput(stage.deadline),
      penaltyInput: String(stage.late_penalty_percent ?? 5),
      isActive: Boolean(stage.is_active),
    })),
  )
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  const otherPeriods = allPeriods.filter((item) => item.id !== period.id)

  function updateRow(index, field, value) {
    setRows((previous) =>
      previous.map((row, idx) =>
        idx === index ? { ...row, [field]: value } : row,
      ),
    )
  }

  function copyFromPeriod(sourcePeriodId) {
    if (!sourcePeriodId) return
    const source = allPeriods.find((item) => item.id === sourcePeriodId)
    if (!source) return
    setRows((previous) =>
      previous.map((row) => {
        const match = (source.stages || []).find(
          (item) => Number(item.stage_no) === Number(row.stage_no),
        )
        if (!match) return row
        return {
          ...row,
          deadlineInput: isoToWibInput(match.deadline),
          penaltyInput: String(match.late_penalty_percent ?? 5),
          isActive: Boolean(match.is_active),
        }
      }),
    )
  }

  async function submit(event) {
    event.preventDefault()
    for (const row of rows) {
      if (!row.name.trim()) {
        setError(new Error(`Nama Form ${row.stage_no} wajib diisi.`))
        return
      }
      const penalty = Number(row.penaltyInput)
      if (Number.isNaN(penalty) || penalty < 0 || penalty > 100) {
        setError(
          new Error(`Penalti Form ${row.stage_no} harus antara 0 dan 100%.`),
        )
        return
      }
    }

    setBusy(true)
    setError(null)
    try {
      await adminRequest(`/admin/periods/${period.id}/form-deadlines`, {
        method: 'PUT',
        body: {
          stages: rows.map((row) => ({
            stage_id: row.stage_id,
            name: row.name.trim(),
            deadline: row.deadlineInput ? wibInputToIso(row.deadlineInput) : null,
            is_active: row.isActive,
            late_penalty_percent: Number(row.penaltyInput),
          })),
        },
      })
      onSaved(
        `Deadline form untuk periode ${period.academic_year} ${semesterLabel(period.semester)} disimpan.`,
      )
    } catch (failure) {
      setError(failure)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      title={`Deadline Form — ${period.academic_year} (${semesterLabel(period.semester)})`}
      busy={busy}
      onClose={onClose}
    >
      <form className="admin-form" onSubmit={submit}>
        <Notice error={error} />
        <p className="admin-help">
          Atur batas waktu pengumpulan (WIB / UTC+7), persentase penalti, dan
          status aktif masing-masing form khusus untuk periode ini.
        </p>

        {otherPeriods.length > 0 && (
          <div>
            <label htmlFor="copy-period-source">Salin jadwal dari periode lain</label>
            <select
              id="copy-period-source"
              defaultValue=""
              onChange={(event) => {
                copyFromPeriod(event.target.value)
                event.target.value = ''
              }}
            >
              <option value="">Pilih periode sumber (opsional)...</option>
              {otherPeriods.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.academic_year} — {semesterLabel(item.semester)}
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="admin-criteria-list">
          {rows.map((row, index) => (
            <div key={row.stage_id} className="admin-criterion-card">
              <div className="admin-label-row">
                <strong>Form {row.stage_no}</strong>
                {row.deadlineInput && (
                  <button
                    type="button"
                    className="admin-link-button"
                    onClick={() => updateRow(index, 'deadlineInput', '')}
                  >
                    Kosongkan deadline
                  </button>
                )}
              </div>
              <div className="admin-form-grid">
                <div>
                  <label htmlFor={`pf-name-${row.stage_no}`}>Nama form</label>
                  <input
                    id={`pf-name-${row.stage_no}`}
                    type="text"
                    maxLength={150}
                    required
                    value={row.name}
                    onChange={(event) =>
                      updateRow(index, 'name', event.target.value)
                    }
                  />
                </div>
                <div>
                  <label htmlFor={`pf-penalty-${row.stage_no}`}>
                    Penalti (%)
                  </label>
                  <div className="admin-unit-input">
                    <input
                      id={`pf-penalty-${row.stage_no}`}
                      type="number"
                      min={0}
                      max={100}
                      step="0.5"
                      required
                      value={row.penaltyInput}
                      onChange={(event) =>
                        updateRow(index, 'penaltyInput', event.target.value)
                      }
                    />
                    <span>%</span>
                  </div>
                </div>
              </div>
              <div>
                <label htmlFor={`pf-deadline-${row.stage_no}`}>
                  Deadline (WIB)
                </label>
                <input
                  id={`pf-deadline-${row.stage_no}`}
                  type="datetime-local"
                  value={row.deadlineInput}
                  onChange={(event) =>
                    updateRow(index, 'deadlineInput', event.target.value)
                  }
                />
              </div>
              <label className="admin-checkbox">
                <input
                  type="checkbox"
                  checked={row.isActive}
                  onChange={(event) =>
                    updateRow(index, 'isActive', event.target.checked)
                  }
                />
                Form aktif (diumumkan ke mahasiswa)
              </label>
            </div>
          ))}
        </div>

        <FormActions busy={busy} onCancel={onClose} label="Simpan deadline" />
      </form>
    </Modal>
  )
}

export default function PeriodsPage() {
  const result = useApiResource('/admin/period-form-deadlines')
  const [editor, setEditor] = useState(null)
  const [removing, setRemoving] = useState(null)
  const [editingDeadlines, setEditingDeadlines] = useState(null)
  const [message, setMessage] = useState('')

  function saved(text) {
    setEditor(null)
    setRemoving(null)
    setEditingDeadlines(null)
    setMessage(text)
    result.reload()
  }

  return (
    <section aria-labelledby="periods-title">
      <div className="admin-section-heading">
        <div>
          <h2 id="periods-title">Periode &amp; Deadline Form</h2>
          <p>
            Kelola periode akademik dan konfigurasi deadline Form 1–5 untuk
            masing-masing periode.
          </p>
        </div>
        <button
          className="admin-primary"
          type="button"
          onClick={() => {
            setMessage('')
            setEditor({})
          }}
        >
          Tambah periode
        </button>
      </div>

      <Notice message={message} />
      <ResourceState resource={result} />

      {result.payload && (
        <div
          className="admin-table-wrap"
          tabIndex={0}
          role="region"
          aria-label="Daftar periode akademik dan deadline form"
        >
          <table className="admin-table">
            <thead>
              <tr>
                <th>ID</th>
                <th>Periode</th>
                <th>Deadline Form 1–5 (WIB)</th>
                <th>Aksi</th>
              </tr>
            </thead>
            <tbody>
              {!result.payload.data.length && <EmptyRow columns={4} />}
              {result.payload.data.map((period) => (
                <tr key={period.id}>
                  <td className="admin-id">{period.id}</td>
                  <td>
                    <strong>{period.academic_year}</strong>
                    <span className="admin-cell-secondary">
                      Semester {semesterLabel(period.semester)}
                    </span>
                  </td>
                  <td>
                    <div className="admin-stage-chips">
                      {(period.stages || []).map((stage) => (
                        <span
                          key={stage.stage_no}
                          className={`admin-status-label ${stage.is_active ? 'is-active' : ''}`}
                          title={`${stage.name} • Penalti ${stage.late_penalty_percent}%`}
                        >
                          F{stage.stage_no}:{' '}
                          {stage.deadline
                            ? formatWibDate(stage.deadline)
                            : 'Belum diatur'}
                          {!stage.is_active ? ' (Nonaktif)' : ''}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td>
                    <div className="admin-row-actions">
                      <button
                        type="button"
                        className="admin-primary"
                        onClick={() => {
                          setMessage('')
                          setEditingDeadlines(period)
                        }}
                      >
                        Deadline Form
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setMessage('')
                          setEditor(period)
                        }}
                      >
                        Ubah
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setMessage('')
                          setRemoving(period)
                        }}
                      >
                        Hapus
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
        <PeriodEditorModal
          record={editor}
          onClose={() => setEditor(null)}
          onSaved={saved}
        />
      )}

      {removing && (
        <DeletePeriodModal
          record={removing}
          onClose={() => setRemoving(null)}
          onSaved={saved}
        />
      )}

      {editingDeadlines && result.payload && (
        <PeriodDeadlinesModal
          period={editingDeadlines}
          allPeriods={result.payload.data}
          onClose={() => setEditingDeadlines(null)}
          onSaved={saved}
        />
      )}
    </section>
  )
}
