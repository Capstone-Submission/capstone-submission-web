import test from 'node:test'
import assert from 'node:assert/strict'
import {
  defaultFormFields,
  formFieldsSchema,
  validateFormFieldValues,
} from '../src/form-fields.js'

test('default form definitions preserve the current Stage 1 and Stage 5 inputs', () => {
  assert.deepEqual(
    defaultFormFields(1).map((field) => field.key),
    ['team_name', 'overview', 'summary'],
  )
  assert.equal(defaultFormFields(1)[0].required, true)
  assert.equal(defaultFormFields(5).find((field) => field.key === 'github_url').required, true)
})

test('form field schemas reject duplicate keys and invalid multiple-choice options', () => {
  const duplicate = formFieldsSchema.safeParse([
    { key: 'custom_a', label: 'First', type: 'short_text' },
    { key: 'custom_a', label: 'Second', type: 'short_text' },
  ])
  assert.equal(duplicate.success, false)

  const invalidChoices = formFieldsSchema.safeParse([
    {
      key: 'custom_choice',
      label: 'Choose',
      type: 'multiple_choice',
      options: ['Only one'],
    },
  ])
  assert.equal(invalidChoices.success, false)
})

test('configured fields validate submitted values without requiring drafts to be complete', () => {
  const fields = [
    { key: 'name', label: 'Name', type: 'short_text', required: true },
    {
      key: 'choices',
      label: 'Choices',
      type: 'multiple_choice',
      required: true,
      options: ['A', 'B'],
    },
    { key: 'website', label: 'Website', type: 'url', required: false },
  ]

  assert.deepEqual(validateFormFieldValues(fields, {}), [])
  assert.deepEqual(
    validateFormFieldValues(fields, {}, { checkRequired: true }).map(
      (issue) => issue.field,
    ),
    ['name', 'choices'],
  )
  assert.deepEqual(
    validateFormFieldValues(fields, {
      name: 'Team',
      choices: ['A', 'Unknown'],
      website: 'ftp://invalid.example',
    }).map((issue) => issue.field),
    ['choices', 'website'],
  )
})

test('configured scalar field types reject values outside their input shape', () => {
  const fields = [
    { key: 'short', label: 'Short', type: 'short_text' },
    { key: 'long', label: 'Long', type: 'long_text' },
    { key: 'count', label: 'Count', type: 'number' },
    { key: 'date', label: 'Date', type: 'date' },
    { key: 'confirmed', label: 'Confirmed', type: 'checkbox' },
  ]

  assert.deepEqual(
    validateFormFieldValues(fields, {
      short: 'Team',
      long: 'Details',
      count: '42',
      date: '2026-02-28',
      confirmed: true,
    }),
    [],
  )

  assert.deepEqual(
    validateFormFieldValues(fields, {
      short: 'x'.repeat(151),
      long: 'x'.repeat(5001),
      count: 'not a number',
      date: '2026-02-31',
      confirmed: 'yes',
    }).map((issue) => issue.field),
    ['short', 'long', 'count', 'date', 'confirmed'],
  )
})
