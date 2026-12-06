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
import {
  addDaysWibInput,
  formatWibDate,
  isoToWibInput,
  wibInputToIso,
} from './wib.js'

const DEFAULT_DOCUMENT_TYPES = [
  { key: 'form_pdf', label: 'Dokumen PDF Form (Umum)', scope: 'general' },
  { key: 'group_report', label: 'Group Report', scope: 'group' },
  {
    key: 'individual_report',
    label: 'Individual Report (per anggota)',
    scope: 'per_member',
  },
  { key: 'defense_clearance', label: 'Defense Clearance', scope: 'group' },
  { key: 'turnitin_result', label: 'Turnitin Result', scope: 'group' },
  {
    key: 'validated_consultation_sheet',
    label: 'Validated Consultation Sheet (PUIS)',
    scope: 'group',
  },
  { key: 'chatgpt_zero_result', label: 'ChatGPT Zero Result', scope: 'group' },
  { key: 'ppt_defense', label: 'PPT Defense', scope: 'group' },
  { key: 'poster', label: 'Poster', scope: 'group' },
  { key: 'installation_guide', label: 'Installation Guide', scope: 'group' },
  { key: 'user_guide_manual', label: 'User Guide Manual', scope: 'group' },
]

const FINAL_DOCUMENT_KEYS = DEFAULT_DOCUMENT_TYPES.filter(
  (item) => item.key !== 'form_pdf',
).map((item) => item.key)

function summarizeRequiredDocs(requiredDocs, docTypes) {
  const list = Array.isArray(requiredDocs) ? requiredDocs : []
  if (list.length === 0) return 'Tanpa dokumen wajib'
  if (list.length === 1 && list[0] === 'form_pdf') return 'PDF Form'
  const labelMap = Object.fromEntries(docTypes.map((d) => [d.key, d.label]))
  if (list.length <= 2) {
    return list.map((key) => labelMap[key] || key).join(', ')
  }
  return `${list.length} dokumen wajib`
}

function PeriodEditorModal({ record, onClose, onSaved }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  async function submit(event) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const body = {
      academic_year: String(form.get('academic_year') || '').trim(),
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
      title={record.id ? 'Ubah tahun ajaran' : 'Tambah tahun ajaran'}
      busy={busy}
      onClose={onClose}
    >
      <form className="admin-form" onSubmit={submit}>
        <Notice error={error} />
        <div>
          <label htmlFor="period-year">Tahun ajaran</label>
          <input
            id="period-year"
            name="academic_year"
            defaultValue={record.academic_year || ''}
            placeholder="2026/2027"
            pattern="[0-9]{4}/[0-9]{4}"
            required
          />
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
        <p>{record.academic_year}</p>
        <p className="admin-help">
          Periode dapat dihapus jika belum digunakan oleh proyek mana pun.
        </p>
        <Notice error={error} />
        <FormActions busy={busy} onCancel={onClose} label="Hapus periode" />
      </form>
    </Modal>
  )
}

function toEditableStageRow(stage) {
  const deadlineInput = isoToWibInput(stage.deadline)
  const hardDeadlineInput =
    isoToWibInput(stage.hard_deadline) || addDaysWibInput(deadlineInput, 7)
  return {
    stage_id: stage.stage_id || null,
    stage_no: Number(stage.stage_no),
    name: stage.name || `Form ${stage.stage_no}`,
    deadlineInput,
    hardDeadlineInput,
    hardDeadlineTouched: Boolean(stage.hard_deadline_is_custom),
    penaltyInput: String(stage.late_penalty_percent ?? 5),
    isActive: Boolean(stage.is_active),
    requiredDocuments: Array.isArray(stage.required_documents)
      ? [...stage.required_documents]
      : Number(stage.stage_no) === 5
        ? [...FINAL_DOCUMENT_KEYS]
        : Number(stage.stage_no) === 6
          ? ['group_report', 'individual_report']
          : ['form_pdf'],
  }
}

function PeriodFormsModal({ period, allPeriods, docTypes, onClose, onSaved }) {
  const [rows, setRows] = useState(() =>
    (period.stages || []).map(toEditableStageRow),
  )
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  const otherPeriods = allPeriods.filter((item) => item.id !== period.id)
  const nextStageNo = rows.length
    ? Math.max(...rows.map((r) => r.stage_no)) + 1
    : 1

  function updateRow(index, field, value) {
    setRows((previous) =>
      previous.map((row, idx) =>
        idx === index ? { ...row, [field]: value } : row,
      ),
    )
  }

  function toggleRequiredDoc(index, docKey) {
    setRows((previous) =>
      previous.map((row, idx) => {
        if (idx !== index) return row
        const exists = row.requiredDocuments.includes(docKey)
        const nextDocs = exists
          ? row.requiredDocuments.filter((key) => key !== docKey)
          : [...row.requiredDocuments, docKey]
        return { ...row, requiredDocuments: nextDocs }
      }),
    )
  }

  function setDocPreset(index, preset) {
    updateRow(index, 'requiredDocuments', [...preset])
  }

  function handleSoftDeadlineChange(index, value) {
    setRows((previous) =>
      previous.map((row, idx) => {
        if (idx !== index) return row
        const prevDefaultHard = addDaysWibInput(row.deadlineInput, 7)
        const shouldAutoSync =
          !row.hardDeadlineTouched ||
          !row.hardDeadlineInput ||
          row.hardDeadlineInput === prevDefaultHard
        return {
          ...row,
          deadlineInput: value,
          hardDeadlineInput: shouldAutoSync
            ? addDaysWibInput(value, 7)
            : row.hardDeadlineInput,
          ...(value ? {} : { hardDeadlineTouched: false }),
        }
      }),
    )
  }

  function handleHardDeadlineChange(index, value) {
    setRows((previous) =>
      previous.map((row, idx) =>
        idx === index
          ? {
              ...row,
              hardDeadlineInput: value,
              hardDeadlineTouched: Boolean(value),
            }
          : row,
      ),
    )
  }

  function clearStageDeadlines(index) {
    setRows((previous) =>
      previous.map((row, idx) =>
        idx === index
          ? {
              ...row,
              deadlineInput: '',
              hardDeadlineInput: '',
              hardDeadlineTouched: false,
            }
          : row,
      ),
    )
  }

  function addForm() {
    if (nextStageNo > 20) return
    const isForm6 = nextStageNo === 6
    setRows((previous) => [
      ...previous,
      {
        stage_id: null,
        stage_no: nextStageNo,
        name: isForm6 ? 'Form 6 — Final Reports' : `Form ${nextStageNo}`,
        deadlineInput: '',
        hardDeadlineInput: '',
        hardDeadlineTouched: false,
        penaltyInput: '5',
        isActive: true,
        requiredDocuments: isForm6
          ? ['group_report', 'individual_report']
          : ['form_pdf'],
      },
    ])
  }

  function removeForm(index) {
    setRows((previous) => previous.filter((_, idx) => idx !== index))
  }

  function copyFromPeriod(sourcePeriodId) {
    if (!sourcePeriodId) return
    const source = allPeriods.find((item) => item.id === sourcePeriodId)
    if (!source?.stages?.length) return
    setRows(source.stages.map(toEditableStageRow))
  }

  async function submit(event) {
    event.preventDefault()
    if (!rows.length) {
      setError(new Error('Minimal harus ada 1 Form pada periode ini.'))
      return
    }
    for (const row of rows) {
      if (!row.name.trim()) {
        setError(new Error(`Judul Form ${row.stage_no} wajib diisi.`))
        return
      }
      const penalty = Number(row.penaltyInput)
      if (Number.isNaN(penalty) || penalty < 0 || penalty > 100) {
        setError(
          new Error(`Penalti Form ${row.stage_no} harus antara 0 dan 100%.`),
        )
        return
      }
      if (row.deadlineInput && row.hardDeadlineInput) {
        const softIso = wibInputToIso(row.deadlineInput)
        const hardIso = wibInputToIso(row.hardDeadlineInput)
        if (new Date(hardIso) < new Date(softIso)) {
          setError(
            new Error(
              `Hard deadline Form ${row.stage_no} tidak boleh lebih awal dari soft deadline.`,
            ),
          )
          return
        }
      }
    }

    setBusy(true)
    setError(null)
    try {
      await adminRequest(`/admin/periods/${period.id}/form-deadlines`, {
        method: 'PUT',
        body: {
          sync_stages: true,
          stages: rows.map((row) => ({
            ...(row.stage_id ? { stage_id: row.stage_id } : {}),
            stage_no: row.stage_no,
            name: row.name.trim(),
            deadline: row.deadlineInput
              ? wibInputToIso(row.deadlineInput)
              : null,
            hard_deadline: row.hardDeadlineInput
              ? wibInputToIso(row.hardDeadlineInput)
              : null,
            is_active: row.isActive,
            late_penalty_percent: Number(row.penaltyInput),
            required_documents: row.requiredDocuments,
          })),
        },
      })
      onSaved(
        `Konfigurasi Form untuk tahun ajaran ${period.academic_year} berhasil disimpan.`,
      )
    } catch (failure) {
      setError(failure)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      title={`Kelola Form — ${period.academic_year}`}
      busy={busy}
      onClose={onClose}
    >
      <form className="admin-form" onSubmit={submit}>
        <Notice error={error} />
        <p className="admin-help">
          Atur daftar Form, judul, dokumen wajib, deadline (WIB / UTC+7),
          penalti, dan status aktif khusus untuk tahun ajaran{' '}
          <strong>{period.academic_year}</strong>. Perubahan di sini tidak
          memengaruhi tahun ajaran lain.
        </p>

        <div className="admin-label-row">
          {otherPeriods.length > 0 ? (
            <div style={{ flex: 1 }}>
              <label htmlFor="copy-period-source">
                Salin konfigurasi dari tahun ajaran lain
              </label>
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
                    {item.academic_year} ({(item.stages || []).length} Form)
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <span />
          )}
          <button
            type="button"
            className="admin-primary"
            disabled={nextStageNo > 20}
            onClick={addForm}
          >
            + Tambah Form {nextStageNo}
          </button>
        </div>

        <div className="admin-criteria-list">
          {rows.map((row, index) => (
            <div key={row.stage_no} className="admin-criterion-card">
              <div className="admin-label-row">
                <strong>Form {row.stage_no}</strong>
                <div className="admin-row-actions">
                  {(row.deadlineInput || row.hardDeadlineInput) && (
                    <button
                      type="button"
                      className="admin-link-button"
                      onClick={() => clearStageDeadlines(index)}
                    >
                      Kosongkan deadline
                    </button>
                  )}
                  {rows.length > 1 && (
                    <button
                      type="button"
                      className="admin-danger"
                      onClick={() => removeForm(index)}
                    >
                      Hapus Form {row.stage_no}
                    </button>
                  )}
                </div>
              </div>

              <div className="admin-form-grid">
                <div>
                  <label htmlFor={`pf-name-${row.stage_no}`}>Judul form</label>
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

              <div className="admin-form-grid">
                <div>
                  <label htmlFor={`pf-deadline-${row.stage_no}`}>
                    Soft Deadline (WIB)
                  </label>
                  <input
                    id={`pf-deadline-${row.stage_no}`}
                    type="datetime-local"
                    value={row.deadlineInput}
                    onChange={(event) =>
                      handleSoftDeadlineChange(index, event.target.value)
                    }
                  />
                  <p className="admin-help">
                    Lewat batas ini masih boleh unggah dengan penalti terlambat.
                  </p>
                </div>
                <div>
                  <label htmlFor={`pf-hard-deadline-${row.stage_no}`}>
                    Hard Deadline / Tutup Upload (WIB)
                  </label>
                  <input
                    id={`pf-hard-deadline-${row.stage_no}`}
                    type="datetime-local"
                    value={row.hardDeadlineInput}
                    min={row.deadlineInput || undefined}
                    onChange={(event) =>
                      handleHardDeadlineChange(index, event.target.value)
                    }
                  />
                  <p className="admin-help">
                    Default +7 hari (± 1 minggu) dari soft deadline. Lewat batas
                    ini upload ditutup.
                  </p>
                </div>
              </div>

              <fieldset className="admin-format-fieldset">
                <div className="admin-label-row">
                  <legend>
                    Dokumen wajib ({row.requiredDocuments.length} dipilih)
                  </legend>
                  <div className="admin-doc-presets">
                    <button
                      type="button"
                      className="admin-link-button"
                      onClick={() => setDocPreset(index, ['form_pdf'])}
                    >
                      PDF Umum
                    </button>
                    <button
                      type="button"
                      className="admin-link-button"
                      onClick={() =>
                        setDocPreset(index, [
                          'group_report',
                          'individual_report',
                        ])
                      }
                    >
                      Group + Individual Report
                    </button>
                    <button
                      type="button"
                      className="admin-link-button"
                      onClick={() => setDocPreset(index, FINAL_DOCUMENT_KEYS)}
                    >
                      10 Dokumen Akhir
                    </button>
                    <button
                      type="button"
                      className="admin-link-button"
                      onClick={() => setDocPreset(index, [])}
                    >
                      Kosongkan
                    </button>
                  </div>
                </div>
                <div className="admin-doc-checkbox-grid">
                  {docTypes.map((docType) => (
                    <label key={docType.key} className="admin-checkbox">
                      <input
                        type="checkbox"
                        checked={row.requiredDocuments.includes(docType.key)}
                        onChange={() => toggleRequiredDoc(index, docType.key)}
                      />
                      <span>{docType.label}</span>
                    </label>
                  ))}
                </div>
                {row.requiredDocuments.includes('individual_report') && (
                  <p className="admin-help">
                    Individual Report wajib diunggah terpisah oleh masing-masing
                    anggota tim.
                  </p>
                )}
              </fieldset>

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

        <FormActions
          busy={busy}
          onCancel={onClose}
          label="Simpan konfigurasi Form"
        />
      </form>
    </Modal>
  )
}

export default function PeriodsPage() {
  const result = useApiResource('/admin/period-form-deadlines')
  const [editor, setEditor] = useState(null)
  const [removing, setRemoving] = useState(null)
  const [editingForms, setEditingForms] = useState(null)
  const [message, setMessage] = useState('')

  const docTypes = result.payload?.document_types || DEFAULT_DOCUMENT_TYPES

  function saved(text) {
    setEditor(null)
    setRemoving(null)
    setEditingForms(null)
    setMessage(text)
    result.reload()
  }

  return (
    <section aria-labelledby="periods-title">
      <div className="admin-section-heading">
        <div>
          <h2 id="periods-title">Tahun Ajaran &amp; Pengelolaan Form</h2>
          <p>
            Kelola periode tahun ajaran, tambah Form (termasuk Form 6), ubah
            judul Form, dokumen wajib, dan deadline masing-masing periode secara
            terpisah.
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
          aria-label="Daftar tahun ajaran dan konfigurasi form"
        >
          <table className="admin-table">
            <thead>
              <tr>
                <th>ID</th>
                <th>Tahun Ajaran</th>
                <th>Konfigurasi Form &amp; Deadline (WIB)</th>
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
                      {(period.stages || []).length} Form
                    </span>
                  </td>
                  <td>
                    <div className="admin-stage-chips">
                      {(period.stages || []).map((stage) => (
                        <span
                          key={stage.stage_no}
                          className={`admin-status-label ${stage.is_active ? 'is-active' : ''}`}
                          title={`${stage.name} • Soft: ${stage.deadline ? formatWibDate(stage.deadline) : 'Belum diatur'} • Hard: ${stage.hard_deadline ? formatWibDate(stage.hard_deadline) : 'Belum diatur'} • Dokumen: ${summarizeRequiredDocs(stage.required_documents, docTypes)} • Penalti ${stage.late_penalty_percent}%`}
                        >
                          F{stage.stage_no} ({stage.name}):{' '}
                          {stage.deadline
                            ? `Soft ${formatWibDate(stage.deadline)} · Hard ${formatWibDate(stage.hard_deadline)}`
                            : 'Belum diatur'}{' '}
                          •{' '}
                          {summarizeRequiredDocs(
                            stage.required_documents,
                            docTypes,
                          )}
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
                          setEditingForms(period)
                        }}
                      >
                        Kelola Form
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

      {editingForms && result.payload && (
        <PeriodFormsModal
          period={editingForms}
          allPeriods={result.payload.data}
          docTypes={docTypes}
          onClose={() => setEditingForms(null)}
          onSaved={saved}
        />
      )}
    </section>
  )
}
