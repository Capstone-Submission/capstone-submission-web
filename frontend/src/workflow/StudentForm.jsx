import { useState } from 'react'
import { Link, useOutletContext, useParams } from 'react-router-dom'
import { apiBlob, apiRequest } from '../api.js'
import { formatWibDate } from '../admin/wib.js'
import { Deadline, Feedback, StageActivity, Status } from './components.jsx'
import {
  documentLabels,
  lockedMessage,
  stageDescriptions,
  stageTitles,
} from './labels.js'
import DocumentList from './DocumentList.jsx'

function emptyFieldValue(type) {
  if (type === 'checkbox') return false
  if (type === 'multiple_choice') return []
  return ''
}

function isFieldEmpty(value) {
  return (
    value == null ||
    value === '' ||
    value === false ||
    (Array.isArray(value) && value.length === 0)
  )
}

function StudentFormField({ field, value, onChange }) {
  const fieldId = `student-field-${field.key}`
  if (field.type === 'checkbox') {
    return (
      <label className="wf-form-checkbox" htmlFor={fieldId}>
        <input
          id={fieldId}
          type="checkbox"
          checked={Boolean(value)}
          onChange={(event) => onChange(event.target.checked)}
        />
        <span>
          {field.label}
          {field.required ? ' *' : ''}
        </span>
      </label>
    )
  }
  if (field.type === 'multiple_choice') {
    const selected = Array.isArray(value) ? value : []
    return (
      <fieldset className="wf-choice-field">
        <legend>
          {field.label}
          {field.required ? ' *' : ''}
        </legend>
        {(field.options || []).map((option, index) => {
          const optionId = `${fieldId}-${index}`
          return (
            <label key={option} htmlFor={optionId}>
              <input
                id={optionId}
                type="checkbox"
                checked={selected.includes(option)}
                onChange={(event) =>
                  onChange(
                    event.target.checked
                      ? [...selected, option]
                      : selected.filter((item) => item !== option),
                  )
                }
              />
              {option}
            </label>
          )
        })}
      </fieldset>
    )
  }

  const label = `${field.label}${field.required ? ' *' : ''}`
  if (field.type === 'long_text') {
    return (
      <label htmlFor={fieldId}>
        {label}
        <textarea
          id={fieldId}
          rows={5}
          maxLength={5000}
          value={value ?? ''}
          placeholder={field.placeholder || ''}
          onChange={(event) => onChange(event.target.value)}
        />
      </label>
    )
  }
  return (
    <label htmlFor={fieldId}>
      {label}
      <input
        id={fieldId}
        type={
          field.type === 'url'
            ? 'url'
            : field.type === 'number'
              ? 'number'
              : field.type === 'date'
                ? 'date'
                : 'text'
        }
        maxLength={field.type === 'url' ? 500 : 150}
        step={field.type === 'number' ? 'any' : undefined}
        value={value ?? ''}
        placeholder={field.placeholder || ''}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  )
}

function FormEditor({ project, workflow, stage, reload }) {
  const isLeader = project.my_membership.is_leader
  const description =
    stage.description ??
    stageDescriptions[stage.stage_no] ??
    'Complete the documents configured for this period.'
  const fields = stage.form_fields || []
  const initialValues = Object.fromEntries(
    fields.map((field) => [
      field.key,
      stage.data?.[field.key] ??
        project[field.key] ??
        emptyFieldValue(field.type),
    ]),
  )
  const [values, setValues] = useState(initialValues)
  const [note, setNote] = useState('')
  const [error, setError] = useState(null)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [templateBusy, setTemplateBusy] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const missingRequiredFields = fields.filter(
    (field) => field.required && isFieldEmpty(values[field.key]),
  )
  const usedBytes = workflow.stages
    .flatMap((item) => item.documents)
    .reduce((sum, doc) => sum + Number(doc.size_bytes || 0), 0)
  const dirty = fields.some(
    (field) =>
      JSON.stringify(values[field.key]) !==
      JSON.stringify(initialValues[field.key]),
  )

  // Every reason the leader cannot submit right now. Shown in red so the
  // student sees exactly what is missing.
  const documentLabelFor = (item) =>
    workflow.upload_limits?.document_limits?.[item.doc_type]?.label ||
    documentLabels[item.doc_type] ||
    `Form ${stage.stage_no} PDF`
  const submitBlockers = []
  const canBeSubmitted = stage.status !== 'submitted' && stage.status !== 'approved'
  if (canBeSubmitted) {
    if (!isLeader) {
      submitBlockers.push('Only the group leader can edit or submit group forms.')
    }
    if (stage.locked) submitBlockers.push(lockedMessage(stage))
    if (stage.past_hard_deadline) {
      submitBlockers.push(
        'The hard deadline has passed. Uploads and submissions are closed.',
      )
    }
    if (!stage.locked) {
      for (const item of stage.checklist.items.filter((entry) => !entry.complete)) {
        submitBlockers.push(
          `Missing document: ${documentLabelFor(item)}${item.member_name ? ` (${item.member_name})` : ''}.`,
        )
      }
      for (const field of missingRequiredFields) {
        submitBlockers.push(`${field.label} is required.`)
      }
      if (dirty) {
        submitBlockers.push('Save the draft before uploading or submitting this form.')
      }
    }
  }

  function updateField(key, value) {
    setValues((previous) => ({ ...previous, [key]: value }))
  }

  async function save(event) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await apiRequest(`/student/stages/${stage.stage_no}`, {
        method: 'PUT',
        body: { data: values },
      })
      setMessage('Draft saved.')
      reload()
    } catch (failure) {
      setError(failure)
    } finally {
      setBusy(false)
    }
  }
  async function submit(event) {
    event.preventDefault()
    if (missingRequiredFields.length) {
      setError(
        new Error(
          `Complete required fields: ${missingRequiredFields.map((field) => field.label).join(', ')}.`,
        ),
      )
      return
    }
    setBusy(true)
    setError(null)
    try {
      await apiRequest(`/student/stages/${stage.stage_no}/submit`, {
        method: 'POST',
        body: { note },
      })
      reload()
    } catch (failure) {
      setError(failure)
    } finally {
      setBusy(false)
    }
  }

  async function downloadTemplate() {
    setTemplateBusy(true)
    setError(null)
    try {
      const blob = await apiBlob(`/student/stages/${stage.stage_no}/template`)
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = `FORM ${stage.stage_no}.docx`
      document.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
      setMessage(`Form ${stage.stage_no} template downloaded.`)
    } catch (failure) {
      setError(failure)
    } finally {
      setTemplateBusy(false)
    }
  }

  return (
    <>
      <title>{`Form ${stage.stage_no} | President University`}</title>
      <Link className="wf-back" to="/student">
        Back to dashboard
      </Link>
      <header className="wf-heading">
        <p className="wf-eyebrow">
          {project.team_name || 'Capstone submission'}
        </p>
        <div className="wf-title-row">
          <h1>
            Form {stage.stage_no} ·{' '}
            {stage.name || stageTitles[stage.stage_no] || `Form ${stage.stage_no}`}
          </h1>
          <Status value={stage.status} />
        </div>
        {description && <p>{description}</p>}
      </header>
      <Feedback error={error} message={message} />
      {stage.locked && (
        <div className="wf-feedback is-error" role="alert">
          <p>{lockedMessage(stage)}</p>
        </div>
      )}
      {stage.past_hard_deadline &&
        !stage.locked &&
        stage.status !== 'approved' &&
        stage.status !== 'submitted' && (
          <div className="wf-feedback is-error" role="alert">
            <p>
              The hard deadline has passed ({formatWibDate(stage.hard_deadline)}
              ). Document uploads and form submissions are closed. Contact an
              Admin if a deadline extension is needed.
            </p>
          </div>
        )}
      <section className="wf-panel wf-template-panel">
        <div className="wf-title-row">
          <h2>
            {stage.stage_no <= 5
              ? `Form ${stage.stage_no} template`
              : 'Form requirements'}
          </h2>
          {stage.stage_no <= 5 && (
            <button
              className="wf-button wf-primary"
              type="button"
              onClick={downloadTemplate}
              disabled={templateBusy}
            >
              {templateBusy ? 'Downloading…' : 'Download DOCX template'}
            </button>
          )}
        </div>
        {description && <p>{description}</p>}
        <p className="wf-muted">
          Complete the template offline, save or export it as a PDF, then upload
          it in the document section below.
          {stage.stage_no === 5 &&
            ' Make sure every configured Form 5 document is also complete.'}
          {stage.stage_no === 6 &&
            ' Upload the Group Report and Individual Reports shown in the checklist.'}
        </p>
      </section>
      <div className="wf-form-grid">
        <div className="wf-main-column">
          <section className="wf-panel">
            <h2>Form details</h2>
            <form className="wf-form" onSubmit={save}>
              <fieldset disabled={!stage.can_edit || busy}>
                <legend className="sr-only">Draft Form {stage.stage_no}</legend>
                {fields.map((field) => (
                  <StudentFormField
                    key={field.key}
                    field={field}
                    value={values[field.key] ?? emptyFieldValue(field.type)}
                    onChange={(value) => updateField(field.key, value)}
                  />
                ))}
                {!fields.length && (
                  <p className="wf-muted">
                    No input fields are configured for this form.
                  </p>
                )}
              </fieldset>
              {stage.can_edit && (
                <div className="wf-actions">
                  <button
                    className="wf-button wf-primary"
                    type="submit"
                    disabled={busy || !dirty}
                  >
                    {busy ? 'Saving…' : 'Save draft'}
                  </button>
                  {dirty && (
                    <span className="wf-muted">
                      You have unsaved changes.
                    </span>
                  )}
                </div>
              )}
            </form>
          </section>
          <DocumentList
            stage={{ ...stage, my_member_id: project.my_membership.member_id }}
            limits={workflow.upload_limits}
            usedBytes={usedBytes}
            canEdit={
              Boolean(stage.can_upload ?? stage.can_edit) && !busy && !dirty
            }
            isLeader={isLeader}
            canUploadOwnReport={
              !isLeader &&
              stage.required_documents?.includes('individual_report') &&
              !stage.locked &&
              stage.status !== 'approved' &&
              !stage.past_hard_deadline &&
              !busy &&
              !dirty
            }
            onUploaded={reload}
          />
          <StageActivity stage={stage} />
        </div>
        <aside>
          <section className="wf-panel">
            <h2>Submission</h2>
            <Deadline stage={stage} />
            <p className="wf-muted">
              {stage.checklist.completed_count}/{stage.checklist.required_count}{' '}
              required documents complete.
            </p>
            {submitBlockers.length > 0 && (
              <div className="wf-feedback is-error wf-submit-blockers" role="alert">
                <p>
                  <strong>This form cannot be submitted yet:</strong>
                </p>
                <ul className="wf-missing">
                  {submitBlockers.map((reason) => (
                    <li key={reason}>{reason}</li>
                  ))}
                </ul>
              </div>
            )}
            {stage.status === 'submitted' ? (
              <p>This form was submitted and is awaiting an Advisor decision.</p>
            ) : stage.status === 'approved' ? (
              <p>This form is approved. Documents remain available to view.</p>
            ) : null}
            {project.my_membership.is_leader && stage.can_submit && (
              <>
                {!confirming ? (
                  <button
                    className="wf-button wf-primary"
                    type="button"
                    disabled={
                      !stage.checklist.complete ||
                      missingRequiredFields.length > 0 ||
                      dirty ||
                      busy
                    }
                    onClick={() => setConfirming(true)}
                  >
                    Submit to Advisor
                  </button>
                ) : (
                  <form className="wf-form wf-confirm" onSubmit={submit}>
                    <p>
                      Submit Form {stage.stage_no} for review
                      {stage.penalty.projected
                        ? ` with a ${stage.penalty.percent}% penalty`
                        : ''}
                      ?
                    </p>
                    <label>
                      Note for Advisor (optional)
                      <textarea
                        rows={3}
                        maxLength={2000}
                        value={note}
                        onChange={(event) => setNote(event.target.value)}
                      />
                    </label>
                    <div className="wf-actions">
                      <button
                        className="wf-button wf-primary"
                        disabled={busy}
                        type="submit"
                      >
                        {busy ? 'Submitting…' : 'Confirm submission'}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => setConfirming(false)}
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                )}
              </>
            )}
          </section>
          <section className="wf-panel">
            <h2>Statement letter</h2>
            <p>
              Create a PDF with project and member details, then print it for
              signatures.
            </p>
          <Link to="/student/statement-letter">Open statement generator</Link>
          </section>
        </aside>
      </div>
    </>
  )
}

export default function StudentForm() {
  const context = useOutletContext()
  const { stageNo } = useParams()
  const stage = context.workflow.stages.find(
    (item) => String(item.stage_no) === stageNo,
  )
  if (!stage)
    return (
      <section>
        <h1>Form not found</h1>
        <Link to="/student">Back to dashboard</Link>
      </section>
    )
  return <FormEditor key={stage.stage_no} {...context} stage={stage} />
}
