import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Plugin } from 'vite'
import { triagePath } from '../src/maintenanceDesk/triage-contract'
import { fetchDraft, parseFixture } from '../worker/provider'

const loopback = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1'])

function sameLoopbackOrigin(req: IncomingMessage) {
  const host = req.headers.host ?? ''
  return /^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(host) &&
    req.headers.origin === 'http://' + host && loopback.has(req.socket.remoteAddress ?? '')
}

async function readInput(req: IncomingMessage) {
  let body = ''
  for await (const chunk of req) {
    body += chunk.toString()
    if (Buffer.byteLength(body) > 512) return null
  }
  return parseFixture(JSON.parse(body))
}

function reply(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
  res.end(JSON.stringify(body))
}

export function maintenanceTriage(key: string | undefined): Plugin {
  return {
    name: 'realest-maintenance-triage',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(triagePath, async (req, res) => {
        if (req.url !== '/') return reply(res, 404, {})
        if (req.method !== 'POST') return reply(res, 405, {})
        if (!sameLoopbackOrigin(req)) return reply(res, 403, {})
        if (req.headers['content-type'] !== 'application/json') return reply(res, 415, {})
        let input
        try { input = await readInput(req) } catch { return reply(res, 400, {}) }
        if (!input) return reply(res, 400, {})
        if (!key) return reply(res, 503, {})

        const draft = await fetchDraft(input, key)
        return draft ? reply(res, 200, draft) : reply(res, 502, {})
      })
    },
  }
}
