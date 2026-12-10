import { z } from 'zod'

export const FORM_FIELD_TYPES = [
  'short_text',
  'long_text',
  'url',
  'number',
  'date',
  'checkbox',
  'multiple_choice',
]

export const DEFAULT_FORM_DESCRIPTIONS = Object.freeze({
  1: 'Problem formulation, problem analysis, solution selection, scenarios, and development effort.',
  2: 'Existing and proposed systems, product description, requirements analysis, use case/activity/class diagrams, and alternative solutions.',
  3: 'Software architecture, ERD and data design, interface design, and hardware and software interfaces.',
  4: 'Implementation, black-box testing, component cost analysis, and the manual or user guide.',
  5: 'Conclusion and future work, client feedback, and promotional video. The final document checklist is required.',
  6: 'Submit the configured Group Report and an Individual Report from every team member.',
})

const field = (key, label, type, required = false, placeholder = '') => ({
  key,
  label,
  type,
  required,
  placeholder,
  options: [],
})

export function defaultFormFields(stageNo) {
  const fields = [field('summary', 'Form notes', 'long_text')]
  if (Number(stageNo) === 1) {
    return [
      field('team_name', 'Team name', 'short_text', true),
      field('overview', 'Project overview', 'long_text', true),
      ...fields,
    ]
  }
  if (Number(stageNo) === 4) {
    return [
      ...fields,
      field('form4_video_url', 'Form 4 video URL', 'url'),
      field('youtube_url', 'YouTube URL', 'url'),
    ]
  }
  if (Number(stageNo) === 5) {
    return [
      ...fields,
      field('github_url', 'GitHub / Source Code URL', 'url', true),
    ]
  }
  return fields
}

export function normalizeFormFields(value, stageNo) {
  if (value == null) return defaultFormFields(stageNo)
  return Array.isArray(value) ? value : []
}

export function normalizeFormDescription(value, stageNo) {
  return value == null
    ? DEFAULT_FORM_DESCRIPTIONS[Number(stageNo)] || ''
    : value
}

export const formFieldSchema = z
  .strictObject({
    key: z.string().trim().min(1).max(80).regex(/^[a-z][a-z0-9_]*$/),
    label: z.string().trim().min(1).max(150),
    type: z.enum(FORM_FIELD_TYPES),
    required: z.boolean().default(false),
    placeholder: z.string().max(500).default(''),
    options: z.array(z.string().trim().min(1).max(150)).max(30).default([]),
  })
  .superRefine((item, context) => {
    if (item.type === 'multiple_choice' && item.options.length < 2) {
      context.addIssue({
        code: 'custom',
        path: ['options'],
        message: 'Multiple-choice fields need at least two options.',
      })
    }
    if (new Set(item.options).size !== item.options.length) {
      context.addIssue({
        code: 'custom',
        path: ['options'],
        message: 'Field options must be unique.',
      })
    }
    if (item.type !== 'multiple_choice' && item.options.length > 0) {
      context.addIssue({
        code: 'custom',
        path: ['options'],
        message: 'Only multiple-choice fields can have options.',
      })
    }
  })

export const formFieldsSchema = z
  .array(formFieldSchema)
  .max(50)
  .superRefine((fields, context) => {
    const keys = new Set()
    fields.forEach((item, index) => {
      if (keys.has(item.key)) {
        context.addIssue({
          code: 'custom',
          path: [index, 'key'],
          message: 'Field keys must be unique.',
        })
      }
      keys.add(item.key)
    })
  })

function isEmpty(item, value) {
  return (
    value == null ||
    value === '' ||
    (item.type === 'multiple_choice' &&
      Array.isArray(value) &&
      value.length === 0) ||
    (item.type === 'checkbox' && value === false)
  )
}

export function validateFormFieldValues(fields, values, { checkRequired = false } = {}) {
  const issues = []
  for (const item of fields) {
    const value = values[item.key]
    if (isEmpty(item, value)) {
      if (checkRequired && item.required) {
        issues.push({
          field: item.key,
          message: `${item.label} is required.`,
        })
      }
      continue
    }

    let valid = true
    switch (item.type) {
      case 'short_text':
        valid = typeof value === 'string' && value.length <= 150
        break
      case 'long_text':
        valid = typeof value === 'string' && value.length <= 5000
        break
      case 'url':
        valid =
          typeof value === 'string' &&
          value.length <= 500 &&
          /^https?:\/\//i.test(value)
        if (valid) {
          try {
            new URL(value)
          } catch {
            valid = false
          }
        }
        break
      case 'number':
        valid =
          (typeof value === 'number' || typeof value === 'string') &&
          String(value).trim() !== '' &&
          Number.isFinite(Number(value))
        break
      case 'date':
        if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
          const date = new Date(`${value}T00:00:00Z`)
          valid =
            !Number.isNaN(date.getTime()) &&
            date.toISOString().slice(0, 10) === value
        } else {
          valid = false
        }
        break
      case 'checkbox':
        valid = typeof value === 'boolean'
        break
      case 'multiple_choice':
        valid =
          Array.isArray(value) &&
          value.every(
            (option) =>
              typeof option === 'string' && item.options.includes(option),
          )
        break
      default:
        valid = false
    }
    if (!valid) {
      issues.push({
        field: item.key,
        message: `${item.label} has an invalid value.`,
      })
    }
  }
  return issues
}
