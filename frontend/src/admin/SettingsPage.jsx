import { useState } from 'react'
import { adminRequest, formatDate } from './api.js'
import useApiResource from '../useApiResource.js'
import { FormActions, Notice, ResourceState } from './components.jsx'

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

function SettingsForm({ initial, onSaved }) {
  const [baseline, setBaseline] = useState(initial)
  const [settings, setSettings] = useState(() => ({
    total_project_mb: initial.total_project_mb,
    document_limits: structuredClone(initial.document_limits),
  }))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [message, setMessage] = useState('')

  function changeLimit(type, field, value) {
    setMessage('')
    setSettings((previous) => ({
      ...previous,
      document_limits: {
        ...previous.document_limits,
        [type]: { ...previous.document_limits[type], [field]: value },
      },
    }))
  }
  async function submit(event) {
    event.preventDefault()
    if (
      Object.values(settings.document_limits).some(
        (limit) => !limit.extensions.length,
      )
    ) {
      setError(new Error('Pilih minimal satu format untuk setiap dokumen.'))
      return
    }
    setError(null)
    const body = {}
    if (settings.total_project_mb !== baseline.total_project_mb)
      body.total_project_mb = settings.total_project_mb
    const changedLimits = Object.fromEntries(
      Object.entries(settings.document_limits).filter(
        ([type, limit]) =>
          JSON.stringify(limit) !==
          JSON.stringify(baseline.document_limits[type]),
      ),
    )
    if (Object.keys(changedLimits).length) body.document_limits = changedLimits
    if (!Object.keys(body).length) {
      setMessage('Belum ada perubahan untuk disimpan.')
      return
    }
    setBusy(true)
    setMessage('')
    try {
      const result = await adminRequest('/admin/settings', {
        method: 'PATCH',
        body,
      })
      setBaseline(result.data)
      setSettings({
        total_project_mb: result.data.total_project_mb,
        document_limits: result.data.document_limits,
      })
      setMessage('Batas dan format file tersimpan.')
      onSaved(result.data.updated_at)
    } catch (failure) {
      setError(failure)
    } finally {
      setBusy(false)
    }
  }
  return (
    <form className="admin-settings-form" onSubmit={submit}>
      <Notice error={error} message={message} />
      <div className="admin-total-limit">
        <div>
          <label htmlFor="total-project-limit">
            Total ukuran file per proyek
          </label>
          <p className="admin-help">Batas gabungan seluruh dokumen.</p>
        </div>
        <div className="admin-unit-input">
          <input
            id="total-project-limit"
            type="number"
            min={1}
            max={10240}
            required
            value={settings.total_project_mb}
            onChange={(event) => {
              setMessage('')
              setSettings((previous) => ({
                ...previous,
                total_project_mb: Number(event.target.value),
              }))
            }}
          />
          <span>MB</span>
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
            </tr>
          </thead>
          <tbody>
            {Object.entries(settings.document_limits).map(([type, limit]) => (
              <tr key={type}>
                <td>
                  <strong>{documentNames[type] || type}</strong>
                </td>
                <td>
                  <div className="admin-unit-input">
                    <input
                      aria-label={`Batas ${documentNames[type] || type}`}
                      type="number"
                      min={1}
                      max={settings.total_project_mb}
                      required
                      value={limit.max_mb}
                      onChange={(event) =>
                        changeLimit(type, 'max_mb', Number(event.target.value))
                      }
                    />
                    <span>MB</span>
                  </div>
                </td>
                <td>
                  <div className="admin-format-options">
                    {['pdf', 'jpg', 'png', 'pptx'].map((extension) => (
                      <label key={extension}>
                        <input
                          type="checkbox"
                          aria-label={`${extension.toUpperCase()} untuk ${documentNames[type] || type}`}
                          checked={limit.extensions.includes(extension)}
                          onChange={(event) =>
                            changeLimit(
                              type,
                              'extensions',
                              event.target.checked
                                ? [...limit.extensions, extension]
                                : limit.extensions.filter(
                                    (value) => value !== extension,
                                  ),
                            )
                          }
                        />
                        {extension.toUpperCase()}
                      </label>
                    ))}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <FormActions busy={busy} label="Simpan batas file" />
    </form>
  )
}

export default function SettingsPage() {
  const result = useApiResource('/admin/settings')
  const [savedAt, setSavedAt] = useState(null)
  return (
    <section aria-labelledby="settings-title">
      <div className="admin-section-heading">
        <div>
          <h2 id="settings-title">Batas file</h2>
          <p>Atur ukuran dan format untuk sepuluh dokumen capstone.</p>
        </div>
      </div>
      <ResourceState resource={result} />
      {result.payload && (
        <>
          <p className="admin-help">
            Terakhir diperbarui{' '}
            {formatDate(savedAt || result.payload.data.updated_at)}
          </p>
          <SettingsForm initial={result.payload.data} onSaved={setSavedAt} />
        </>
      )}
    </section>
  )
}
