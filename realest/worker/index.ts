import { parseDraft, publicDeskHost, triagePath, type Draft } from '../src/maintenanceDesk/triage-contract'
import { fetchDraft, parseFixture } from './provider'

interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> }
  TRIAGE_DB: D1Database
  ANTHROPIC_API_KEY?: string
}

const dailyLimit = 2
const providerTimeout = 8000
const leaseDuration = 15000
const maxBodyBytes = 512

const reserveAttempt = `
  INSERT INTO maintenance_triage_daily (day, attempts, lease_until)
  VALUES (?, 1, ?)
  ON CONFLICT (day) DO UPDATE SET attempts = maintenance_triage_daily.attempts + 1,
    lease_until = excluded.lease_until
  WHERE maintenance_triage_daily.draft IS NULL
    AND maintenance_triage_daily.attempts < ?
    AND maintenance_triage_daily.lease_until <= ?
  RETURNING attempts
`

function reply(status: number, draft?: Draft, cache?: 'hit' | 'miss') {
  const headers = new Headers({
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'X-Robots-Tag': 'noindex, nofollow',
  })
  if (cache) headers.set('X-Maintenance-Draft-Cache', cache)
  return Response.json(draft ?? {}, { status, headers })
}

async function readFixture(request: Request) {
  const reader = request.body?.getReader()
  if (!reader) return null
  const decoder = new TextDecoder()
  let bytes = 0
  let body = ''
  while (true) {
    const { done, value } = await reader.read()
    if (done) return parseFixture(JSON.parse(body + decoder.decode()))
    bytes += value.byteLength
    if (bytes > maxBodyBytes) {
      await reader.cancel()
      return null
    }
    body += decoder.decode(value, { stream: true })
  }
}

async function cachedDraft(db: D1Database, day: string) {
  const row = await db.prepare('SELECT draft FROM maintenance_triage_daily WHERE day = ?').bind(day).first<{ draft: string | null }>()
  return row?.draft ? parseDraft(JSON.parse(row.draft)) : null
}

export async function handleTriage(request: Request, env: Env, send = fetch) {
  if (request.method !== 'POST') return reply(405)
  const origin = request.headers.get('Origin')
  const url = new URL(request.url)
  if (url.hostname !== publicDeskHost || origin !== url.origin) return reply(403)
  if (request.headers.get('Content-Type') !== 'application/json') return reply(415)
  let input
  try { input = await readFixture(request) } catch { return reply(400) }
  // Public inference is for the single preapproved report. Other answers use local rules.
  if (input?.water !== 'yes') return reply(400)
  if (!env.ANTHROPIC_API_KEY) return reply(503)

  try {
    const now = Date.now()
    const day = new Date(now).toISOString().slice(0, 10)
    const cached = await cachedDraft(env.TRIAGE_DB, day)
    if (cached) return reply(200, cached, 'hit')

    // This write reserves a daily attempt across all Worker instances before any provider call.
    const reservation = await env.TRIAGE_DB.prepare(reserveAttempt)
      .bind(day, now + leaseDuration, dailyLimit, now).first<{ attempts: number }>()
    if (!reservation) {
      const latest = await cachedDraft(env.TRIAGE_DB, day)
      return latest ? reply(200, latest, 'hit') : reply(429)
    }

    const draft = await fetchDraft(input, env.ANTHROPIC_API_KEY, send, providerTimeout)
    await env.TRIAGE_DB.prepare('UPDATE maintenance_triage_daily SET draft = ?, lease_until = 0 WHERE day = ? AND attempts = ?')
      .bind(draft ? JSON.stringify(draft) : null, day, reservation.attempts).run()
    return draft ? reply(200, draft, 'miss') : reply(502)
  } catch {
    return reply(503)
  }
}

export default {
  fetch(request: Request, env: Env) {
    return new URL(request.url).pathname === triagePath ? handleTriage(request, env) : env.ASSETS.fetch(request)
  },
}
