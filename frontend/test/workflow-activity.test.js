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
