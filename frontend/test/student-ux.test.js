import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import {
  stageDescriptions,
  stageTitles,
  statusLabels,
} from '../src/workflow/labels.js'

test('student labels cover the configured Form 6 workflow in English', () => {
  assert.equal(stageTitles[6], 'Group Report & Individual Reports')
  assert.match(stageDescriptions[6], /Individual Report/)
  assert.equal(statusLabels.not_started, 'Not started')
  assert.equal(statusLabels.revision_needed, 'Revision needed')
})

test('student UI keeps member upload and form editing boundaries visible', async () => {
  const [form, documents, css] = await Promise.all([
    readFile(new URL('../src/workflow/StudentForm.jsx', import.meta.url), 'utf8'),
    readFile(new URL('../src/workflow/DocumentList.jsx', import.meta.url), 'utf8'),
    readFile(new URL('../src/workflow/workflow.css', import.meta.url), 'utf8'),
  ])
  assert.match(form, /Only the group leader can edit or submit group forms/)
  assert.match(documents, /canUploadOwnReport/)
  assert.match(documents, /item\.doc_type === 'individual_report'/)
  assert.match(css, /@media \(max-width: 599px\)/)
})

test('advisor review keeps comment attachments and decisions in the wide bottom area', async () => {
  const [review, css] = await Promise.all([
    readFile(new URL('../src/workflow/AdvisorReview.jsx', import.meta.url), 'utf8'),
    readFile(new URL('../src/workflow/workflow.css', import.meta.url), 'utf8'),
  ])
  assert.match(review, /FormData\(\)/)
  assert.match(review, /accept="\.pdf,\.png,\.jpg/)
  assert.match(review, /value="request-revision"/)
  assert.match(review, /value="approve"/)
  assert.match(review, /const submittedAction = reviewable \? action : 'comment'/)
  assert.match(review, /function ApprovalConfirmation/)
  assert.match(review, /className="wf-approval-dialog"/)
  assert.match(review, /Are you sure you want to approve this form\?/)
  assert.match(review, /wf-review-action-\$\{action\}/)
  assert.match(review, /ReviewAttachmentPreview/)
  assert.match(review, /URL\.createObjectURL\(file\)/)
  assert.match(review, /setRevisionNoteShake\(\(attempt\) => attempt \+ 1\)/)
  assert.match(review, /Describe the items to revise before submitting/)
  assert.match(review, /onClick=\{handleReviewSubmitClick\}/)
  assert.match(review, /aria-invalid=/)
  assert.match(review, /wf-review-bottom/)
  assert.match(css, /\.wf-review-bottom \{/)
  assert.match(css, /\.wf-comment-attachment \{/)
  assert.match(css, /\.wf-review-action-comment/)
  assert.match(css, /\.wf-review-action-request-revision/)
  assert.match(css, /\.wf-review-action-approve/)
  assert.match(css, /\.wf-review-form > button\.wf-review-submit\.wf-review-submit-comment:hover/)
  assert.match(css, /\.wf-review-submit-request-revision:hover/)
  assert.match(css, /background-color: #1e3a8a !important/)
  assert.match(css, /background-color: #7f1d1d !important/)
  assert.match(css, /background-color: #[0-9a-f]{6} !important/)
  assert.match(css, /\.wf-review-attachment-preview/)
  assert.match(css, /@keyframes wf-review-note-shake/)
  assert.match(css, /textarea\[aria-invalid='true'\]/)
})
