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

function FormEditor({ project, workflow, stage, reload }) {
  const isLeader = project.my_membership.is_leader
  const description =
    stageDescriptions[stage.stage_no] ||
    'Complete the documents configured for this period.'
  const [teamName, setTeamName] = useState(project.team_name || '')
  const [overview, setOverview] = useState(project.overview || '')
  const [summary, setSummary] = useState(stage.data.summary || '')
  const [video, setVideo] = useState(project.form4_video_url || '')
  const [youtube, setYoutube] = useState(project.youtube_url || '')
  const [githubUrl, setGithubUrl] = useState(project.github_url || '')
  const [note, setNote] = useState('')
  const [error, setError] = useState(null)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [templateBusy, setTemplateBusy] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const usedBytes = workflow.stages
    .flatMap((item) => item.documents)
    .reduce((sum, doc) => sum + Number(doc.size_bytes || 0), 0)
  const dirty =
    summary !== (stage.data.summary || '') ||
    (stage.stage_no === 1 &&
      (teamName !== (project.team_name || '') ||
        overview !== (project.overview || ''))) ||
    (stage.stage_no === 4 &&
      (video !== (project.form4_video_url || '') ||
        youtube !== (project.youtube_url || ''))) ||
    (stage.stage_no === 5 && githubUrl !== (project.github_url || ''))

  async function save(event) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    const body = { data: { summary } }
    if (stage.stage_no === 1)
      Object.assign(body, { team_name: teamName, overview })
    if (stage.stage_no === 4)
      Object.assign(body, {
        form4_video_url: video || null,
        youtube_url: youtube || null,
      })
    if (stage.stage_no === 5)
      Object.assign(body, {
        github_url: githubUrl.trim() || null,
      })
    try {
      await apiRequest(`/student/stages/${stage.stage_no}`, {
        method: 'PUT',
        body,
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
        <p>{description}</p>
      </header>
      <Feedback error={error} message={message} />
      {stage.locked && (
        <div className="wf-feedback">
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
        <p>{description}</p>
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
                {stage.stage_no === 1 && (
                  <>
                    <label>
                      Team name
                      <input
                        value={teamName}
                        required
                        maxLength={150}
                        onChange={(event) => setTeamName(event.target.value)}
                      />
                    </label>
                    <label>
                      Project overview
                      <textarea
                        required
                        rows={5}
                        maxLength={5000}
                        value={overview}
                        onChange={(event) => setOverview(event.target.value)}
                      />
                    </label>
                  </>
                )}
                <label>
                  Form notes
                  <textarea
                    rows={4}
                    maxLength={5000}
                    value={summary}
                    onChange={(event) => setSummary(event.target.value)}
                    placeholder="Summarize the document or project progress."
                  />
                </label>
                {stage.stage_no === 4 && (
                  <>
                    <label>
                      Form 4 video URL
                      <input
                        type="url"
                        maxLength={500}
                        value={video}
                        onChange={(event) => setVideo(event.target.value)}
                        placeholder="https://…"
                      />
                    </label>
                    <label>
                      YouTube URL
                      <input
                        type="url"
                        maxLength={500}
                        value={youtube}
                        onChange={(event) => setYoutube(event.target.value)}
                        placeholder="https://www.youtube.com/…"
                      />
                    </label>
                  </>
                )}
                {stage.stage_no === 5 && (
                  <label>
                    GitHub / Source Code URL (required before submitting Form 5)
                    <input
                      type="url"
                      maxLength={500}
                      value={githubUrl}
                      onChange={(event) => setGithubUrl(event.target.value)}
                      placeholder="https://github.com/…"
                    />
                  </label>
                )}
              </fieldset>
              {stage.stage_no === 5 &&
                /^https?:\/\//i.test(project.github_url || '') && (
                  <p className="wf-muted">
                    Saved repository:{' '}
                    <a
                      href={project.github_url}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {project.github_url}
                    </a>
                  </p>
                )}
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
          {dirty && (
            <p className="wf-muted">
              Save the draft before uploading or submitting this form.
            </p>
          )}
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
            {(!stage.checklist.complete ||
              (stage.stage_no === 5 &&
                !/^https?:\/\//i.test(project.github_url || ''))) && (
              <ul className="wf-missing">
                {stage.checklist.items
                  .filter((item) => !item.complete)
                  .map((item) => (
                    <li key={`${item.doc_type}:${item.member_id}`}>
                      {workflow.upload_limits?.document_limits?.[item.doc_type]
                        ?.label ||
                        documentLabels[item.doc_type] ||
                        `Form ${stage.stage_no} PDF`}
                      {item.member_name ? ` (${item.member_name})` : ''}
                    </li>
                  ))}
                {stage.stage_no === 5 &&
                  !/^https?:\/\//i.test(project.github_url || '') && (
                    <li key="github_url">
                      GitHub / Source Code URL (save in Form 5 details)
                    </li>
                  )}
              </ul>
            )}
            {!isLeader && (
              <p>Only the group leader can edit or submit group forms.</p>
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
                      (stage.stage_no === 5 &&
                        !/^https?:\/\//i.test(project.github_url || '')) ||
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
                        ? ` dengan penalti ${stage.penalty.percent}%`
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
