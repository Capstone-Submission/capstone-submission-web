import { test } from 'node:test'
import assert from 'node:assert/strict'
import { getReleaseYear } from '../src/projectYear.js'

test('release year comes from the ending year of the academic year', () => {
  assert.equal(getReleaseYear({ academic_year: '2025/2026' }), 2026)
})

test('explicit release year takes precedence over the academic year', () => {
  assert.equal(
    getReleaseYear({
      release_year: 2027,
      academic_year: '2025/2026',
    }),
    2027,
  )
})
