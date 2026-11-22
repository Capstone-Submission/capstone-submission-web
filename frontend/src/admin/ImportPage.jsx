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
        throw new Error('Pilih file CSV dengan ukuran maksimal 2 MB.')
      const result = await adminRequest('/admin/users/import', {
        method: 'POST',
        body: await file.text(),
        contentType: 'text/csv',
      })
      setMessage(
        `${result.data.created} akun dibuat dan ${result.data.updated} akun diperbarui.`,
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
        `${result.data.created} akun dibuat dan ${result.data.updated} akun diperbarui dari data kampus.`,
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
          <h2 id="import-title">Impor mahasiswa</h2>
          <p>
            Tambahkan atau perbarui akun mahasiswa dari CSV atau data kampus.
          </p>
        </div>
        <Link className="admin-button" to="/admin/users">
          Kembali ke pengguna
        </Link>
      </div>
      <Notice error={error} message={message} />
      <div className="admin-import-layout">
        <form className="admin-panel admin-form" onSubmit={runImport}>
          <h3>Unggah CSV</h3>
          <div>
            <label htmlFor="student-csv">File mahasiswa</label>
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
            Maksimal 1000 mahasiswa per impor. Password akun yang sudah ada
            dipertahankan.
          </p>
          <button className="admin-primary" type="submit" disabled={busy}>
            {busy ? 'Memproses…' : 'Impor CSV'}
          </button>
        </form>
        <div className="admin-panel">
          <h3>Data kampus</h3>
          <p>
            Sinkronkan mahasiswa melalui API kampus yang dikonfigurasi pada
            server.
          </p>
          <button type="button" disabled={busy} onClick={sync}>
            {busy ? 'Memproses…' : 'Sinkronkan data kampus'}
          </button>
          <p className="admin-help">
            Jika koneksi kampus belum tersedia, gunakan impor CSV.
          </p>
        </div>
      </div>
      <div className="admin-panel admin-import-format">
        <h3>Format CSV</h3>
        <p>
          Gunakan ID program studi dari menu Program studi. Email dan password
          boleh kosong. Akun baru tanpa password memerlukan reset password
          sebelum dapat login.
        </p>
        <pre>
          {
            'student_staff_id,name,study_program_id,email,password\nSTUDENT-2026-001,Demo Mahasiswa,1,demo@example.invalid,CapstoneDemo123!'
          }
        </pre>
      </div>
    </section>
  )
}
