import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  buildConfigurableDocumentTypes,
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

test('Form 6 configured for Group Report and Individual Report requires group report and every member report', () => {
  const configured = ['group_report', 'individual_report']
  const onlyGroup = documentChecklist(
    6,
    [document('group_report')],
    members,
    configured,
  )
  assert.equal(onlyGroup.required_count, 3)
  assert.equal(onlyGroup.completed_count, 1)
  assert.equal(onlyGroup.complete, false)

  const partial = documentChecklist(
    6,
    [document('group_report'), document('individual_report', '1')],
    members,
    configured,
  )
  assert.equal(partial.completed_count, 2)
  assert.equal(partial.complete, false)

  const complete = documentChecklist(
    6,
    [
      document('group_report'),
      document('individual_report', '1'),
      document('individual_report', '2'),
    ],
    members,
    configured,
  )
  assert.equal(complete.completed_count, 3)
  assert.equal(complete.complete, true)

  const withInfected = documentChecklist(
    6,
    [
      document('group_report'),
      document('individual_report', '1'),
      document('individual_report', '2', 'active', 'infected'),
    ],
    members,
    configured,
  )
  assert.equal(withInfected.complete, false)
})

test('custom required_documents per form overrides defaults including empty checklists', () => {
  const subset = documentChecklist(
    5,
    [document('poster'), document('ppt_defense')],
    members,
    ['poster', 'ppt_defense'],
  )
  assert.equal(subset.required_count, 2)
  assert.equal(subset.complete, true)

  const empty = documentChecklist(4, [], members, [])
  assert.equal(empty.required_count, 0)
  assert.equal(empty.complete, true)
})

test('buildConfigurableDocumentTypes reflects custom labels, custom types, and deleted built-ins', () => {
  const types = buildConfigurableDocumentTypes({
    poster: { label: 'Poster Pameran', max_mb: 10, extensions: ['pdf'] },
    sertifikat_hki: { label: 'Sertifikat HKI', max_mb: 15, extensions: ['pdf'] },
  })
  assert.ok(types.some((t) => t.key === 'form_pdf'))
  const poster = types.find((t) => t.key === 'poster')
  assert.ok(poster)
  assert.equal(poster.label, 'Poster Pameran')
  assert.equal(poster.is_custom, false)
  const custom = types.find((t) => t.key === 'sertifikat_hki')
  assert.ok(custom)
  assert.equal(custom.label, 'Sertifikat HKI')
  assert.equal(custom.is_custom, true)
  assert.equal(types.some((t) => t.key === 'group_report'), false)

  const fallback = buildConfigurableDocumentTypes(null)
  assert.ok(fallback.some((t) => t.key === 'group_report'))
})
