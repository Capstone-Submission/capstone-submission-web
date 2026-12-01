export const stageTitles = {
  1: 'Proposal',
  2: 'System Analysis',
  3: 'Design',
  4: 'Implementation',
  5: 'Conclusion & Final Documents',
}
export const stageDescriptions = {
  1: 'Problem formulation, problem analysis, pemilihan solusi dan skenario, serta development effort.',
  2: 'Existing dan proposed system, deskripsi produk, analisis kebutuhan, diagram use case/activity/class, dan alternatif solusi.',
  3: 'Software architecture, ERD/data design, interface design, serta hardware dan software interface.',
  4: 'Implementasi, black-box testing, component cost analysis, dan manual/user guide.',
  5: 'Conclusion dan future works, client feedback, serta video promosi. Checklist dokumen akhir tetap wajib dilengkapi.',
}
export const statusLabels = {
  not_started: 'Belum mulai',
  draft: 'Draft',
  submitted: 'Menunggu review',
  revision_needed: 'Perlu revisi',
  resubmitted: 'Diajukan ulang',
  approved: 'Disetujui',
  published: 'Terbit',
}
export function advisorGroupStatus(group) {
  const activeStage = group.stages.find(
    (stage) => stage.is_active && stage.status !== 'approved',
  )
  return activeStage?.status || group.status
}
export const documentLabels = {
  individual_report: 'Individual Report',
  group_report: 'Group Report',
  defense_clearance: 'Defense Clearance',
  turnitin_result: 'Turnitin Result',
  validated_consultation_sheet: 'Validated Consultation Sheet (PUIS)',
  chatgpt_zero_result: 'ChatGPT Zero Result',
  ppt_defense: 'PPT Defense',
  poster: 'Poster',
  installation_guide: 'Installation Guide',
  user_guide_manual: 'User Guide Manual',
}
export function fileSize(bytes) {
  return (
    new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 }).format(
      Number(bytes || 0) / 1024 / 1024,
    ) + ' MB'
  )
}
export function lockedMessage(stage) {
  if (stage.locked_reason === 'NOT_ANNOUNCED') {
    return 'Form belum diumumkan oleh Admin.'
  }
  if (stage.locked_reason === 'PEER_REVIEW_INCOMPLETE') {
    return 'Semua anggota kelompok harus menyelesaikan peer review sebelum form ini terbuka.'
  }
  return 'Form sebelumnya perlu disetujui Advisor terlebih dahulu.'
}
