import { lazy, Suspense, useState } from 'react'
import { documentLabels, fileSize } from './labels.js'
import UploadPanel from './UploadPanel.jsx'

const PdfViewer = lazy(() => import('./PdfViewer.jsx'))

export default function DocumentList({
  stage,
  limits,
  usedBytes = 0,
  canEdit = false,
  isLeader = false,
  canUploadOwnReport = false,
  onUploaded,
}) {
  const [viewing, setViewing] = useState(null)
  const [upload, setUpload] = useState(null)
  const typedChecklist =
    Boolean(stage.checklist?.items?.length) &&
    stage.checklist.items.some(
      (item) =>
        item.doc_type !== `form_${stage.stage_no}` &&
        item.doc_type !== 'form_pdf',
    )
  const docLabel = (docType) =>
    limits?.document_limits?.[docType]?.label ||
    documentLabels[docType] ||
    docType
  const maxReached =
    !typedChecklist &&
    stage.documents.length >= limits?.max_pdfs_per_form
  const rows = typedChecklist
    ? stage.checklist.items
    : [{ doc_type: `form_${stage.stage_no}`, member_id: null }]
  function documentRow(doc, editable) {
    return (
      <div className="wf-document" key={doc.id}>
        <div>
          <strong>{doc.original_name || 'PDF document'}</strong>
          <p>
            {fileSize(doc.size_bytes)} · Version {doc.version} ·{' '}
            {doc.uploaded_by_name || 'Team member'}
          </p>
          {doc.scan_status === 'infected' && (
            <p className="wf-danger">
              This file was flagged as unsafe. Replace it with a valid document.
            </p>
          )}
        </div>
        <div className="wf-actions">
          <button type="button" onClick={() => setViewing(doc)}>
            View PDF
          </button>
          {editable && (
            <button
              type="button"
              onClick={() =>
                setUpload({ docType: doc.doc_type, replacing: doc })
              }
              aria-label={`Ganti ${doc.original_name}`}
            >
              Replace
            </button>
          )}
        </div>
      </div>
    )
  }
  return (
    <section
      className="wf-panel wf-documents"
      aria-labelledby="documents-heading"
    >
      <div className="wf-title-row">
        <h2 id="documents-heading">
          {typedChecklist ? 'Document checklist' : 'Form document'}
        </h2>
        <span>
          {stage.checklist.completed_count}/{stage.checklist.required_count}{' '}
          complete
        </span>
      </div>
      <p className="wf-muted">
        {typedChecklist
          ? 'Upload every configured document. Each member uploads only their own Individual Report.'
          : `Upload at least one PDF. This form allows up to ${limits?.max_pdfs_per_form ?? 3} files.`}
      </p>
      {stage.past_hard_deadline && (
        <p className="wf-danger">
          Uploads are closed because the hard deadline has passed.
        </p>
      )}
      {rows.map((item) => {
        const docs = stage.documents.filter(
          (doc) =>
            !typedChecklist ||
            (doc.doc_type === item.doc_type &&
              (item.member_id === null ||
                String(doc.member_id) === item.member_id)),
        )
        const individual = item.doc_type === 'individual_report'
        const ownReport =
          !individual || String(stage.my_member_id) === item.member_id
        const editable =
          ownReport &&
          (isLeader ? canEdit : canUploadOwnReport && individual)
        return (
          <div
            key={`${item.doc_type}:${item.member_id}`}
            className="wf-document-type"
          >
            {typedChecklist && (
              <div className="wf-title-row">
                <h3>
                  {docLabel(item.doc_type)}
                  {item.member_name ? ` · ${item.member_name}` : ''}
                </h3>
                <span
                  className={`wf-check${item.complete ? ' is-complete' : ''}`}
                >
                  {item.complete ? 'Complete' : 'Not uploaded'}
                </span>
              </div>
            )}
            {docs.map((doc) => documentRow(doc, editable))}
            {!docs.length && (
              <p className="wf-muted">
                {individual && !ownReport
                  ? 'Waiting for this member to upload.'
                  : 'No PDF uploaded yet.'}
              </p>
            )}
            {editable && (typedChecklist ? !docs.length : !maxReached) && (
              <button
                type="button"
                onClick={() => setUpload({ docType: item.doc_type })}
              >
                Upload {typedChecklist ? docLabel(item.doc_type) : 'PDF'}
              </button>
            )}
          </div>
        )
      })}
      {canEdit && maxReached && (
        <p className="wf-muted">
          File limit reached. Use Replace to update an existing document.
        </p>
      )}
      {upload && (
        <UploadPanel
          key={`${upload.docType}:${upload.replacing?.id || 'new'}`}
          stage={stage}
          limits={limits}
          usedBytes={usedBytes}
          docType={upload.docType}
          replacing={upload.replacing}
          onCancel={() => setUpload(null)}
          onDone={() => {
            setUpload(null)
            onUploaded()
          }}
        />
      )}
      {stage.archived_documents.length > 0 && (
        <details className="wf-archive">
          <summary>
            Previous versions ({stage.archived_documents.length})
          </summary>
          {stage.archived_documents.map((doc) => documentRow(doc, false))}
        </details>
      )}
      {viewing && (
        <Suspense fallback={<p role="status">Loading PDF viewer…</p>}>
          <PdfViewer document={viewing} onClose={() => setViewing(null)} />
        </Suspense>
      )}
    </section>
  )
}
