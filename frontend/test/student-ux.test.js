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
  assert.match(review, /wf-review-bottom/)
  assert.match(css, /\.wf-review-bottom \{/)
  assert.match(css, /\.wf-comment-attachment \{/)
})
