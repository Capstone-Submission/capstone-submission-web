import { test } from 'node:test'
import assert from 'node:assert/strict'
import { getStageActivity } from '../src/workflow/activity.js'

test('stage activity is shown newest first across comments and status history', () => {
  const activity = getStageActivity({
    comments: [
      { id: '1', created_at: '2026-11-20T08:00:00.000Z' },
      { id: '2', created_at: '2026-11-22T08:00:00.000Z' },
    ],
    history: [
      { id: '3', created_at: '2026-11-21T08:00:00.000Z' },
    ],
  })

  assert.deepEqual(
    activity.map(({ type, item }) => [type, item.id]),
    [
      ['comment', '2'],
      ['history', '3'],
      ['comment', '1'],
    ],
  )
})

test('decision attachments stay with their history entry instead of appearing as comments', () => {
  const activity = getStageActivity({
    comments: [
      {
        id: '4',
        status_history_id: '3',
        created_at: '2026-11-21T08:00:00.000Z',
        attachment: { original_name: 'revision.png' },
      },
    ],
    history: [{ id: '3', created_at: '2026-11-21T08:00:00.000Z' }],
  })

  assert.equal(activity.length, 1)
  assert.equal(activity[0].type, 'history')
  assert.equal(activity[0].attachment.id, '4')
})
