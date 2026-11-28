import { useState } from 'react'
import { adminRequest, formatDate } from './api.js'
import useApiResource from '../useApiResource.js'
import { FormActions, Modal, Notice, ResourceState } from './components.jsx'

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
          `Masukkan angka bulat antara ${minRequired} dan 10240 MB.`,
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
      onSaved(result.data, 'Total ukuran file per proyek diperbarui.')
    } catch (failure) {
      setError(failure)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      title="Ubah total ukuran file per proyek"
      busy={busy}
      onClose={onClose}
    >
      <form className="admin-form" onSubmit={submit}>
        <Notice error={error} />
        <div>
          <label htmlFor="modal-total-limit">Batas total per proyek (MB)</label>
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
            Minimal {minRequired} MB (mengikuti batas file dokumen terbesar).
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
      setError(new Error('Masukkan angka bulat antara 1 dan 20 PDF per form.'))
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
      onSaved(result.data, 'Batas jumlah PDF per form diperbarui.')
    } catch (failure) {
      setError(failure)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal title="Ubah batas PDF per form" busy={busy} onClose={onClose}>
      <form className="admin-form" onSubmit={submit}>
        <Notice error={error} />
        <div>
          <label htmlFor="modal-max-pdfs">Maksimal PDF per form</label>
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
          <p className="admin-help">Default sistem adalah 3 PDF per form.</p>
        </div>
        <FormActions busy={busy} onCancel={onClose} />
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
  const label = documentNames[type] || type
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
    const parsedMax = Number(maxMbInput)
    if (!Number.isInteger(parsedMax) || parsedMax < 1 || parsedMax > totalProjectMb) {
      setError(
        new Error(
          `Masukkan ukuran antara 1 dan ${totalProjectMb} MB.`,
        ),
      )
      return
    }
    if (!extensions.length) {
      setError(new Error('Pilih minimal satu format untuk dokumen ini.'))
      return
    }

    const orderedExtensions = ALL_EXTENSIONS.filter((ext) =>
      extensions.includes(ext),
    )
    const unchanged =
      parsedMax === limit.max_mb &&
      orderedExtensions.length === limit.extensions.length &&
      orderedExtensions.every((ext) => limit.extensions.includes(ext))

    if (unchanged) {
      onClose()
      return
    }

    setBusy(true)
    setError(null)
    try {
      const result = await adminRequest('/admin/settings', {
        method: 'PATCH',
        body: {
          document_limits: {
            [type]: {
              max_mb: parsedMax,
              extensions: orderedExtensions,
            },
          },
        },
      })
      onSaved(result.data, `Batas file ${label} diperbarui.`)
    } catch (failure) {
      setError(failure)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal title={`Ubah batas ${label}`} busy={busy} onClose={onClose}>
      <form className="admin-form" onSubmit={submit}>
        <Notice error={error} />
        <div>
          <label htmlFor="modal-doc-limit">Batas ukuran per file (MB)</label>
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
            Maksimal {totalProjectMb} MB sesuai total ukuran proyek.
          </p>
        </div>

        <fieldset className="admin-format-fieldset">
          <legend>Format diizinkan</legend>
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

function SettingsView({ initial }) {
  const [settings, setSettings] = useState(initial)
  const [editingTotal, setEditingTotal] = useState(false)
  const [editingMaxPdfs, setEditingMaxPdfs] = useState(false)
  const [editingDoc, setEditingDoc] = useState(null)
  const [message, setMessage] = useState('')

  function handleSaved(updatedSettings, text) {
    setSettings(updatedSettings)
    setEditingTotal(false)
    setEditingMaxPdfs(false)
    setEditingDoc(null)
    setMessage(text)
  }

  return (
    <>
      <p className="admin-help">
        Terakhir diperbarui {formatDate(settings.updated_at)}
      </p>
      <Notice message={message} />

      <div className="admin-total-limit">
        <div>
          <strong>Total ukuran file per proyek</strong>
          <p className="admin-help">Batas gabungan seluruh dokumen.</p>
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
            Ubah
          </button>
        </div>
      </div>

      <div className="admin-total-limit">
        <div>
          <strong>Maksimal jumlah PDF per form</strong>
          <p className="admin-help">Berlaku untuk pengumpulan form mahasiswa.</p>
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
            Ubah
          </button>
        </div>
      </div>

      <div
        className="admin-table-wrap"
        tabIndex={0}
        role="region"
        aria-label="Batas dokumen"
      >
        <table className="admin-table admin-limits-table">
          <thead>
            <tr>
              <th>Dokumen</th>
              <th>Batas per file</th>
              <th>Format diizinkan</th>
              <th>Aksi</th>
            </tr>
          </thead>
          <tbody>
            {Object.entries(settings.document_limits).map(([type, limit]) => {
              const name = documentNames[type] || type
              return (
                <tr key={type}>
                  <td>
                    <strong>{name}</strong>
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
                        aria-label={`Ubah batas ${name}`}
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

      {editingDoc && (
        <DocumentLimitModal
          type={editingDoc.type}
          limit={editingDoc.limit}
          totalProjectMb={settings.total_project_mb}
          onClose={() => setEditingDoc(null)}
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
          <h2 id="settings-title">Batas file</h2>
          <p>Atur ukuran dan format untuk sepuluh dokumen capstone.</p>
        </div>
      </div>
      <ResourceState resource={result} />
      {result.payload && <SettingsView initial={result.payload.data} />}
    </section>
  )
}
