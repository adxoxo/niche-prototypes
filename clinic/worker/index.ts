/**
 * POST /api/owner-note: asks the model to select claims and one action for the owner note.
 * Every other request goes to the static files.
 *
 * Rules that keep this safe on a public demo:
 * - The request carries a month and a location only. The figures come from the built-in fictional sample
 *   in this bundle. No visitor data reaches this function or the model.
 * - The model returns IDs. `renderAiNote` builds each sentence from the scorecard.
 * - With no key, a failed call, a failed check or a reached limit, the reply says "standard" and the page
 *   shows its own standard note.
 */
import { sample } from '../src/data';
import { buildNoteBrief, buildScorecard, renderAiNote, MAX_CLAIMS_PER_GAP, type NoteBrief, type OwnerNoteText } from '../src/scorecard';

type Env = {
  ASSETS: { fetch(request: Request): Promise<Response> };
  ANTHROPIC_API_KEY?: string;
  NOTE_MODEL?: string;
};

type NoteReply = { source: 'ai'; note: OwnerNoteText; cached: boolean } | { source: 'standard'; reason: string };

const MODEL = 'claude-haiku-5-5';
const DAILY_LIMIT_PER_VISITOR = 10;
const DAILY_LIMIT_TOTAL = 200;
const months = [...new Set(sample.map((row) => row.month))];
/** The edge cache of the Workers runtime. */
const edgeCache = () => (caches as unknown as { default: Cache }).default;

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname !== '/api/owner-note') return env.ASSETS.fetch(request);
    if (request.method !== 'POST') return json({ error: 'Use POST.' }, 405);
    const origin = request.headers.get('Origin');
    if (origin && new URL(origin).host !== url.host) return json({ error: 'Same origin only.' }, 403);

    const body = await readBody(request);
    if (!body) return json({ error: 'Send a month and a location.' }, 400);
    const { month, location, fresh } = body;
    const monthRows = sample.filter((row) => row.month === month);
    if (!months.includes(month) || (location !== null && !monthRows.some((row) => row.location === location))) {
      return json({ error: 'Unknown month or location.' }, 400);
    }

    const brief = buildNoteBrief(buildScorecard(sample, month, location));
    if (!brief.gaps.length) return reply({ source: 'standard', reason: 'no_gaps' });
    if (!env.ANTHROPIC_API_KEY) return reply({ source: 'standard', reason: 'not_configured' });

    const model = env.NOTE_MODEL || MODEL;
    // The cache holds the model's selection (IDs), not text. The note is rendered again from the current
    // scorecard on each request, so a cached selection can never show an old figure or wording.
    const cacheKey = new Request(`https://owner-note.cache/v2/${model}/${month}/${encodeURIComponent(location ?? 'all')}`);
    if (!fresh) {
      const hit = await edgeCache().match(cacheKey);
      const cached = hit ? renderAiNote(await hit.json().catch(() => null), brief) : null;
      if (cached?.ok) return reply({ source: 'ai', note: cached.note, cached: true });
    }

    if (!(await underLimit(request))) return reply({ source: 'standard', reason: 'limit' });

    let selection: unknown;
    try {
      selection = await askModel(env.ANTHROPIC_API_KEY, model, brief);
    } catch {
      return reply({ source: 'standard', reason: 'model_error' });
    }
    const result = renderAiNote(selection, brief);
    if (!result.ok) return reply({ source: 'standard', reason: 'check_failed' });

    await edgeCache().put(cacheKey, new Response(JSON.stringify(selection), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=2592000' } }));
    return reply({ source: 'ai', note: result.note, cached: false });
  },
};

async function readBody(request: Request): Promise<{ month: string; location: string | null; fresh: boolean } | null> {
  const text = await request.text();
  if (text.length > 500) return null;
  try {
    const data = JSON.parse(text) as Record<string, unknown>;
    if (typeof data.month !== 'string') return null;
    if (data.location !== null && typeof data.location !== 'string') return null;
    return { month: data.month, location: data.location as string | null, fresh: data.fresh === true };
  } catch {
    return null;
  }
}

const system = `You help a dental practice owner read a monthly scorecard.
You receive a brief: the largest gaps to the top 10% benchmark, with ready-made claims and office actions.
Select what the owner should read first. You do not write any text.
Rules:
- For each gap, in the given order, select 1 or ${MAX_CLAIMS_PER_GAP} claim IDs from that gap's own claims. Prefer the claims that explain where the gap comes from.
- Select one action ID from the actions in the brief. Prefer an action for a measure where one location is clearly weak.
- Select one focus location ID: the location that most needs attention, or "group" when no location stands out.
- Use the IDs exactly as given.`;

async function askModel(key: string, model: string, brief: NoteBrief): Promise<unknown> {
  const tool = {
    name: 'select_note',
    description: 'Select the claims, the action and the focus location for the owner note.',
    input_schema: {
      type: 'object',
      properties: {
        gaps: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              kpi: { type: 'string', enum: brief.gaps.map((gap) => gap.kpi) },
              claim_ids: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: MAX_CLAIMS_PER_GAP },
            },
            required: ['kpi', 'claim_ids'],
          },
        },
        action_id: { type: 'string', enum: brief.gaps.flatMap((gap) => gap.actions.map((action) => action.id)) },
        focus_location: { type: 'string', enum: ['group', ...brief.locations.map((loc) => loc.id)] },
      },
      required: ['gaps', 'action_id', 'focus_location'],
    },
  };
  const response = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({ model, max_tokens: 300, system, tools: [tool], tool_choice: { type: 'tool', name: tool.name }, messages: [{ role: 'user', content: JSON.stringify(brief) }] }),
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw new Error(`model status ${response.status}`);
  const data = (await response.json()) as { content?: { type: string; input?: unknown }[] };
  const use = data.content?.find((block) => block.type === 'tool_use');
  if (!use) throw new Error('no selection');
  return use.input;
}

/**
 * Approximate daily limits, kept in the edge cache. Known limit: the count is per data center and is not
 * atomic, so overlapping requests can pass it. The 12 possible notes are cached, which keeps normal use
 * near zero calls. A spend cap on the key is the only hard limit.
 */
async function underLimit(request: Request): Promise<boolean> {
  const day = new Date().toISOString().slice(0, 10);
  const visitor = await sha256(request.headers.get('CF-Connecting-IP') ?? 'local');
  const counters = [
    { key: new Request(`https://owner-note.cache/limit/${day}/visitor/${visitor}`), limit: DAILY_LIMIT_PER_VISITOR },
    { key: new Request(`https://owner-note.cache/limit/${day}/total`), limit: DAILY_LIMIT_TOTAL },
  ];
  const counts = await Promise.all(counters.map(async ({ key }) => Number((await (await edgeCache().match(key))?.text()) ?? 0)));
  if (counts.some((count, index) => count >= counters[index].limit)) return false;
  await Promise.all(counters.map(({ key }, index) => edgeCache().put(key, new Response(String(counts[index] + 1), { headers: { 'Cache-Control': 'public, max-age=86400' } }))));
  return true;
}

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].slice(0, 12).map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

const reply = (body: NoteReply) => json(body, 200);

function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
}
