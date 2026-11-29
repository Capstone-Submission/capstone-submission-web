export const FINAL_DOCUMENT_TYPES = [
  'individual_report',
  'group_report',
  'defense_clearance',
  'turnitin_result',
  'validated_consultation_sheet',
  'chatgpt_zero_result',
  'ppt_defense',
  'poster',
  'installation_guide',
  'user_guide_manual',
]

export function documentChecklist(stageNo, documents, members) {
  const active = documents.filter((doc) => doc.status === 'active')
  const required =
    stageNo === 5
      ? FINAL_DOCUMENT_TYPES.flatMap((type) =>
          type === 'individual_report'
            ? members.map((member) => ({
                doc_type: type,
                member_id: String(member.member_id),
                member_name: member.name,
              }))
            : [{ doc_type: type, member_id: null }],
        )
      : [{ doc_type: `form_${stageNo}`, member_id: null }]
  const items = required.map((item) => ({
    ...item,
    complete: active.some(
      (doc) =>
        doc.scan_status !== 'infected' &&
        (stageNo < 5 ||
          (doc.doc_type === item.doc_type &&
            (item.member_id === null ||
              String(doc.member_id) === item.member_id))),
    ),
  }))
  return {
    items,
    complete: items.length > 0 && items.every((item) => item.complete),
    completed_count: items.filter((item) => item.complete).length,
    required_count: items.length,
  }
}

export function uploadLimits(settings = {}) {
  return {
    max_pdfs_per_form: settings.max_pdfs_per_form ?? 3,
    total_project_mb: settings.total_project_mb ?? 300,
    max_upload_mb: 100,
    document_limits: settings.document_limits ?? {},
  }
}
