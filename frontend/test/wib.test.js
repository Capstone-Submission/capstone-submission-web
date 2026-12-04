import { test } from 'node:test'
import assert from 'node:assert/strict'
import { addDaysWibInput, isoToWibInput, wibInputToIso } from '../src/admin/wib.js'

test('addDaysWibInput defaults hard deadline to +7 days in WIB timezone', () => {
  const softInput = '2026-12-01T23:59'
  const hardInput = addDaysWibInput(softInput)
  assert.equal(hardInput, '2026-12-08T23:59')
  assert.equal(wibInputToIso(hardInput), '2026-12-08T16:59:00.000Z')
  assert.equal(isoToWibInput('2026-12-08T16:59:00.000Z'), hardInput)
  assert.equal(addDaysWibInput(''), '')
})
