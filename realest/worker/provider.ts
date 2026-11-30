import { report, units } from '../src/maintenanceDesk/fixtures'
import { parseDraft } from '../src/maintenanceDesk/triage-contract'
import { isKnownAnswer } from '../src/maintenanceDesk/workflow'

const fixtureUnit = units.find((unit) => unit.id === report.unitId)
const system = 'Classify the fictional tenant report and cite the supplied fields you used, including report. Return only a category and source references. Do not repeat the facts or suggest an action.'
const format = {
  type: 'json_schema',
  schema: {
    type: 'object',
    properties: {
      category: { type: 'string', enum: ['plumbing', 'electrical', 'access', 'other'] },
      sourceFields: { type: 'array', items: { type: 'string', enum: ['report', 'water', 'hazard'] } },
    },
    required: ['category', 'sourceFields'],
    additionalProperties: false,
  },
}

export function parseFixture(value: unknown) {
  if (!value || typeof value !== 'object' || Object.keys(value).sort().join(',') !== 'hazard,reportId,water') return null
  const input = value as { reportId?: unknown; water?: unknown; hazard?: unknown }
  if (input.reportId !== report.id || !isKnownAnswer(input.water) || input.hazard !== 'no' || !fixtureUnit) return null
  return { report: report.text, water: input.water, hazard: input.hazard, unit: fixtureUnit.label, attachmentPresent: true }
}

type Fixture = NonNullable<ReturnType<typeof parseFixture>>

export async function fetchDraft(input: Fixture, key: string, send = fetch, timeout = 3500) {
  try {
    const response = await send('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      signal: AbortSignal.timeout(timeout),
      // Inspect the response without following a redirect with the credential.
      redirect: 'manual',
      body: JSON.stringify({
        model: 'claude-haiku-5-5',
        max_tokens: 256,
        thinking: { type: 'disabled' },
        output_config: { format },
        system,
        messages: [{ role: 'user', content: JSON.stringify(input) }],
      }),
    })
    if (!response.ok) return null
    const result = await response.json() as { stop_reason?: string; content?: { type: string; text?: string }[] }
    const block = result.content?.find((part) => part.type === 'text')
    return result.stop_reason === 'end_turn' && block?.text ? parseDraft(JSON.parse(block.text)) : null
  } catch {
    return null
  }
}
