export { apiRequest as adminRequest } from '../api.js'

export const roleNames = {
  student: 'Student',
  staff: 'Staff / Advisor',
  super_admin: 'Super Admin',
}
export const statusNames = {
  draft: 'Draft',
  submitted: 'Submitted',
  revision_needed: 'Revision needed',
  resubmitted: 'Resubmitted',
  approved: 'Approved',
  published: 'Published',
}

export function queryString(values) {
  return new URLSearchParams(
    Object.entries(values).filter(
      ([, value]) => value !== '' && value !== undefined,
    ),
  ).toString()
}

export function formatDate(value) {
  return new Intl.DateTimeFormat('en-US', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value))
}
