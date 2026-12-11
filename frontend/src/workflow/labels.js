export const stageTitles = {
  1: 'Proposal',
  2: 'System Analysis',
  3: 'Design',
  4: 'Implementation',
  5: 'Conclusion & Final Documents',
  6: 'Group Report & Individual Reports',
}
export const stageDescriptions = {
  1: 'Problem formulation, problem analysis, solution selection, scenarios, and development effort.',
  2: 'Existing and proposed systems, product description, requirements analysis, use case/activity/class diagrams, and alternative solutions.',
  3: 'Software architecture, ERD and data design, interface design, and hardware and software interfaces.',
  4: 'Implementation, black-box testing, component cost analysis, and the manual or user guide.',
  5: 'Conclusion and future work, client feedback, and promotional video. The final document checklist is required.',
  6: 'Submit the configured Group Report and an Individual Report from every team member.',
}
export const statusLabels = {
  not_started: 'Not started',
  draft: 'Draft',
  submitted: 'Awaiting review',
  revision_needed: 'Revision needed',
  resubmitted: 'Resubmitted',
  approved: 'Approved',
  published: 'Published',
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
    new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 }).format(
      Number(bytes || 0) / 1024 / 1024,
    ) + ' MB'
  )
}
export function lockedMessage(stage) {
  if (stage.locked_reason === 'NOT_ANNOUNCED') {
    return 'This form has not been announced by an Admin.'
  }
  if (stage.locked_reason === 'STATEMENT_LETTER_NOT_APPROVED') {
    const max = stage.statement_letter_gate?.max_stage_no
    return `Your statement letter must be approved by the Advisor before this form opens${
      max != null ? ` (forms are open only up to Form ${max} until then)` : ''
    }.`
  }
  if (stage.locked_reason === 'PEER_REVIEW_INCOMPLETE') {
    return 'Every team member must complete peer review before this form opens.'
  }
  return 'The previous form must be approved by the Advisor first.'
}
