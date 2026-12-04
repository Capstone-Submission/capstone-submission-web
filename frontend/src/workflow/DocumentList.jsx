import { lazy, Suspense, useState } from 'react'
import { documentLabels, fileSize } from './labels.js'
import UploadPanel from './UploadPanel.jsx'

const PdfViewer = lazy(() => import('./PdfViewer.jsx'))

export default function DocumentList({
  stage,
  limits,
  usedBytes = 0,
  canEdit = false,
  onUploaded,
}) {
  const [viewing, setViewing] = useState(null)
  const [upload, setUpload] = useState(null)
  const isTypedStage =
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
    !isTypedStage && stage.documents.length >= limits?.max_pdfs_per_form
  const rows = isTypedStage
    ? stage.checklist.items
    : [{ doc_type: `form_${stage.stage_no}`, member_id: null }]
  function documentRow(doc, editable) {
    return (
      <div className="wf-document" key={doc.id}>
        <div>
          <strong>{doc.original_name || 'Dokumen PDF'}</strong>
          <p>
            {fileSize(doc.size_bytes)} · Versi {doc.version} ·{' '}
            {doc.uploaded_by_name || 'Anggota tim'}
          </p>
          {doc.scan_status === 'infected' && (
            <p className="wf-danger">
              File ditandai bermasalah. Ganti dengan dokumen yang valid.
            </p>
          )}
        </div>
        <div className="wf-actions">
          <button type="button" onClick={() => setViewing(doc)}>
            Lihat PDF
          </button>
          {editable && (
            <button
              type="button"
              onClick={() =>
                setUpload({ docType: doc.doc_type, replacing: doc })
              }
              aria-label={`Ganti ${doc.original_name}`}
            >
              Ganti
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
          {isTypedStage ? 'Checklist dokumen wajib' : 'Dokumen form'}
        </h2>
        <span>
          {stage.checklist.completed_count}/{stage.checklist.required_count}{' '}
          lengkap
        </span>
      </div>
      <p className="wf-muted">
        {isTypedStage
          ? 'Lengkapi dokumen wajib sesuai daftar jenis dokumen form ini.'
          : `Unggah minimal satu PDF. Batas ${limits?.max_pdfs_per_form ?? 3} file untuk form ini.`}
      </p>
      {stage.past_hard_deadline && (
        <p className="wf-danger">
          Pengunggahan ditutup karena hard deadline telah terlewati.
        </p>
      )}
      {rows.map((item) => {
        const docs = stage.documents.filter(
          (doc) =>
            !isTypedStage ||
            (doc.doc_type === item.doc_type &&
              (item.member_id === null ||
                String(doc.member_id) === item.member_id)),
        )
        const individual = item.doc_type === 'individual_report'
        const ownReport =
          !individual || String(stage.my_member_id) === item.member_id
        const editable = canEdit && ownReport
        return (
          <div
            key={`${item.doc_type}:${item.member_id}`}
            className="wf-document-type"
          >
            {isTypedStage && (
              <div className="wf-title-row">
                <h3>
                  {docLabel(item.doc_type)}
                  {item.member_name ? ` · ${item.member_name}` : ''}
                </h3>
                <span
                  className={`wf-check${item.complete ? ' is-complete' : ''}`}
                >
                  {item.complete ? 'Lengkap' : 'Belum diunggah'}
                </span>
              </div>
            )}
            {docs.map((doc) => documentRow(doc, editable))}
            {!docs.length && (
              <p className="wf-muted">
                {individual && !ownReport && canEdit
                  ? 'Menunggu unggahan anggota ini.'
                  : 'Belum ada PDF.'}
              </p>
            )}
            {editable && (!isTypedStage ? !maxReached : !docs.length) && (
              <button
                type="button"
                onClick={() => setUpload({ docType: item.doc_type })}
              >
                Unggah {isTypedStage ? docLabel(item.doc_type) : 'PDF'}
              </button>
            )}
          </div>
        )
      })}
      {canEdit && maxReached && (
        <p className="wf-muted">
          Batas file tercapai. Gunakan Ganti untuk memperbarui dokumen.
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
            Versi sebelumnya ({stage.archived_documents.length})
          </summary>
          {stage.archived_documents.map((doc) => documentRow(doc, false))}
        </details>
      )}
      {viewing && (
        <Suspense fallback={<p role="status">Memuat PDF viewer…</p>}>
          <PdfViewer document={viewing} onClose={() => setViewing(null)} />
        </Suspense>
      )}
    </section>
  )
}
