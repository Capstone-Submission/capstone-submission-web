import { useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import { Feedback } from './components.jsx'

const declarationText =
  'Kami menyatakan bahwa proyek capstone ini merupakan hasil pekerjaan kelompok kami. Semua sumber, kutipan, dan bantuan yang digunakan telah dicantumkan dengan benar. Kami bertanggung jawab atas isi laporan serta dokumen pendukung yang dikumpulkan.'

export default function StatementLetter() {
  const { project } = useOutletContext()
  const [city, setCity] = useState('Cikarang')
  const [date, setDate] = useState(() =>
    new Intl.DateTimeFormat('en-CA', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      timeZone: 'Asia/Jakarta',
    }).format(new Date()),
  )
  const [declaration, setDeclaration] = useState(declarationText)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [message, setMessage] = useState('')
  async function generate(event) {
    event.preventDefault()
    if (!city.trim() || !declaration.trim() || !date) return
    setBusy(true)
    setError(null)
    setMessage('')
    try {
      const { createStatementPdf } = await import('./statement-pdf.js')
      const bytes = await createStatementPdf({
        project,
        city: city.trim(),
        date,
        declaration: declaration.trim(),
      })
      const url = URL.createObjectURL(
        new Blob([bytes], { type: 'application/pdf' }),
      )
      const link = document.createElement('a')
      link.href = url
      link.download = `surat-pernyataan-${project.id}.pdf`
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 60000)
      setMessage(
        'PDF surat siap. Periksa isinya, lalu cetak untuk ditandatangani.',
      )
    } catch (failure) {
      setError(failure)
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <title>Surat Pernyataan | President University</title>
      <header className="wf-heading">
        <p className="wf-eyebrow">Student · Dokumen kelompok</p>
        <h1>Surat pernyataan</h1>
        <p>
          Data proyek dan anggota terisi dari kelompokmu. Sesuaikan pernyataan
          sebelum mengunduh.
        </p>
      </header>
      <Feedback error={error} message={message} />
      <div className="wf-form-grid">
        <section className="wf-panel">
          <h2>Isi surat</h2>
          <form className="wf-form" onSubmit={generate}>
            <fieldset disabled={busy}>
              <legend className="sr-only">Data surat pernyataan</legend>
              <label>
                Kota
                <input
                  required
                  maxLength={100}
                  value={city}
                  onChange={(event) => setCity(event.target.value)}
                />
              </label>
              <label>
                Tanggal
                <input
                  required
                  type="date"
                  value={date}
                  onChange={(event) => setDate(event.target.value)}
                />
              </label>
              <label>
                Pernyataan
                <textarea
                  required
                  rows={8}
                  maxLength={5000}
                  value={declaration}
                  onChange={(event) => setDeclaration(event.target.value)}
                />
              </label>
            </fieldset>
            <button
              className="wf-button wf-primary"
              type="submit"
              disabled={busy}
            >
              {busy ? 'Membuat PDF…' : 'Unduh surat PDF'}
            </button>
          </form>
          <p className="wf-muted">
            Surat ini berupa draft, bukan bukti persetujuan atau tanda tangan
            elektronik. Sesuaikan dengan template resmi kampus bila diperlukan.
          </p>
        </section>
        <aside>
          <section className="wf-panel wf-letter-preview">
            <img
              src="/president-university.jpg"
              alt="President University"
              width="60"
              height="60"
            />
            <h2>Surat Pernyataan Proyek Capstone</h2>
            <dl className="wf-meta">
              <div>
                <dt>Judul</dt>
                <dd>{project.title}</dd>
              </div>
              <div>
                <dt>Tim</dt>
                <dd>{project.team_name || 'Belum diisi'}</dd>
              </div>
              <div>
                <dt>Advisor</dt>
                <dd>{project.advisor?.name || 'Belum ditentukan'}</dd>
              </div>
            </dl>
            <p>{declaration}</p>
            <p>
              {city} · {date}
            </p>
            <p className="wf-muted">
              Ruang tanda tangan disediakan untuk {project.members.length}{' '}
              anggota.
            </p>
          </section>
        </aside>
      </div>
    </>
  )
}
