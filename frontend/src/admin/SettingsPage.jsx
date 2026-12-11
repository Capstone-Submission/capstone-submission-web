import { useState } from 'react'
import { adminRequest, formatDate } from './api.js'
import useApiResource from '../useApiResource.js'
import {
  EmptyRow,
  FormActions,
  Modal,
  Notice,
  ResourceState,
} from './components.jsx'

const ALL_EXTENSIONS = ['pdf', 'jpg', 'png', 'pptx']

const documentNames = {
  individual_report: 'Individual Report',
  group_report: 'Group Report',
  defense_clearance: 'Defense Clearance',
  turnitin_result: 'Turnitin Result',
  validated_consultation_sheet: 'Validated Consultation Sheet',
  chatgpt_zero_result: 'ChatGPT Zero Result',
  ppt_defense: 'PPT Defense',
  poster: 'Poster',
  installation_guide: 'Installation Guide',
  user_guide_manual: 'User Guide Manual',
}

function TotalLimitModal({ currentTotal, documentLimits, onClose, onSaved }) {
  const minRequired = Math.max(
    1,
    ...Object.values(documentLimits).map((limit) => Number(limit.max_mb) || 1),
  )
  const [totalInput, setTotalInput] = useState(String(currentTotal))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  async function submit(event) {
    event.preventDefault()
    const parsed = Number(totalInput)
    if (!Number.isInteger(parsed) || parsed < minRequired || parsed > 10240) {
      setError(
        new Error(
          `Enter a whole number between ${minRequired} and 10,240 MB.`,
        ),
      )
      return
    }
    if (parsed === currentTotal) {
      onClose()
      return
    }
    setBusy(true)
    setError(null)
    try {
      const result = await adminRequest('/admin/settings', {
        method: 'PATCH',
        body: { total_project_mb: parsed },
      })
      onSaved(result.data, 'Total file size per project updated.')
    } catch (failure) {
      setError(failure)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      title="Change total file size per project"
      busy={busy}
      onClose={onClose}
    >
      <form className="admin-form" onSubmit={submit}>
        <Notice error={error} />
        <div>
          <label htmlFor="modal-total-limit">Total limit per project (MB)</label>
          <div className="admin-unit-input">
            <input
              id="modal-total-limit"
              type="number"
              min={minRequired}
              max={10240}
              required
              value={totalInput}
              onChange={(event) => {
                setError(null)
                setTotalInput(event.target.value)
              }}
            />
            <span>MB</span>
          </div>
          <p className="admin-help">
            Minimum: {minRequired} MB (based on the largest document limit).
          </p>
        </div>
        <FormActions busy={busy} onCancel={onClose} />
      </form>
    </Modal>
  )
}

function MaxPdfsModal({ currentMax, onClose, onSaved }) {
  const [maxInput, setMaxInput] = useState(String(currentMax ?? 3))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  async function submit(event) {
    event.preventDefault()
    const parsed = Number(maxInput)
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 20) {
      setError(new Error('Enter a whole number between 1 and 20 PDFs per form.'))
      return
    }
    if (parsed === currentMax) {
      onClose()
      return
    }
    setBusy(true)
    setError(null)
    try {
      const result = await adminRequest('/admin/settings', {
        method: 'PATCH',
        body: { max_pdfs_per_form: parsed },
      })
      onSaved(result.data, 'PDF limit per form updated.')
    } catch (failure) {
      setError(failure)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal title="Change PDF limit per form" busy={busy} onClose={onClose}>
      <form className="admin-form" onSubmit={submit}>
        <Notice error={error} />
        <div>
          <label htmlFor="modal-max-pdfs">Maximum PDFs per form</label>
          <div className="admin-unit-input">
            <input
              id="modal-max-pdfs"
              type="number"
              min={1}
              max={20}
              required
              value={maxInput}
              onChange={(event) => {
                setError(null)
                setMaxInput(event.target.value)
              }}
            />
            <span>PDF</span>
          </div>
          <p className="admin-help">The system default is 3 PDFs per form.</p>
        </div>
        <FormActions busy={busy} onCancel={onClose} />
      </form>
    </Modal>
  )
}

function ReshufflePolicyModal({ settings, onClose, onSaved }) {
  const [maxRequests, setMaxRequests] = useState(
    String(settings.reshuffle_max_requests ?? 1),
  )
  const [maxStageNo, setMaxStageNo] = useState(
    String(settings.reshuffle_max_stage_no ?? 2),
  )
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  async function submit(event) {
    event.preventDefault()
    const parsedMax = Number(maxRequests)
    const parsedStage = Number(maxStageNo)
    if (!Number.isInteger(parsedMax) || parsedMax < 0 || parsedMax > 100) {
      setError(
        new Error('Enter a whole number between 0 and 100 reshuffle requests.'),
      )
      return
    }
    if (!Number.isInteger(parsedStage) || parsedStage < 1 || parsedStage > 20) {
      setError(
        new Error('Enter a form number between 1 and 20.'),
      )
      return
    }
    setBusy(true)
    setError(null)
    try {
      const result = await adminRequest('/admin/settings', {
        method: 'PATCH',
        body: {
          reshuffle_max_requests: parsedMax,
          reshuffle_max_stage_no: parsedStage,
        },
      })
      onSaved(result.data, 'Leader reshuffle policy updated.')
    } catch (failure) {
      setError(failure)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal title="Edit leader reshuffle rules" busy={busy} onClose={onClose}>
      <form className="admin-form" onSubmit={submit}>
        <Notice error={error} />
        <div>
          <label htmlFor="modal-reshuffle-max">
            Max approved reshuffles per group
          </label>
          <div className="admin-unit-input">
            <input
              id="modal-reshuffle-max"
              type="number"
              min={0}
              max={100}
              required
              value={maxRequests}
              onChange={(event) => {
                setError(null)
                setMaxRequests(event.target.value)
              }}
            />
            <span>times</span>
          </div>
          <p className="admin-help">
            Default is 1. Set to 0 to disable student leader reshuffle requests.
          </p>
        </div>
        <div>
          <label htmlFor="modal-reshuffle-stage">
            Last form allowing reshuffle requests
          </label>
          <div className="admin-unit-input">
            <input
              id="modal-reshuffle-stage"
              type="number"
              min={1}
              max={20}
              required
              value={maxStageNo}
              onChange={(event) => {
                setError(null)
                setMaxStageNo(event.target.value)
              }}
            />
            <span>Form</span>
          </div>
          <p className="admin-help">
            Default is Form 2 (groups on Form 3 or later cannot request a reshuffle).
          </p>
        </div>
        <FormActions busy={busy} onCancel={onClose} />
      </form>
    </Modal>
  )
}

function StatementLetterGateModal({ settings, onClose, onSaved }) {
  const [maxStageNo, setMaxStageNo] = useState(
    String(settings.statement_letter_max_stage_no ?? 2),
  )
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  async function submit(event) {
    event.preventDefault()
    const parsed = Number(maxStageNo)
    if (!Number.isInteger(parsed) || parsed < 0 || parsed > 20) {
      setError(new Error('Enter a whole number between 0 and 20.'))
      return
    }
    setBusy(true)
    setError(null)
    try {
      const result = await adminRequest('/admin/settings', {
        method: 'PATCH',
        body: { statement_letter_max_stage_no: parsed },
      })
      onSaved(result.data, 'Statement letter gate updated.')
    } catch (failure) {
      setError(failure)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal title="Edit statement letter gate" busy={busy} onClose={onClose}>
      <form className="admin-form" onSubmit={submit}>
        <Notice error={error} />
        <div>
          <label htmlFor="modal-statement-gate-stage">
            Last form open before the statement letter is approved
          </label>
          <div className="admin-unit-input">
            <input
              id="modal-statement-gate-stage"
              type="number"
              min={0}
              max={20}
              required
              value={maxStageNo}
              onChange={(event) => {
                setError(null)
                setMaxStageNo(event.target.value)
              }}
            />
            <span>Form</span>
          </div>
          <p className="admin-help">
            Default is Form 2: groups can prepare and upload Form 1-2 freely,
            but Form 3 and later stay locked until the Advisor approves the
            statement letter. Set to 0 to lock every form, or 20 to disable the
            gate. Forms already submitted are not affected.
          </p>
        </div>
        <FormActions busy={busy} onCancel={onClose} />
      </form>
    </Modal>
  )
}

function slugifyDocKey(label) {
  return String(label || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 100)
}

function CreateDocumentLimitModal({ totalProjectMb, onClose, onSaved }) {
  const [labelInput, setLabelInput] = useState('')
  const [keyInput, setKeyInput] = useState('')
  const [keyTouched, setKeyTouched] = useState(false)
  const [maxMbInput, setMaxMbInput] = useState(String(Math.min(10, totalProjectMb)))
  const [extensions, setExtensions] = useState(['pdf'])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  function handleLabelChange(value) {
    setError(null)
    setLabelInput(value)
    if (!keyTouched) {
      setKeyInput(slugifyDocKey(value))
    }
  }

  function toggleExtension(extension, checked) {
    setError(null)
    setExtensions((previous) =>
      checked
        ? [...previous, extension]
        : previous.filter((item) => item !== extension),
    )
  }

  async function submit(event) {
    event.preventDefault()
    const cleanLabel = labelInput.trim()
    if (!cleanLabel) {
      setError(new Error('Document name is required.'))
      return
    }
    const cleanKey = keyInput.trim()
    if (cleanKey && !/^[a-z0-9_]+$/.test(cleanKey)) {
      setError(
        new Error(
          'The document key may contain only lowercase letters, numbers, and underscores (_).',
        ),
      )
      return
    }
    const parsedMax = Number(maxMbInput)
    if (
      !Number.isInteger(parsedMax) ||
      parsedMax < 1 ||
      parsedMax > totalProjectMb
    ) {
      setError(
        new Error(`Enter a size between 1 and ${totalProjectMb} MB.`),
      )
      return
    }
    if (!extensions.length) {
      setError(new Error('Select at least one file format for this document.'))
      return
    }

    const orderedExtensions = ALL_EXTENSIONS.filter((ext) =>
      extensions.includes(ext),
    )
    setBusy(true)
    setError(null)
    try {
      const result = await adminRequest('/admin/settings/document-limits', {
        method: 'POST',
        body: {
          ...(cleanKey ? { key: cleanKey } : {}),
          label: cleanLabel,
          max_mb: parsedMax,
          extensions: orderedExtensions,
        },
      })
      onSaved(result.data, `Document rule "${cleanLabel}" added.`)
    } catch (failure) {
      setError(failure)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal title="Add document rule" busy={busy} onClose={onClose}>
      <form className="admin-form" onSubmit={submit}>
        <Notice error={error} />
        <div>
          <label htmlFor="create-doc-label">Document name</label>
          <input
            id="create-doc-label"
            type="text"
            maxLength={120}
            required
            placeholder="e.g. Intellectual Property Certificate"
            value={labelInput}
            onChange={(event) => handleLabelChange(event.target.value)}
          />
        </div>
        <div>
          <label htmlFor="create-doc-key">Document key</label>
          <input
            id="create-doc-key"
            type="text"
            maxLength={100}
            pattern="[a-z0-9_]+"
            placeholder="Generated from the name (e.g. ip_certificate)"
            value={keyInput}
            onChange={(event) => {
              setError(null)
              setKeyTouched(true)
              setKeyInput(event.target.value)
            }}
          />
          <p className="admin-help">
            Use lowercase letters, numbers, and underscores (_). This key
            identifies the document in form document lists.
          </p>
        </div>
        <div>
          <label htmlFor="create-doc-limit">Per-file size limit (MB)</label>
          <div className="admin-unit-input">
            <input
              id="create-doc-limit"
              type="number"
              min={1}
              max={totalProjectMb}
              required
              value={maxMbInput}
              onChange={(event) => {
                setError(null)
                setMaxMbInput(event.target.value)
              }}
            />
            <span>MB</span>
          </div>
          <p className="admin-help">
            Maximum: {totalProjectMb} MB, based on the total project size limit.
          </p>
        </div>
        <fieldset className="admin-format-fieldset">
          <legend>Allowed formats</legend>
          <div className="admin-format-options">
            {ALL_EXTENSIONS.map((extension) => (
              <label key={extension}>
                <input
                  type="checkbox"
                  checked={extensions.includes(extension)}
                  onChange={(event) =>
                    toggleExtension(extension, event.target.checked)
                  }
                />
                {extension.toUpperCase()}
              </label>
            ))}
          </div>
        </fieldset>
        <FormActions busy={busy} onCancel={onClose} label="Add rule" />
      </form>
    </Modal>
  )
}

function DocumentLimitModal({
  type,
  limit,
  totalProjectMb,
  onClose,
  onSaved,
}) {
  const initialLabel = limit.label || documentNames[type] || type
  const [labelInput, setLabelInput] = useState(initialLabel)
  const [maxMbInput, setMaxMbInput] = useState(String(limit.max_mb))
  const [extensions, setExtensions] = useState(() => [...limit.extensions])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  function toggleExtension(extension, checked) {
    setError(null)
    setExtensions((previous) =>
      checked
        ? [...previous, extension]
        : previous.filter((item) => item !== extension),
    )
  }

  async function submit(event) {
    event.preventDefault()
    const cleanLabel = labelInput.trim()
    if (!cleanLabel) {
      setError(new Error('Document name is required.'))
      return
    }
    const parsedMax = Number(maxMbInput)
    if (!Number.isInteger(parsedMax) || parsedMax < 1 || parsedMax > totalProjectMb) {
      setError(
        new Error(
          `Enter a size between 1 and ${totalProjectMb} MB.`,
        ),
      )
      return
    }
    if (!extensions.length) {
      setError(new Error('Select at least one file format for this document.'))
      return
    }

    const orderedExtensions = ALL_EXTENSIONS.filter((ext) =>
      extensions.includes(ext),
    )
    const labelChanged = cleanLabel !== initialLabel
    const maxChanged = parsedMax !== limit.max_mb
    const extChanged =
      orderedExtensions.length !== limit.extensions.length ||
      orderedExtensions.some((ext) => !limit.extensions.includes(ext))

    if (!labelChanged && !maxChanged && !extChanged) {
      onClose()
      return
    }

    const body = {}
    if (labelChanged) body.label = cleanLabel
    if (maxChanged) body.max_mb = parsedMax
    if (extChanged) body.extensions = orderedExtensions

    setBusy(true)
    setError(null)
    try {
      const result = await adminRequest(
        `/admin/settings/document-limits/${encodeURIComponent(type)}`,
        {
          method: 'PATCH',
          body,
        },
      )
      onSaved(result.data, `File limit for "${cleanLabel}" updated.`)
    } catch (failure) {
      setError(failure)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal     title={`Edit limit for ${initialLabel}`} busy={busy} onClose={onClose}>
      <form className="admin-form" onSubmit={submit}>
        <Notice error={error} />
        <div>
          <label htmlFor="modal-doc-label">Document name</label>
          <input
            id="modal-doc-label"
            type="text"
            maxLength={120}
            required
            value={labelInput}
            onChange={(event) => {
              setError(null)
              setLabelInput(event.target.value)
            }}
          />
            <p className="admin-help">
              Document key: <code>{type}</code>
          </p>
        </div>
        <div>
          <label htmlFor="modal-doc-limit">Per-file size limit (MB)</label>
          <div className="admin-unit-input">
            <input
              id="modal-doc-limit"
              type="number"
              min={1}
              max={totalProjectMb}
              required
              value={maxMbInput}
              onChange={(event) => {
                setError(null)
                setMaxMbInput(event.target.value)
              }}
            />
            <span>MB</span>
          </div>
          <p className="admin-help">
            Maximum: {totalProjectMb} MB, based on the total project size limit.
          </p>
        </div>

        <fieldset className="admin-format-fieldset">
          <legend>Allowed formats</legend>
          <div className="admin-format-options">
            {ALL_EXTENSIONS.map((extension) => (
              <label key={extension}>
                <input
                  type="checkbox"
                  checked={extensions.includes(extension)}
                  onChange={(event) =>
                    toggleExtension(extension, event.target.checked)
                  }
                />
                {extension.toUpperCase()}
              </label>
            ))}
          </div>
        </fieldset>

        <FormActions busy={busy} onCancel={onClose} />
      </form>
    </Modal>
  )
}

function DeleteDocumentLimitModal({ type, limit, onClose, onSaved }) {
  const displayName = limit.label || documentNames[type] || type
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  async function submit(event) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const result = await adminRequest(
        `/admin/settings/document-limits/${encodeURIComponent(type)}`,
        { method: 'DELETE' },
      )
      onSaved(result.data, `Document rule "${displayName}" deleted.`)
    } catch (failure) {
      setError(failure)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal title="Delete document rule" busy={busy} onClose={onClose}>
      <form className="admin-form" onSubmit={submit}>
        <p>
          <strong>{displayName}</strong> (<code>{type}</code>)
        </p>
        <p className="admin-help">
          This rule cannot be deleted while it is used in a period's required
          form documents.
        </p>
        <Notice error={error} />
        <FormActions busy={busy} onCancel={onClose} label="Delete rule" />
      </form>
    </Modal>
  )
}

function SettingsView({ initial }) {
  const [settings, setSettings] = useState(initial)
  const [editingTotal, setEditingTotal] = useState(false)
  const [editingMaxPdfs, setEditingMaxPdfs] = useState(false)
  const [editingReshuffle, setEditingReshuffle] = useState(false)
  const [editingStatementGate, setEditingStatementGate] = useState(false)
  const [creatingDoc, setCreatingDoc] = useState(false)
  const [editingDoc, setEditingDoc] = useState(null)
  const [removingDoc, setRemovingDoc] = useState(null)
  const [message, setMessage] = useState('')

  const entries = Object.entries(settings.document_limits || {})

  function handleSaved(updatedSettings, text) {
    setSettings(updatedSettings)
    setEditingTotal(false)
    setEditingMaxPdfs(false)
    setEditingReshuffle(false)
    setCreatingDoc(false)
    setEditingDoc(null)
    setRemovingDoc(null)
    setMessage(text)
  }

  return (
    <>
      <p className="admin-help">
        Last updated {formatDate(settings.updated_at)}
      </p>
      <Notice message={message} />

      <div className="admin-total-limit">
        <div>
          <strong>Total file size per project</strong>
          <p className="admin-help">Combined limit for all documents.</p>
        </div>
        <div className="admin-total-actions">
          <strong className="admin-total-value">
            {settings.total_project_mb} MB
          </strong>
          <button
            type="button"
            onClick={() => {
              setMessage('')
              setEditingTotal(true)
            }}
          >
            Edit
          </button>
        </div>
      </div>

      <div className="admin-total-limit">
        <div>
          <strong>Maximum PDFs per form</strong>
          <p className="admin-help">Applies to student form submissions.</p>
        </div>
        <div className="admin-total-actions">
          <strong className="admin-total-value">
            {settings.max_pdfs_per_form ?? 3} PDF
          </strong>
          <button
            type="button"
            onClick={() => {
              setMessage('')
              setEditingMaxPdfs(true)
            }}
          >
            Edit
          </button>
        </div>
      </div>

      <div className="admin-total-limit">
        <div>
          <strong>Group leader reshuffle rules</strong>
          <p className="admin-help">
            Max {settings.reshuffle_max_requests ?? 1} approved reshuffle(s) per
            group · Allowed up to Form {settings.reshuffle_max_stage_no ?? 2}.
          </p>
        </div>
        <div className="admin-total-actions">
          <strong className="admin-total-value">
            {settings.reshuffle_max_requests ?? 1}x · Form{' '}
            {settings.reshuffle_max_stage_no ?? 2}
          </strong>
          <button
            type="button"
            onClick={() => {
              setMessage('')
              setEditingReshuffle(true)
            }}
          >
            Edit
          </button>
        </div>
      </div>

      <div className="admin-total-limit">
        <div>
          <strong>Statement letter gate</strong>
          <p className="admin-help">
            Students may work up to Form{' '}
            {settings.statement_letter_max_stage_no ?? 2} before their
            statement letter is approved.
          </p>
        </div>
        <div className="admin-total-actions">
          <strong className="admin-total-value">
            Form {settings.statement_letter_max_stage_no ?? 2}
          </strong>
          <button
            type="button"
            onClick={() => {
              setMessage('')
              setEditingStatementGate(true)
            }}
          >
            Edit
          </button>
        </div>
      </div>

      <div className="admin-label-row" style={{ marginBottom: '12px' }}>
        <strong>Rules by document type ({entries.length})</strong>
        <button
          type="button"
          className="admin-primary"
          onClick={() => {
            setMessage('')
            setCreatingDoc(true)
          }}
        >
          + Add document rule
        </button>
      </div>

      <div
        className="admin-table-wrap"
        tabIndex={0}
        role="region"
        aria-label="Document limits"
      >
        <table className="admin-table admin-limits-table">
          <thead>
            <tr>
              <th>Document</th>
              <th>Per-file limit</th>
              <th>Allowed formats</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {!entries.length && <EmptyRow columns={4} />}
            {entries.map(([type, limit]) => {
              const name = limit.label || documentNames[type] || type
              return (
                <tr key={type}>
                  <td>
                    <strong>{name}</strong>
                    <span className="admin-cell-secondary">
                      <code>{type}</code>
                    </span>
                  </td>
                  <td>{limit.max_mb} MB</td>
                  <td>
                    <div className="admin-format-badges">
                      {limit.extensions.map((extension) => (
                        <span key={extension} className="admin-status-label">
                          {extension.toUpperCase()}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td>
                    <div className="admin-row-actions">
                      <button
                        type="button"
                        onClick={() => {
                          setMessage('')
                          setEditingDoc({ type, limit })
                        }}
                        aria-label={`Edit limit for ${name}`}
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        className="admin-danger"
                        onClick={() => {
                          setMessage('')
                          setRemovingDoc({ type, limit })
                        }}
                        aria-label={`Delete limit for ${name}`}
                      >
                        Delete
                      </button>
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      {editingTotal && (
        <TotalLimitModal
          currentTotal={settings.total_project_mb}
          documentLimits={settings.document_limits}
          onClose={() => setEditingTotal(false)}
          onSaved={handleSaved}
        />
      )}

      {editingMaxPdfs && (
        <MaxPdfsModal
          currentMax={settings.max_pdfs_per_form ?? 3}
          onClose={() => setEditingMaxPdfs(false)}
          onSaved={handleSaved}
        />
      )}

      {editingReshuffle && (
        <ReshufflePolicyModal
          settings={settings}
          onClose={() => setEditingReshuffle(false)}
          onSaved={handleSaved}
        />
      )}

      {editingStatementGate && (
        <StatementLetterGateModal
          settings={settings}
          onClose={() => setEditingStatementGate(false)}
          onSaved={handleSaved}
        />
      )}

      {creatingDoc && (
        <CreateDocumentLimitModal
          totalProjectMb={settings.total_project_mb}
          onClose={() => setCreatingDoc(false)}
          onSaved={handleSaved}
        />
      )}

      {editingDoc && (
        <DocumentLimitModal
          type={editingDoc.type}
          limit={editingDoc.limit}
          totalProjectMb={settings.total_project_mb}
          onClose={() => setEditingDoc(null)}
          onSaved={handleSaved}
        />
      )}

      {removingDoc && (
        <DeleteDocumentLimitModal
          type={removingDoc.type}
          limit={removingDoc.limit}
          onClose={() => setRemovingDoc(null)}
          onSaved={handleSaved}
        />
      )}
    </>
  )
}

export default function SettingsPage() {
  const result = useApiResource('/admin/settings')
  return (
    <section aria-labelledby="settings-title">
      <div className="admin-section-heading">
        <div>
          <h2 id="settings-title">File Limits</h2>
          <p>
            Manage maximum file sizes, allowed formats, and capstone document
            types.
          </p>
        </div>
      </div>
      <ResourceState resource={result} />
      {result.payload && <SettingsView initial={result.payload.data} />}
    </section>
  )
}
