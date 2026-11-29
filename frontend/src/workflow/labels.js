export const stageTitles = {
  1: 'Proposal',
  2: 'Progress & SRS',
  3: 'Implementation',
  4: 'Testing & Video',
  5: 'Final Documents',
}
export const stageDescriptions = {
  1: 'Lengkapi ringkasan proyek dan unggah proposal kelompok.',
  2: 'Kumpulkan perkembangan proyek dan dokumen kebutuhan sistem.',
  3: 'Unggah dokumentasi implementasi dan hasil pengembangan.',
  4: 'Kumpulkan hasil pengujian dan tautan video demonstrasi.',
  5: 'Lengkapi sepuluh jenis dokumen akhir, termasuk laporan individu setiap anggota.',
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
  return stage.locked_reason === 'NOT_ANNOUNCED'
    ? 'Form belum diumumkan oleh Admin.'
    : 'Form sebelumnya perlu disetujui Advisor terlebih dahulu.'
}
