import { useState } from 'react'
import { Link } from 'react-router-dom'
import { adminRequest } from './api.js'
import { Notice } from './components.jsx'

export default function ImportPage() {
  const [file, setFile] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [message, setMessage] = useState('')
  async function runImport(event) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    setMessage('')
    try {
      if (!file || file.size > 2 * 1024 * 1024)
        throw new Error('Select a CSV file no larger than 2 MB.')
      const result = await adminRequest('/admin/users/import', {
        method: 'POST',
        body: await file.text(),
        contentType: 'text/csv',
      })
      setMessage(
        `${result.data.created} accounts created and ${result.data.updated} accounts updated.`,
      )
    } catch (failure) {
      setError(failure)
    } finally {
      setBusy(false)
    }
  }
  async function sync() {
    setBusy(true)
    setError(null)
    setMessage('')
    try {
      const result = await adminRequest('/admin/users/sync', { method: 'POST' })
      setMessage(
        `${result.data.created} accounts created and ${result.data.updated} accounts updated from campus data.`,
      )
    } catch (failure) {
      setError(failure)
    } finally {
      setBusy(false)
    }
  }
  return (
    <section aria-labelledby="import-title">
      <div className="admin-section-heading">
        <div>
          <h2 id="import-title">Import students</h2>
          <p>
            Add or update student accounts from a CSV file or campus data.
          </p>
        </div>
        <Link className="admin-button" to="/admin/users">
          Back to users
        </Link>
      </div>
      <Notice error={error} message={message} />
      <div className="admin-import-layout">
        <form className="admin-panel admin-form" onSubmit={runImport}>
          <h3>Upload CSV</h3>
          <div>
            <label htmlFor="student-csv">Student data file</label>
            <input
              id="student-csv"
              type="file"
              accept=".csv,text/csv"
              required
              onChange={(event) => {
                setFile(event.target.files[0] || null)
                setError(null)
                setMessage('')
              }}
            />
          </div>
          <p className="admin-help">
            Import up to 1,000 students at a time. Existing account passwords
            are preserved.
          </p>
          <button className="admin-primary" type="submit" disabled={busy}>
            {busy ? 'Processing…' : 'Import CSV'}
          </button>
        </form>
        <div className="admin-panel">
          <h3>Campus data</h3>
          <p>
            Sync student records using the campus API configured on the server.
          </p>
          <button type="button" disabled={busy} onClick={sync}>
            {busy ? 'Processing…' : 'Sync campus data'}
          </button>
          <p className="admin-help">
            If the campus connection is unavailable, use CSV import.
          </p>
        </div>
      </div>
      <div className="admin-panel admin-import-format">
        <h3>CSV format</h3>
        <p>
          Use the study program ID from the Study Programs menu. Email and
          password are optional. New accounts without a password must have
          their password reset before they can log in.
        </p>
        <pre>
          {
            'student_staff_id,name,study_program_id,email,password\nSTUDENT-2026-001,Demo Student,1,demo@example.invalid,CapstoneDemo123!'
          }
        </pre>
      </div>
    </section>
  )
}
