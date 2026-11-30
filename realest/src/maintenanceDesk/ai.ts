import { report } from './fixtures'
import { isKnownAnswer, type Answers } from './workflow'

import { parseDraft, publicDeskHost, triagePath, type Draft } from './triage-contract'

export type TriageDraft = Draft & { summary: string; source: 'haiku' | 'fallback' }

function canonicalSummary(answers: Answers): string {
  const facts = ['Water leak under the kitchen sink, Unit 2B.']
  if (isKnownAnswer(answers.water)) {
    facts.push(answers.water === 'yes' ? 'Water is still flowing.' : 'The water has stopped.')
  }
  if (isKnownAnswer(answers.hazard)) {
    facts.push(answers.hazard === 'yes' ? 'The tenant reported a hazard.' : 'The tenant reported no electrical risk or flooding.')
  }
  return facts.join(' ')
}

function fallback(answers: Answers): TriageDraft {
  const sourceFields: Draft['sourceFields'] = ['report']
  if (isKnownAnswer(answers.water)) sourceFields.push('water')
  if (isKnownAnswer(answers.hazard)) sourceFields.push('hazard')
  return { summary: canonicalSummary(answers), category: 'plumbing', sourceFields, source: 'fallback' }
}

export async function requestDraft(answers: Answers, send = fetch): Promise<TriageDraft> {
  if (!isKnownAnswer(answers.water) || !isKnownAnswer(answers.hazard) || answers.hazard === 'yes') return fallback(answers)
  try {
    const publicSample = globalThis.location?.hostname === publicDeskHost && answers.water === 'yes'
    if (import.meta.env.DEV || publicSample) {
      const response = await send(triagePath, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reportId: report.id, ...answers }),
        signal: AbortSignal.timeout(publicSample ? 11000 : 4500),
      })
      const draft = response.ok ? parseDraft(await response.json()) : null
      if (draft) return { ...draft, summary: canonicalSummary(answers), source: 'haiku' }
    }
  } catch {
    // The fixture draft is available locally even if the endpoint is offline.
  }
  return fallback(answers)
}
