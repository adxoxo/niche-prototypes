// @vitest-environment node
import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { handleTriage } from './index'

const origin = 'https://realest.aquryu.space'
const schema = readFileSync(new URL('./schema.sql', import.meta.url), 'utf8')
const input = { reportId: 'TR-104', water: 'yes', hazard: 'no' }
const validDraft = { category: 'plumbing', sourceFields: ['report', 'water', 'hazard'] }
let sqlite: DatabaseSync

function fixture(body: unknown = input, caller = origin) {
  return new Request(origin + '/api/maintenance-desk/triage', {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json', Origin: caller },
  })
}

function environment(key = 'fake-provider-key') {
  const db = {
    prepare(sql: string) {
      const statement = sqlite.prepare(sql)
      return {
        bind(...values: (string | number | null)[]) {
          return {
            async first() { return statement.get(...values) ?? null },
            async run() { return statement.run(...values) },
          }
        },
      }
    },
  }
  return { TRIAGE_DB: db as unknown as D1Database, ASSETS: { fetch }, ANTHROPIC_API_KEY: key }
}

function providerReply(draft: unknown = validDraft) {
  return Response.json({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(draft) }] })
}

beforeEach(() => {
  sqlite = new DatabaseSync(':memory:')
  sqlite.exec(schema)
})

afterEach(() => {
  sqlite.close()
  vi.useRealTimers()
})

describe('Public fixed-sample route', () => {
  it('uses one provider call for the fixture and serves the validated draft from cache', async () => {
    const send = vi.fn(async () => providerReply())
    const env = environment()
    const fresh = await handleTriage(fixture(), env, send)
    const repeat = await handleTriage(fixture(), env, send)
    expect(fresh.headers.get('X-Maintenance-Draft-Cache')).toBe('miss')
    expect(repeat.headers.get('X-Maintenance-Draft-Cache')).toBe('hit')
    expect(await fresh.json()).toEqual(validDraft)
    expect(await repeat.json()).toEqual(validDraft)
    expect(send).toHaveBeenCalledTimes(1)
  })

  it('reserves one attempt during concurrent misses and caps failures at two per UTC day', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-11-30T23:59:59Z'))
    const env = environment()
    let allowFinish!: () => void
    let started!: () => void
    const startedPromise = new Promise<void>(resolve => { started = resolve })
    const blocked = new Promise<void>(resolve => { allowFinish = resolve })
    const send = vi.fn(async () => {
      started()
      await blocked
      return new Response('', { status: 500 })
    })
    const first = handleTriage(fixture(), env, send)
    await startedPromise
    expect((await handleTriage(fixture(), env, send)).status).toBe(429)
    allowFinish()
    expect((await first).status).toBe(502)
    expect((await handleTriage(fixture(), env, send)).status).toBe(502)
    expect((await handleTriage(fixture(), env, send)).status).toBe(429)
    expect(send).toHaveBeenCalledTimes(2)
    vi.setSystemTime(new Date('2026-12-01T00:00:00Z'))
    expect((await handleTriage(fixture(), env, send)).status).toBe(502)
    expect(send).toHaveBeenCalledTimes(3)
  })

  it('falls back when missing a key or when a fake provider adds conflicting safety facts and commands', async () => {
    const send = vi.fn(async () => providerReply({ ...validDraft, summary: 'Water stopped and flooding was confirmed. Dispatch an electrician.' }))
    expect((await handleTriage(fixture(), environment(''), send)).status).toBe(503)
    const env = environment()
    expect((await handleTriage(fixture(), env, send)).status).toBe(502)
    expect(sqlite.prepare('SELECT draft FROM maintenance_triage_daily').get()?.draft).toBeNull()
    expect(send).toHaveBeenCalledTimes(1)
  })

  it('uses portable manual redirects and does not cache a redirect response', async () => {
    const send = vi.fn(async (_url: RequestInfo | URL, options?: RequestInit) => {
      expect(options?.redirect).toBe('manual')
      return Response.redirect('https://example.invalid', 307)
    })
    expect((await handleTriage(fixture(), environment(), send)).status).toBe(502)
    expect(send).toHaveBeenCalledTimes(1)
    expect(sqlite.prepare('SELECT draft FROM maintenance_triage_daily').get()?.draft).toBeNull()
  })

  it('rejects cross-origin calls, free text, and noncanonical inputs before reserving a call', async () => {
    const send = vi.fn(async () => providerReply())
    const env = environment()
    expect((await handleTriage(fixture(input, 'https://example.invalid'), env, send)).status).toBe(403)
    expect((await handleTriage(fixture({ ...input, text: 'x'.repeat(550) }), env, send)).status).toBe(400)
    expect((await handleTriage(fixture({ ...input, text: 'extra' }), env, send)).status).toBe(400)
    expect((await handleTriage(fixture({ ...input, hazard: 'yes' }), env, send)).status).toBe(400)
    expect((await handleTriage(fixture({ ...input, water: 'no' }), env, send)).status).toBe(400)
    expect(send).not.toHaveBeenCalled()
    expect(sqlite.prepare('SELECT COUNT(*) AS count FROM maintenance_triage_daily').get()?.count).toBe(0)
  })
})
