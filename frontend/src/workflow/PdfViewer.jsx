import { useEffect, useId, useRef, useState } from 'react'
import * as pdfjs from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { apiBlob } from '../api.js'
import { Feedback } from './components.jsx'

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl

export default function PdfViewer({ document: file, filePath, onClose }) {
  const dialog = useRef(null)
  const canvas = useRef(null)
  const container = useRef(null)
  const titleId = useId()
  const [loaded, setLoaded] = useState(null)
  const [error, setError] = useState(null)
  const [pageNo, setPageNo] = useState(1)
  const [zoom, setZoom] = useState(1)
  const [width, setWidth] = useState(700)
  const [rendered, setRendered] = useState(null)
  const [text, setText] = useState('')
  const [attempt, setAttempt] = useState(0)
  const renderKey = `${pageNo}:${zoom}:${width}:${attempt}`

  useEffect(() => {
    const element = dialog.current
    element.showModal()
    const observer = new ResizeObserver(([entry]) =>
      setWidth(Math.max(100, entry.contentRect.width - 32)),
    )
    observer.observe(container.current)
    return () => {
      observer.disconnect()
      element.close()
    }
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    let task, url
    apiBlob(filePath || `/documents/${file.id}/file`, { signal: controller.signal })
      .then(async (blob) => {
        const data = new Uint8Array(await blob.arrayBuffer())
        if (controller.signal.aborted) return
        task = pdfjs.getDocument({
          data,
          isEvalSupported: false,
          useSystemFonts: true,
        })
        const pdf = await task.promise
        if (controller.signal.aborted) return
        url = URL.createObjectURL(blob)
        setLoaded({ pdf, url })
        setError(null)
      })
      .catch((failure) => {
        if (!controller.signal.aborted) setError(failure)
      })
    return () => {
      controller.abort()
      void task?.destroy()
      if (url) URL.revokeObjectURL(url)
    }
  }, [file.id, filePath, attempt])

  useEffect(() => {
    if (!loaded) return
    let cancelled = false,
      renderTask
    loaded.pdf
      .getPage(pageNo)
      .then(async (page) => {
        if (cancelled) return
        const natural = page.getViewport({ scale: 1 })
        const viewport = page.getViewport({
          scale: Math.min(width / natural.width, 1.4) * zoom,
        })
        const ratio = Math.min(window.devicePixelRatio || 1, 2)
        const element = canvas.current
        element.width = Math.floor(viewport.width * ratio)
        element.height = Math.floor(viewport.height * ratio)
        element.style.width = `${viewport.width}px`
        element.style.height = `${viewport.height}px`
        renderTask = page.render({
          canvasContext: element.getContext('2d'),
          viewport,
          transform: ratio === 1 ? undefined : [ratio, 0, 0, ratio, 0, 0],
        })
        await renderTask.promise
        const content = await page.getTextContent()
        if (!cancelled) {
          setText(content.items.map((item) => item.str || '').join(' '))
          setRendered(renderKey)
        }
      })
      .catch((failure) => {
        if (!cancelled && failure.name !== 'RenderingCancelledException')
          setError(failure)
      })
    return () => {
      cancelled = true
      renderTask?.cancel()
    }
  }, [loaded, pageNo, zoom, width, renderKey])

  return (
    <dialog
      ref={dialog}
      className="wf-pdf-dialog"
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
    >
      <header className="wf-pdf-heading">
        <div>
          <span className="wf-eyebrow">PDF viewer</span>
          <h2 id={titleId}>{file.original_name || 'PDF document'}</h2>
        </div>
        <button type="button" onClick={onClose}>
          Close
        </button>
      </header>
      <Feedback error={error} retry={() => setAttempt((value) => value + 1)} />
      {!loaded && !error && <p role="status">Loading PDF…</p>}
      {loaded && (
        <div className="wf-pdf-toolbar" aria-label="PDF controls">
          <button
            type="button"
            disabled={pageNo <= 1}
            onClick={() => setPageNo((value) => value - 1)}
          >
            Previous
          </button>
          <span aria-live="polite">
            Page {pageNo} / {loaded.pdf.numPages}
          </span>
          <button
            type="button"
            disabled={pageNo >= loaded.pdf.numPages}
            onClick={() => setPageNo((value) => value + 1)}
          >
            Next
          </button>
          <label>
            Zoom{' '}
            <select
              value={zoom}
              onChange={(event) => setZoom(Number(event.target.value))}
            >
              <option value={0.75}>75%</option>
              <option value={1}>100%</option>
              <option value={1.25}>125%</option>
              <option value={1.5}>150%</option>
            </select>
          </label>
          <a
            className="wf-button"
            href={loaded.url}
            download={file.original_name || 'document.pdf'}
          >
            Download PDF
          </a>
        </div>
      )}
      <div
        ref={container}
        className="wf-pdf-canvas"
        tabIndex={0}
        role="region"
        aria-label="PDF page, use arrow keys to scroll"
        aria-busy={!!loaded && rendered !== renderKey}
      >
        {loaded && rendered !== renderKey && !error && (
          <p role="status">Rendering page…</p>
        )}
        <canvas
          ref={canvas}
          aria-label={`PDF page ${pageNo} preview. Page text is available below.`}
        />
      </div>
      {text && (
        <details className="wf-pdf-text">
          <summary>Text for page {pageNo}</summary>
          <p>{text}</p>
        </details>
      )}
    </dialog>
  )
}
