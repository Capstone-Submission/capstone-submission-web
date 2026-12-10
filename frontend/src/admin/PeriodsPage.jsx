import { useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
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
  { key: 'form_pdf', label: 'Generic form PDF', scope: 'general' },
  { key: 'group_report', label: 'Group Report', scope: 'group' },
  {
    key: 'individual_report',
    label: 'Individual Report (per member)',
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

const FORM_FIELD_TYPES = [
  ['short_text', 'Short text'],
  ['long_text', 'Long text'],
  ['url', 'URL'],
  ['number', 'Number'],
  ['date', 'Date'],
  ['checkbox', 'Checkbox (yes/no)'],
  ['multiple_choice', 'Multiple choice (checkboxes)'],
]

function defaultFormFields(stageNo) {
  const notes = {
    key: 'summary',
    label: 'Form notes',
    type: 'long_text',
    required: false,
    placeholder: 'Summarize the document or project progress.',
    options: [],
  }
  if (Number(stageNo) === 1) {
    return [
      {
        key: 'team_name',
        label: 'Team name',
        type: 'short_text',
        required: true,
        placeholder: '',
        options: [],
      },
      {
        key: 'overview',
        label: 'Project overview',
        type: 'long_text',
        required: true,
        placeholder: '',
        options: [],
      },
      notes,
    ]
  }
  if (Number(stageNo) === 4) {
    return [
      notes,
      {
        key: 'form4_video_url',
        label: 'Form 4 video URL',
        type: 'url',
        required: false,
        placeholder: 'https://',
        options: [],
      },
      {
        key: 'youtube_url',
        label: 'YouTube URL',
        type: 'url',
        required: false,
        placeholder: 'https://www.youtube.com/',
        options: [],
      },
    ]
  }
  if (Number(stageNo) === 5) {
    return [
      notes,
      {
        key: 'github_url',
        label: 'GitHub / Source Code URL',
        type: 'url',
        required: true,
        placeholder: 'https://github.com/',
        options: [],
      },
    ]
  }
  return [notes]
}

function formatStageName(stage) {
  const name = String(stage.name || '').trim()
  const title = name
    .replace(new RegExp(`^Form\\s*${stage.stage_no}\\s*[:\\-–—]?\\s*`, 'i'), '')
    .trim()
  return title ? `Form ${stage.stage_no}: ${title}` : `Form ${stage.stage_no}`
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
      onSaved('Academic period saved.')
    } catch (failure) {
      setError(failure)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      title={record.id ? 'Edit academic year' : 'Add academic year'}
      busy={busy}
      onClose={onClose}
    >
      <form className="admin-form" onSubmit={submit}>
        <Notice error={error} />
        <div>
          <label htmlFor="period-year">Academic year</label>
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
      onSaved('Academic period deleted.')
    } catch (failure) {
      setError(failure)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal title="Delete academic period" busy={busy} onClose={onClose}>
      <form className="admin-form" onSubmit={submit}>
        <p>{record.academic_year}</p>
        <p className="admin-help">
          This period can be deleted only if no projects are using it.
        </p>
        <Notice error={error} />
        <FormActions busy={busy} onCancel={onClose} label="Delete period" />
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
    description: stage.description || '',
    formFields: Array.isArray(stage.form_fields)
      ? stage.form_fields.map((field) => ({
          ...field,
          options: Array.isArray(field.options) ? [...field.options] : [],
        }))
      : defaultFormFields(stage.stage_no),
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

function PeriodFormsEditor({ period, allPeriods, docTypes, onClose }) {
  const [rows, setRows] = useState(() =>
    (period.stages || []).map(toEditableStageRow),
  )
  const [savedRows, setSavedRows] = useState(() =>
    Object.fromEntries(
      (period.stages || []).map((stage) => {
        const row = toEditableStageRow(stage)
        return [row.stage_no, row]
      }),
    ),
  )
  const [savingStageNo, setSavingStageNo] = useState(null)
  const [deletingStageNo, setDeletingStageNo] = useState(null)
  const [deleteConfirmationStageNo, setDeleteConfirmationStageNo] =
    useState(null)
  const [rowErrors, setRowErrors] = useState({})
  const [rowMessages, setRowMessages] = useState({})
  const isBusy = savingStageNo !== null || deletingStageNo !== null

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
        description: '',
        formFields: defaultFormFields(nextStageNo),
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

  function hasUnsavedChanges(row) {
    const saved = savedRows[row.stage_no]
    return !saved || JSON.stringify(row) !== JSON.stringify(saved)
  }

  function cancelRow(index) {
    const row = rows[index]
    const saved = savedRows[row.stage_no]
    setRowErrors((previous) => ({ ...previous, [row.stage_no]: null }))
    setRowMessages((previous) => ({ ...previous, [row.stage_no]: null }))
    setDeleteConfirmationStageNo(null)
    if (!saved) {
      removeForm(index)
      return
    }
    setRows((previous) =>
      previous.map((item) =>
        item.stage_no === row.stage_no
          ? {
              ...saved,
              formFields: saved.formFields.map((field) => ({
                ...field,
                options: [...field.options],
              })),
              requiredDocuments: [...saved.requiredDocuments],
            }
          : item,
      ),
    )
  }

  function validateRow(row) {
    if (!row.name.trim()) return `Form ${row.stage_no} title is required.`
    for (const field of row.formFields) {
      if (!field.label.trim()) {
        return `Every input on Form ${row.stage_no} needs a label.`
      }
      if (field.type === 'multiple_choice' && field.options.length < 2) {
        return `Multiple-choice fields on Form ${row.stage_no} need at least two options.`
      }
    }
    const penalty = Number(row.penaltyInput)
    if (!Number.isFinite(penalty) || penalty < 0 || penalty > 100) {
      return `The penalty for Form ${row.stage_no} must be between 0 and 100%.`
    }
    if (row.deadlineInput && row.hardDeadlineInput) {
      const softIso = wibInputToIso(row.deadlineInput)
      const hardIso = wibInputToIso(row.hardDeadlineInput)
      if (new Date(hardIso) < new Date(softIso)) {
        return `The hard deadline for Form ${row.stage_no} cannot be earlier than its soft deadline.`
      }
    }
    return null
  }

  function formPayload(row) {
    return {
      name: row.name.trim(),
      description: row.description,
      form_fields: row.formFields,
      deadline: row.deadlineInput ? wibInputToIso(row.deadlineInput) : null,
      hard_deadline: row.hardDeadlineInput
        ? wibInputToIso(row.hardDeadlineInput)
        : null,
      is_active: row.isActive,
      late_penalty_percent: Number(row.penaltyInput),
      required_documents: row.requiredDocuments,
    }
  }

  async function saveForm(index) {
    const row = rows[index]
    const validationError = validateRow(row)
    if (validationError) {
      setRowErrors((previous) => ({
        ...previous,
        [row.stage_no]: new Error(validationError),
      }))
      return
    }

    setSavingStageNo(row.stage_no)
    setRowErrors((previous) => ({ ...previous, [row.stage_no]: null }))
    setRowMessages((previous) => ({ ...previous, [row.stage_no]: null }))
    try {
      const isExisting = Boolean(savedRows[row.stage_no])
      const result = await adminRequest(
        isExisting
          ? `/admin/periods/${period.id}/forms/${row.stage_id}`
          : `/admin/periods/${period.id}/forms`,
        {
          method: isExisting ? 'PATCH' : 'POST',
          body: {
            ...formPayload(row),
            ...(!isExisting ? { stage_no: row.stage_no } : {}),
          },
        },
      )
      const saved = toEditableStageRow(result.data)
      setSavedRows((previous) => ({ ...previous, [saved.stage_no]: saved }))
      setRows((previous) =>
        previous.map((item) =>
          item.stage_no === saved.stage_no
            ? JSON.stringify(item) === JSON.stringify(row)
              ? saved
              : { ...item, stage_id: saved.stage_id }
            : item,
        ),
      )
      setRowMessages((previous) => ({
        ...previous,
        [saved.stage_no]: `Form ${saved.stage_no} saved.`,
      }))
    } catch (failure) {
      setRowErrors((previous) => ({
        ...previous,
        [row.stage_no]: failure,
      }))
    } finally {
      setSavingStageNo(null)
    }
  }

  async function confirmDeleteForm(index) {
    const row = rows[index]
    const saved = savedRows[row.stage_no]
    if (!saved) {
      removeForm(index)
      setDeleteConfirmationStageNo(null)
      return
    }

    setDeletingStageNo(row.stage_no)
    setRowErrors((previous) => ({ ...previous, [row.stage_no]: null }))
    try {
      await adminRequest(
        `/admin/periods/${period.id}/forms/${saved.stage_id}`,
        { method: 'DELETE' },
      )
      removeForm(index)
      setSavedRows((previous) => {
        const next = { ...previous }
        delete next[row.stage_no]
        return next
      })
      setDeleteConfirmationStageNo(null)
    } catch (failure) {
      setRowErrors((previous) => ({
        ...previous,
        [row.stage_no]: failure,
      }))
    } finally {
      setDeletingStageNo(null)
    }
  }

  function addInputField(index) {
    const suffix =
      globalThis.crypto?.randomUUID?.().replace(/-/g, '') ||
      `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
    const newField = {
      key: `custom_${suffix}`,
      label: 'New field',
      type: 'short_text',
      required: false,
      placeholder: '',
      options: [],
    }
    setRows((previous) =>
      previous.map((row, idx) =>
        idx === index
          ? { ...row, formFields: [...row.formFields, newField] }
          : row,
      ),
    )
  }

  function updateInputField(index, fieldKey, property, value) {
    setRows((previous) =>
      previous.map((row, idx) =>
        idx === index
          ? {
              ...row,
              formFields: row.formFields.map((field) =>
                field.key === fieldKey
                  ? { ...field, [property]: value }
                  : field,
              ),
            }
          : row,
      ),
    )
  }

  function removeInputField(index, fieldKey) {
    setRows((previous) =>
      previous.map((row, idx) =>
        idx === index
          ? {
              ...row,
              formFields: row.formFields.filter(
                (field) => field.key !== fieldKey,
              ),
            }
          : row,
      ),
    )
  }

  function copyFromPeriod(sourcePeriodId) {
    if (!sourcePeriodId) return
    const source = allPeriods.find((item) => item.id === sourcePeriodId)
    if (!source?.stages?.length) return
    const copiedRows = source.stages.map(toEditableStageRow)
    setRows((previous) => {
      const currentByStage = new Map(
        previous.map((row) => [row.stage_no, row]),
      )
      const copiedStageNos = new Set(
        copiedRows.map((row) => row.stage_no),
      )
      return [
        ...copiedRows.map((row) => ({
          ...row,
          stage_id: currentByStage.get(row.stage_no)?.stage_id || null,
        })),
        ...previous.filter((row) => !copiedStageNos.has(row.stage_no)),
      ]
    })
  }

  return (
    <section
      className="admin-period-forms-page"
      aria-labelledby="manage-forms-title"
    >
      <div className="admin-section-heading">
        <div>
          <h2 id="manage-forms-title">
            Manage Forms — {period.academic_year}
          </h2>
          <p>Configure student-facing content and requirements by form.</p>
        </div>
        <button type="button" disabled={isBusy} onClick={onClose}>
          Back to periods
        </button>
      </div>
      <div className="admin-form">
        <p className="admin-help">
          Save each form separately. Changes only affect{' '}
          <strong>{period.academic_year}</strong>.
        </p>

        <div className="admin-label-row">
          {otherPeriods.length > 0 ? (
            <div style={{ flex: 1 }}>
              <label htmlFor="copy-period-source">
                Copy configuration from another academic year
              </label>
              <select
                id="copy-period-source"
                defaultValue=""
                disabled={isBusy}
                onChange={(event) => {
                  copyFromPeriod(event.target.value)
                  event.target.value = ''
                }}
              >
                <option value="">Select a source period (optional)…</option>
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
            disabled={nextStageNo > 20 || isBusy}
            onClick={addForm}
          >
            + Add Form {nextStageNo}
          </button>
        </div>

        <div className="admin-criteria-list">
          {rows.map((row, index) => (
            <details key={row.stage_no} className="admin-criterion-card">
              <summary className="admin-form-summary">
                <strong>{formatStageName(row)}</strong>
              </summary>
              <form
                className="admin-criterion-content"
                onSubmit={(event) => {
                  event.preventDefault()
                  saveForm(index)
                }}
              >
                <Notice
                  error={rowErrors[row.stage_no]}
                  message={rowMessages[row.stage_no]}
                />
              <div className="admin-label-row">
                <div className="admin-row-actions">
                  {(row.deadlineInput || row.hardDeadlineInput) && (
                    <button
                      type="button"
                      className="admin-link-button"
                      onClick={() => clearStageDeadlines(index)}
                    >
                      Clear deadlines
                    </button>
                  )}
                </div>
              </div>

              <div className="admin-form-grid">
                <div>
                  <label htmlFor={`pf-name-${row.stage_no}`}>Form title</label>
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
                    Penalty (%)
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
                <label htmlFor={`pf-description-${row.stage_no}`}>
                  Student-facing description
                </label>
                <textarea
                  id={`pf-description-${row.stage_no}`}
                  rows={2}
                  maxLength={5000}
                  value={row.description}
                  onChange={(event) =>
                    updateRow(index, 'description', event.target.value)
                  }
                />
              </div>

              <fieldset className="admin-dynamic-fields">
                <legend>Student input fields</legend>
                <p className="admin-help">
                  Removed fields disappear from the student form; previously
                  saved responses are retained.
                </p>
                {row.formFields.map((field) => {
                  const fieldId = `pf-${row.stage_no}-${field.key}`
                  return (
                    <div className="admin-dynamic-field" key={field.key}>
                      <div className="admin-form-grid">
                        <div>
                          <label htmlFor={`${fieldId}-label`}>Field label</label>
                          <input
                            id={`${fieldId}-label`}
                            type="text"
                            maxLength={150}
                            required
                            value={field.label}
                            onChange={(event) =>
                              updateInputField(
                                index,
                                field.key,
                                'label',
                                event.target.value,
                              )
                            }
                          />
                        </div>
                        <div>
                          <label htmlFor={`${fieldId}-type`}>Input type</label>
                          <select
                            id={`${fieldId}-type`}
                            value={field.type}
                            onChange={(event) => {
                              const type = event.target.value
                              updateInputField(
                                index,
                                field.key,
                                'type',
                                type,
                              )
                              updateInputField(
                                index,
                                field.key,
                                'options',
                                type === 'multiple_choice'
                                  ? ['Option 1', 'Option 2']
                                  : [],
                              )
                            }}
                          >
                            {FORM_FIELD_TYPES.map(([value, label]) => (
                              <option key={value} value={value}>
                                {label}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label htmlFor={`${fieldId}-placeholder`}>
                            Placeholder
                          </label>
                          <input
                            id={`${fieldId}-placeholder`}
                            type="text"
                            maxLength={500}
                            value={field.placeholder || ''}
                            onChange={(event) =>
                              updateInputField(
                                index,
                                field.key,
                                'placeholder',
                                event.target.value,
                              )
                            }
                          />
                        </div>
                        <label className="admin-checkbox">
                          <input
                            type="checkbox"
                            checked={field.required}
                            onChange={(event) =>
                              updateInputField(
                                index,
                                field.key,
                                'required',
                                event.target.checked,
                              )
                            }
                          />
                          Required before submission
                        </label>
                      </div>
                      {field.type === 'multiple_choice' && (
                        <div>
                          <label htmlFor={`${fieldId}-options`}>
                            Options (one per line)
                          </label>
                          <textarea
                            id={`${fieldId}-options`}
                            rows={2}
                            value={(field.options || []).join('\n')}
                            onChange={(event) =>
                              updateInputField(
                                index,
                                field.key,
                                'options',
                                event.target.value
                                  .split('\n')
                                  .map((option) => option.trim())
                                  .filter(Boolean),
                              )
                            }
                          />
                        </div>
                      )}
                      <div className="admin-dynamic-field-actions">
                        <code>{field.key}</code>
                        <button
                          type="button"
                          className="admin-danger"
                          onClick={() => removeInputField(index, field.key)}
                        >
                          Remove input
                        </button>
                      </div>
                    </div>
                  )
                })}
                <button
                  type="button"
                  onClick={() => addInputField(index)}
                >
                  + Add input
                </button>
              </fieldset>

              <div className="admin-form-grid">
                <div>
                  <label htmlFor={`pf-deadline-${row.stage_no}`}>
                    Soft deadline (WIB)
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
                    Submissions after this deadline are allowed but incur a late penalty.
                  </p>
                </div>
                <div>
                  <label htmlFor={`pf-hard-deadline-${row.stage_no}`}>
                    Hard deadline / Upload cutoff (WIB)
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
                    Defaults to 7 days after the soft deadline. Uploads close
                    after this time.
                  </p>
                </div>
              </div>

              <fieldset className="admin-format-fieldset">
                <div className="admin-label-row">
                  <legend>
                    Required documents ({row.requiredDocuments.length} selected)
                  </legend>
                  <div className="admin-doc-presets">
                    <button
                      type="button"
                      className="admin-link-button"
                      onClick={() => setDocPreset(index, ['form_pdf'])}
                    >
                      Generic PDF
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
                      10 Final Documents
                    </button>
                    <button
                      type="button"
                      className="admin-link-button"
                      onClick={() => setDocPreset(index, [])}
                    >
                      Clear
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
                    Each team member must upload their own Individual Report.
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
                Form is active (visible to students)
              </label>
                <div className="admin-form-save-actions">
                  <button
                    className="admin-primary"
                    type="submit"
                    disabled={
                      isBusy ||
                      !hasUnsavedChanges(row) ||
                      deleteConfirmationStageNo === row.stage_no
                    }
                  >
                    {savingStageNo === row.stage_no
                      ? 'Saving…'
                      : `Save Form ${row.stage_no}`}
                  </button>
                  <button
                    type="button"
                    disabled={isBusy || !hasUnsavedChanges(row)}
                    onClick={() => cancelRow(index)}
                  >
                    Cancel
                  </button>
                  {rows.length > 1 &&
                    (deleteConfirmationStageNo === row.stage_no ? (
                      <div className="admin-form-delete-confirm">
                        <span>
                          Delete this form and discard unsaved changes?
                        </span>
                        <button
                          className="admin-danger"
                          type="button"
                          disabled={isBusy}
                          onClick={() => confirmDeleteForm(index)}
                        >
                          {deletingStageNo === row.stage_no
                            ? 'Deleting…'
                            : 'Confirm delete'}
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => setDeleteConfirmationStageNo(null)}
                        >
                          Keep form
                        </button>
                      </div>
                    ) : (
                      <button
                        className="admin-danger"
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          setDeleteConfirmationStageNo(row.stage_no)
                        }
                      >
                        Delete Form
                      </button>
                    ))}
                </div>
              </form>
            </details>
          ))}
        </div>
      </div>
    </section>
  )
}

export default function PeriodsPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const result = useApiResource('/admin/period-form-deadlines')
  const [editor, setEditor] = useState(null)
  const [removing, setRemoving] = useState(null)
  const [message, setMessage] = useState(location.state?.message || '')

  function saved(text) {
    setEditor(null)
    setRemoving(null)
    setMessage(text)
    result.reload()
  }

  async function activate(period) {
    setMessage('')
    try {
      await adminRequest(`/admin/periods/${period.id}/activate`, {
        method: 'POST',
      })
      saved(`${period.academic_year} is now the active period.`)
    } catch (failure) {
      setMessage(failure.message)
    }
  }

  return (
    <section aria-labelledby="periods-title">
      <div className="admin-section-heading">
        <div>
          <h2 id="periods-title">Academic Years &amp; Form Management</h2>
          <p>
            Manage academic periods, add forms (including Form 6), and
            configure form titles, required documents, and deadlines separately
            for each period.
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
          Add period
        </button>
      </div>

      <Notice message={message} />
      <ResourceState resource={result} />

      {result.payload && (
        <div
          className="admin-table-wrap"
          tabIndex={0}
          role="region"
          aria-label="Academic years and form configurations"
        >
          <table className="admin-table admin-periods-table">
            <thead>
              <tr>
                <th>ID</th>
                <th>Academic Year</th>
                <th>Form</th>
                <th>Deadlines (WIB)</th>
                <th>Penalty</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {!result.payload.data.length && <EmptyRow columns={6} />}
              {result.payload.data.flatMap((period) => {
                const stages = period.stages?.length ? period.stages : [null]
                return stages.map((stage, index) => (
                  <tr key={`${period.id}-${stage?.stage_no ?? 'empty'}`}>
                    {index === 0 && (
                      <>
                        <td className="admin-id" rowSpan={stages.length}>
                          {period.id}
                        </td>
                        <td rowSpan={stages.length}>
                          <strong>{period.academic_year}</strong>
                          {period.is_active && (
                            <span className="admin-cell-secondary">
                              Active period
                            </span>
                          )}
                          <span className="admin-cell-secondary">
                            {period.stages?.length || 0}{' '}
                            {period.stages?.length === 1 ? 'Form' : 'Forms'}
                          </span>
                        </td>
                      </>
                    )}
                    <td colSpan={2}>
                      {stage ? (
                        <div className="admin-period-deadline-card">
                          <div className="admin-period-card-heading">
                            <strong>{formatStageName(stage)}</strong>
                            {!stage.is_active && (
                              <span className="admin-period-stage-inactive">
                                Inactive
                              </span>
                            )}
                          </div>
                          <div className="admin-period-card-deadlines">
                            <div>
                              <span>Soft:</span>
                              <strong>
                                {stage.deadline
                                  ? formatWibDate(stage.deadline)
                                  : 'Not set'}
                              </strong>
                            </div>
                            <div>
                              <span>Hard:</span>
                              <strong>
                                {stage.hard_deadline
                                  ? formatWibDate(stage.hard_deadline)
                                  : 'Not set'}
                              </strong>
                            </div>
                          </div>
                        </div>
                      ) : (
                        <span className="admin-cell-secondary">
                          No forms or deadlines configured.
                        </span>
                      )}
                    </td>
                    <td className="admin-period-penalty">
                      {stage ? (
                        <strong>{stage.late_penalty_percent}%</strong>
                      ) : (
                        <span className="admin-cell-secondary">
                          Not configured
                        </span>
                      )}
                    </td>
                    {index === 0 && (
                      <td rowSpan={stages.length}>
                        <div className="admin-row-actions">
                          {!period.is_active && (
                            <button
                              type="button"
                              className="admin-primary"
                              onClick={() => activate(period)}
                            >
                              Set active
                            </button>
                          )}
                          <button
                            type="button"
                            className="admin-primary"
                            onClick={() => {
                              navigate(`/admin/periods/${period.id}/forms`)
                            }}
                          >
                            Manage Forms
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setMessage('')
                              setEditor(period)
                            }}
                          >
                            Rename
                          </button>
                          <button
                            type="button"
                            className="admin-danger"
                            onClick={() => {
                              setMessage('')
                              setRemoving(period)
                            }}
                          >
                            Delete
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))
              })}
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

    </section>
  )
}

export function PeriodFormsPage() {
  const { periodId } = useParams()
  const navigate = useNavigate()
  const result = useApiResource('/admin/period-form-deadlines')

  if (!result.payload) return <ResourceState resource={result} />

  const periods = result.payload.data
  const period = periods.find((item) => String(item.id) === periodId)
  if (!period) {
    return (
      <section className="admin-period-forms-page">
        <div className="admin-section-heading">
          <div>
            <h2>Academic period not found</h2>
          </div>
          <button type="button" onClick={() => navigate('/admin/periods')}>
            Back to periods
          </button>
        </div>
      </section>
    )
  }

  return (
    <PeriodFormsEditor
      period={period}
      allPeriods={periods}
      docTypes={result.payload.document_types || DEFAULT_DOCUMENT_TYPES}
      onClose={() => navigate('/admin/periods')}
    />
  )
}
