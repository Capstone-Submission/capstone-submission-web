import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  documentChecklist,
  FINAL_DOCUMENT_TYPES,
} from '../src/document-checklist.js'

const members = [
  { member_id: '1', name: 'Leader' },
  { member_id: '2', name: 'Member' },
]
const document = (
  doc_type,
  member_id = null,
  status = 'active',
  scan_status = 'pending',
) => ({ doc_type, member_id, status, scan_status })

test('Form 5 requires each final type and an individual report from every member', () => {
  const docs = FINAL_DOCUMENT_TYPES.map((type) =>
    document(type, type === 'individual_report' ? '1' : null),
  )
  const result = documentChecklist(5, docs, members)
  assert.equal(result.complete, false)
  assert.equal(result.required_count, 11)
  assert.deepEqual(
    result.items.filter((item) => !item.complete).map((item) => item.member_id),
    ['2'],
  )
  docs.push(document('individual_report', '2'))
  assert.equal(documentChecklist(5, docs, members).complete, true)
  docs.find((doc) => doc.doc_type === 'poster').status = 'archived'
  assert.equal(documentChecklist(5, docs, members).complete, false)
})

test('archived, infected and unrelated PDFs cannot fill the final checklist', () => {
  const result = documentChecklist(
    5,
    [
      document('poster', null, 'archived'),
      document('group_report', null, 'active', 'infected'),
      document('form_5'),
    ],
    members,
  )
  assert.equal(result.completed_count, 0)
})

test('Forms 1 to 4 accept a current PDF attachment and ignore archived files', () => {
  assert.equal(documentChecklist(1, [], members).complete, false)
  assert.equal(
    documentChecklist(2, [document('custom_attachment')], members).complete,
    true,
  )
  assert.equal(
    documentChecklist(3, [document('form_3', null, 'archived')], members)
      .complete,
    false,
  )
})
