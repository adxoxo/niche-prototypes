export const triagePath = '/api/maintenance-desk/triage'
export const publicDeskHost = 'realest.aquryu.space'

const sources = ['report', 'water', 'hazard'] as const
export type Draft = { category: 'plumbing'; sourceFields: (typeof sources[number])[] }

export function parseDraft(value: unknown): Draft | null {
  if (!value || typeof value !== 'object') return null
  const draft = value as Partial<Draft>
  if (Object.keys(draft).sort().join(',') !== 'category,sourceFields') return null
  // The endpoint only accepts the sink-leak fixture.
  if (draft.category !== 'plumbing' || !Array.isArray(draft.sourceFields)) return null
  if (!draft.sourceFields.includes('report') || !draft.sourceFields.every((field) => sources.includes(field)) ||
    new Set(draft.sourceFields).size !== draft.sourceFields.length) return null
  return { category: draft.category, sourceFields: draft.sourceFields }
}
