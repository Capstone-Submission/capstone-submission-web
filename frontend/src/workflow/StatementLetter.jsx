import { useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import { Feedback } from './components.jsx'

const declarationText =
  'We declare that this capstone project is our team\'s work. All sources, quotations, and assistance used have been credited correctly. We are responsible for the submitted report and supporting documents.'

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
      link.download = `statement-letter-${project.id}.pdf`
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 60000)
      setMessage(
        'The statement PDF is ready. Review it, then print it for signatures.',
      )
    } catch (failure) {
      setError(failure)
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <title>Statement Letter | President University</title>
      <header className="wf-heading">
        <p className="wf-eyebrow">Student · Team document</p>
        <h1>Statement letter</h1>
        <p>
          Project and member data comes from your team. Edit the declaration
          before downloading.
        </p>
      </header>
      <Feedback error={error} message={message} />
      <div className="wf-form-grid">
        <section className="wf-panel">
          <h2>Letter details</h2>
          <form className="wf-form" onSubmit={generate}>
            <fieldset disabled={busy}>
            <legend className="sr-only">Statement letter details</legend>
              <label>
                City
                <input
                  required
                  maxLength={100}
                  value={city}
                  onChange={(event) => setCity(event.target.value)}
                />
              </label>
              <label>
                Date
                <input
                  required
                  type="date"
                  value={date}
                  onChange={(event) => setDate(event.target.value)}
                />
              </label>
              <label>
                Declaration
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
              {busy ? 'Creating PDF…' : 'Download statement PDF'}
            </button>
          </form>
          <p className="wf-muted">
            This is a draft, not proof of approval or an electronic signature.
            Use the official university template if required.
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
            <h2>Capstone Project Statement</h2>
            <dl className="wf-meta">
              <div>
                <dt>Title</dt>
                <dd>{project.title}</dd>
              </div>
              <div>
                <dt>Team</dt>
                <dd>{project.team_name || 'Not set'}</dd>
              </div>
              <div>
                <dt>Advisor</dt>
                <dd>{project.advisor?.name || 'Not assigned'}</dd>
              </div>
            </dl>
            <p>{declaration}</p>
            <p>
              {city} · {date}
            </p>
            <p className="wf-muted">
              Signature space is provided for {project.members.length} team
              members.
            </p>
          </section>
        </aside>
      </div>
    </>
  )
}
