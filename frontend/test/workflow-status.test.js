import { test } from 'node:test'
import assert from 'node:assert/strict'
import { advisorGroupStatus } from '../src/workflow/labels.js'

test('advisor group status follows the first active form that is not approved', () => {
  assert.equal(
    advisorGroupStatus({
      status: 'draft',
      stages: [
        { is_active: true, status: 'approved' },
        { is_active: true, status: 'revision_needed' },
        { is_active: true, status: 'not_started' },
      ],
    }),
    'revision_needed',
  )
})

test('advisor group status falls back to project status after active forms are approved', () => {
  assert.equal(
    advisorGroupStatus({
      status: 'published',
      stages: [{ is_active: true, status: 'approved' }],
    }),
    'published',
  )
})
