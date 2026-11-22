export { apiRequest as adminRequest } from '../api.js'

export const roleNames = {
  student: 'Mahasiswa',
  staff: 'Staff / Dosen',
  super_admin: 'Super Admin',
}
export const statusNames = {
  draft: 'Draft',
  submitted: 'Diajukan',
  under_review: 'Dalam review',
  revision_needed: 'Perlu revisi',
  resubmitted: 'Diajukan ulang',
  approved: 'Disetujui',
  published: 'Terbit',
}

export function queryString(values) {
  return new URLSearchParams(
    Object.entries(values).filter(
      ([, value]) => value !== '' && value !== undefined,
    ),
  ).toString()
}

export function formatDate(value) {
  return new Intl.DateTimeFormat('id-ID', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value))
}
