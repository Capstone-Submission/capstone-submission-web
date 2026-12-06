export const GENERAL_FORM_DOCUMENT_TYPE = 'form_pdf'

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

export const CONFIGURABLE_DOCUMENT_TYPES = Object.freeze([
  {
    key: GENERAL_FORM_DOCUMENT_TYPE,
    label: 'Dokumen PDF Form (Umum)',
    scope: 'general',
  },
  {
    key: 'group_report',
    label: 'Group Report',
    scope: 'group',
  },
  {
    key: 'individual_report',
    label: 'Individual Report (per anggota)',
    scope: 'per_member',
  },
  {
    key: 'defense_clearance',
    label: 'Defense Clearance',
    scope: 'group',
  },
  {
    key: 'turnitin_result',
    label: 'Turnitin Result',
    scope: 'group',
  },
  {
    key: 'validated_consultation_sheet',
    label: 'Validated Consultation Sheet (PUIS)',
    scope: 'group',
  },
  {
    key: 'chatgpt_zero_result',
    label: 'ChatGPT Zero Result',
    scope: 'group',
  },
  {
    key: 'ppt_defense',
    label: 'PPT Defense',
    scope: 'group',
  },
  {
    key: 'poster',
    label: 'Poster',
    scope: 'group',
  },
  {
    key: 'installation_guide',
    label: 'Installation Guide',
    scope: 'group',
  },
  {
    key: 'user_guide_manual',
    label: 'User Guide Manual',
    scope: 'group',
  },
])

export const ALLOWED_REQUIRED_DOCUMENT_TYPES = Object.freeze([
  GENERAL_FORM_DOCUMENT_TYPE,
  ...FINAL_DOCUMENT_TYPES,
])

const BUILTIN_DOC_TYPE_MAP = new Map(
  CONFIGURABLE_DOCUMENT_TYPES.map((item) => [item.key, item]),
)

export function buildConfigurableDocumentTypes(documentLimits = null) {
  if (documentLimits == null) {
    return [...CONFIGURABLE_DOCUMENT_TYPES]
  }
  const result = [BUILTIN_DOC_TYPE_MAP.get(GENERAL_FORM_DOCUMENT_TYPE)]
  const seen = new Set([GENERAL_FORM_DOCUMENT_TYPE])
  for (const [key, rule] of Object.entries(documentLimits || {})) {
    if (seen.has(key)) continue
    seen.add(key)
    const builtin = BUILTIN_DOC_TYPE_MAP.get(key)
    result.push({
      key,
      label: rule?.label || builtin?.label || key,
      scope: builtin?.scope || 'group',
      is_custom: !builtin,
    })
  }
  return result
}

export function isGenericFormDocType(docType) {
  return docType === GENERAL_FORM_DOCUMENT_TYPE || /^form_\d+$/.test(docType)
}

export function defaultRequiredDocuments(stageNo) {
  if (Number(stageNo) === 5) return [...FINAL_DOCUMENT_TYPES]
  if (Number(stageNo) === 6) return ['group_report', 'individual_report']
  return [GENERAL_FORM_DOCUMENT_TYPE]
}

export function resolveRequiredDocuments(stageNo, configured = null) {
  if (configured == null) {
    return defaultRequiredDocuments(stageNo)
  }
  if (!Array.isArray(configured)) {
    return defaultRequiredDocuments(stageNo)
  }
  const seen = new Set()
  const result = []
  for (const raw of configured) {
    const normalized = isGenericFormDocType(raw)
      ? GENERAL_FORM_DOCUMENT_TYPE
      : String(raw)
    if (!seen.has(normalized)) {
      seen.add(normalized)
      result.push(normalized)
    }
  }
  return result
}

export function documentChecklist(
  stageNo,
  documents,
  members,
  configuredRequired = null,
) {
  const active = documents.filter((doc) => doc.status === 'active')
  const requiredTypes = resolveRequiredDocuments(stageNo, configuredRequired)
  const typedSet = new Set(
    requiredTypes.filter((type) => !isGenericFormDocType(type)),
  )

  const required = requiredTypes.flatMap((type) => {
    if (isGenericFormDocType(type)) {
      return [{ doc_type: `form_${stageNo}`, member_id: null, isGeneric: true }]
    }
    if (type === 'individual_report') {
      return members.map((member) => ({
        doc_type: type,
        member_id: String(member.member_id),
        member_name: member.name,
        isGeneric: false,
      }))
    }
    return [{ doc_type: type, member_id: null, isGeneric: false }]
  })

  const items = required.map(({ isGeneric, ...item }) => ({
    ...item,
    complete: active.some((doc) => {
      if (doc.scan_status === 'infected') return false
      if (isGeneric) return !typedSet.has(doc.doc_type)
      return (
        doc.doc_type === item.doc_type &&
        (item.member_id === null || String(doc.member_id) === item.member_id)
      )
    }),
  }))

  const complete =
    requiredTypes.length === 0
      ? true
      : items.length > 0 && items.every((item) => item.complete)

  return {
    items,
    complete,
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
