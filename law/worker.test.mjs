// Tests for the law Worker and the shared core. Fake model and fake KV; no network.
// Run from the law folder: node --test
import assert from 'node:assert/strict';
import test from 'node:test';
import worker, {brief} from './worker.js';
import './contacts.js';

const C = globalThis.PDCore;
const URL_ = 'https://law.example/api/brief';

function kv(seed = {}) {
  const map = new Map(Object.entries(seed));
  return {map, async get(key, type) { const v = map.get(key); return v == null ? null : type === 'json' ? JSON.parse(v) : v; }, async put(key, value) { map.set(key, value); }};
}
const env = extra => Object.assign({ANTHROPIC_API_KEY: 'test-key', USAGE: kv(), DAILY_CALL_LIMIT: '20'}, extra);
const post = (body, headers = {}) => new Request(URL_, {method: 'POST', headers: Object.assign({'content-type': 'application/json'}, headers), body: typeof body === 'string' ? body : JSON.stringify(body)});

// A model answer for the probate sample, with one grounded and one invented item in each list.
const ANSWER = {
  category: 'estate',
  facts: [
    {text: 'Her mother passed away in September.', quote: 'My mother passed away in September'},
    {text: 'Her brother Daniel wants to sell the house right away.', quote: 'my brother Daniel wants to sell it right away'},
    {text: 'The will was signed in 2019.', quote: 'the will was signed in 2019'}
  ],
  dates_reported: [{text: 'September 14, 2026', quote: 'Mother died on September 14, 2026'}, {text: 'Deadline June 1', quote: 'file by June 1'}],
  names: [{name: 'Priya Raman', role: 'client', quote: 'Priya Raman'}, {name: 'Daniel', role: 'other party', quote: 'my brother Daniel'}, {name: 'Uncle Ravi', role: 'related person', quote: 'my uncle Ravi'},
    {name: 'Estate of <UNKNOWN>', role: 'estate', quote: 'get the estate settled properly'}, {name: 'Daniel Raman', role: 'other party', quote: 'my brother Daniel'}],
  unclear: ['The mother’s full name was not given.']
};
function model(answer = ANSWER, status = 200) {
  const calls = [];
  const fetcher = async (url, init) => {
    calls.push({url, body: JSON.parse(init.body), key: init.headers['x-api-key']});
    return new Response(JSON.stringify({content: [{type: 'tool_use', name: 'record_brief', input: answer}], usage: {input_tokens: 900, output_tokens: 400}}), {status});
  };
  return {fetcher, calls};
}

// ---------- the public route accepts fixed sample keys only ----------

test('custom inquiry text is refused and makes no model call', async () => {
  const {fetcher, calls} = model();
  for (const body of [{statement: 'My real case details'}, {sample: 'probate', statement: 'extra text'}, {sample: 'not-a-sample'}, {sample: ['probate']}, 'not json']) {
    const response = await brief(post(body), env(), fetcher);
    assert.equal(response.status, 400, JSON.stringify(body));
  }
  assert.equal(calls.length, 0);
});

test('method, origin and size checks', async () => {
  const {fetcher, calls} = model();
  assert.equal((await brief(new Request(URL_), env(), fetcher)).status, 405);
  assert.equal((await brief(post({sample: 'probate'}, {origin: 'https://evil.example'}), env(), fetcher)).status, 403);
  assert.equal((await brief(post('{"sample":"' + 'x'.repeat(300) + '"}'), env(), fetcher)).status, 413);
  assert.equal(calls.length, 0);
});

test('without a key or KV the page gets a fallback answer and no model call', async () => {
  const {fetcher, calls} = model();
  const noKey = await brief(post({sample: 'probate'}), env({ANTHROPIC_API_KEY: ''}), fetcher);
  assert.equal(noKey.status, 503);
  assert.deepEqual(await noKey.json(), {fallback: true, reason: 'not_configured'});
  assert.equal((await brief(post({sample: 'probate'}), env({USAGE: undefined}), fetcher)).status, 503);
  assert.equal(calls.length, 0);
});

test('a sample brief resolves the text on the server, drops ungrounded items, and is cached', async () => {
  const {fetcher, calls} = model();
  const e = env();
  const first = await brief(post({sample: 'probate'}), e, fetcher);
  assert.equal(first.status, 200);
  const data = await first.json();
  assert.equal(data.source, 'ai');
  assert.equal(data.cached, false);
  // The request carried the server's sample text, a forced tool call, and the Haiku model.
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://api.anthropic.com/v1/messages');
  assert.equal(calls[0].body.model, 'claude-haiku-5-5');
  assert.deepEqual(calls[0].body.tool_choice, {type: 'tool', name: 'record_brief'});
  assert.ok(calls[0].body.messages[0].content.includes(C.SAMPLES.probate.statement));
  // Each fact is the person's own words; ungrounded items are dropped; documents come from the fixed checklist.
  assert.deepEqual(data.brief.facts.map(f => f.text), ['My mother passed away in September', 'my brother Daniel wants to sell it right away']);
  assert.deepEqual(data.brief.dates, ['Mother died on September 14, 2026']);
  // A name must itself appear in the inquiry: no placeholders, no invented surnames.
  assert.deepEqual(data.brief.names.map(n => n.name), ['Priya Raman', 'Daniel']);
  assert.deepEqual(data.brief.documents.map(d => d.name), C.CATEGORIES.estate.docs);
  // Repeat visits read the cache and make no model call.
  const second = await (await brief(post({sample: 'probate'}), e, fetcher)).json();
  assert.equal(second.cached, true);
  assert.deepEqual(second.brief, data.brief);
  assert.equal(calls.length, 1);
  assert.equal(e.USAGE.map.get('calls:' + new Date().toISOString().slice(0, 10)), '1');
});

test('the daily call limit stops model calls', async () => {
  const {fetcher, calls} = model();
  const day = 'calls:' + new Date().toISOString().slice(0, 10);
  const response = await brief(post({sample: 'tenant'}), env({USAGE: kv({[day]: '20'})}), fetcher);
  assert.equal(response.status, 503);
  assert.equal((await response.json()).reason, 'daily_cap');
  assert.equal(calls.length, 0);
});

test('a bad or failed model answer falls back and is not cached', async () => {
  for (const [answer, status, reason] of [[{...ANSWER, category: 'tax'}, 200, 'invalid'], [{...ANSWER, facts: [{text: 'Made up.', quote: 'not in the inquiry'}]}, 200, 'invalid'], [ANSWER, 500, 'unavailable']]) {
    const e = env();
    const response = await brief(post({sample: 'probate'}), e, model(answer, status).fetcher);
    assert.equal(response.status, 502);
    assert.equal((await response.json()).reason, reason);
    assert.equal(e.USAGE.map.get('brief:v2:probate'), undefined);
  }
});

test('the Worker serves static files for every other path', async () => {
  let served = null;
  const e = env({ASSETS: {fetch: async request => { served = new URL(request.url).pathname; return new Response('ok'); }}});
  assert.equal(await (await worker.fetch(new Request('https://law.example/client.html'), e)).text(), 'ok');
  assert.equal(served, '/client.html');
  assert.equal((await worker.fetch(new Request('https://law.example/api/other'), e)).status, 404);
});

// ---------- core ----------

test('only an unchanged sample counts as a sample', () => {
  assert.equal(C.sampleKeyFor(C.SAMPLES.probate), 'probate');
  assert.equal(C.sampleKeyFor({...C.SAMPLES.probate, statement: C.SAMPLES.probate.statement + ' And one more thing.'}), null);
  assert.equal(C.sampleKeyFor({...C.SAMPLES.probate, contact: 'Real Person'}), null);
});

test('local rules: estate category, fixed checklist, and only the contact as a party', () => {
  const local = C.localBrief(C.SAMPLES.probate);
  assert.equal(local.source, 'rules');
  assert.equal(local.category, 'estate');
  assert.deepEqual(local.names, [{name: 'Priya Raman', role: 'client', quote: 'Priya Raman'}]);
  assert.equal(C.localBrief(C.SAMPLES.unclear).category, 'review');
  assert.equal(C.localBrief({statement: 'My landlord is also my employer and fired me.'}).category, 'review');
});

test('conflict matching uses initials and last names', () => {
  const contacts = globalThis.PD_CONTACTS;
  assert.deepEqual(C.conflictMatches('Daniel Raman', contacts).map(c => c.matter), ['2024-031']);
  assert.equal(C.conflictMatches('Priya Raman', contacts).length, 0);
  assert.equal(C.conflictMatches('Estate of Meera Raman', contacts).length, 0);
  assert.equal(C.conflictMatches('Raman', contacts).length, 0);
});

test('the letter uses staff-confirmed parties and the firm template only', () => {
  const inquiry = {contact: 'Priya Raman', parties: [{name: 'Priya Raman', role: 'client'}, {name: 'Estate of Meera Raman', role: 'estate'}]};
  const text = C.letterText(inquiry, C.TEMPLATES.estate, {fee: '$3,500', retainer: 1500});
  assert.match(text, /probate administration of the estate \(Estate of Meera Raman\)/);
  assert.match(text, /Retainer due now: \$1,500, paid to the firm’s configured payment destination/);
  assert.doesNotMatch(C.letterText({contact: 'Priya Raman', parties: []}, C.TEMPLATES.estate, {fee: '$3,500', retainer: 1500}), /Meera/);
});

test('the sample workspace and a new inquiry', () => {
  const store = C.sampleWorkspace(Date.parse('2026-11-30T12:00:00Z'));
  assert.deepEqual(store.inquiries.map(i => i.status), ['ready', 'classify', 'sent', 'retained']);
  const inquiry = C.newInquiry(store, C.SAMPLES.probate, 'web', 1);
  assert.equal(inquiry.id, 'INT-014');
  assert.equal(inquiry.sampleKey, 'probate');
  assert.equal(inquiry.ackAt, 1);
  assert.match(inquiry.events[0].text, /Acknowledgement sent \(simulated email\)/);
  assert.equal(C.newInquiry(store, {...C.SAMPLES.probate, statement: 'Custom words.'}, 'staff', 2).sampleKey, null);
});

// ---------- round 2 fixes ----------

test('R2-1: a letter link resolves one exact inquiry and never another inquiry’s letter', () => {
  const store = C.sampleWorkspace(Date.parse('2026-11-30T12:00:00Z'));
  const marcus = C.letterFor(store, 'INT-013');
  assert.equal(marcus.state, 'waiting');
  assert.equal(marcus.inquiry.id, 'INT-013');
  assert.equal(C.letterFor(store, 'INT-011').state, 'sent');
  assert.equal(C.letterFor(store, 'INT-011').inquiry.contact, 'Lena Ortiz');
  assert.deepEqual(C.letterFor(store, 'INT-999'), {state: 'unknown', inquiry: null});
});

function readyProbate() {
  const store = C.sampleWorkspace(1);
  const inquiry = C.newInquiry(store, C.SAMPLES.probate, 'web', 2);
  const attempt = C.startDraft(inquiry, 3);
  assert.equal(C.applyDraft(inquiry, attempt, C.localBrief(inquiry), 4), true);
  inquiry.letter = {template: 'estate', fee: '$3,500', retainer: 1500};
  inquiry.partiesConfirmed = true;
  inquiry.reviewed = true;
  return inquiry;
}

test('R2-2: the named client must stay listed, and an empty or unconfirmed list keeps the hold', () => {
  const contacts = globalThis.PD_CONTACTS;
  const inquiry = {...readyProbate(), resolvedNames: {Daniel: {by: 'J. Ellis'}}}; // the brother is handled in R2b-1
  assert.equal(C.sendBlocker(inquiry, contacts), '');
  const withoutClient = {...inquiry, parties: [{name: 'Daniel', role: 'other party'}]};
  assert.equal(C.sendBlocker(withoutClient, contacts), 'The named client must stay in the party list.');
  assert.equal(C.sendBlocker({...inquiry, parties: []}, contacts), 'The party list is empty. Add the named client and every other party.');
  assert.equal(C.sendBlocker({...inquiry, partiesConfirmed: false}, contacts), 'Confirm the party list first.');
  const withMatch = {...inquiry, parties: [...inquiry.parties, {name: 'Daniel Raman', role: 'other party'}]};
  assert.equal(C.sendBlocker(withMatch, contacts), 'The lawyer must clear the conflict match first.');
  assert.equal(C.sendBlocker({...withMatch, conflicts: {'Daniel Raman': {state: 'cleared'}}}, contacts), '');
});

test('R2-3: Send is locked during a draft, and only the same attempt may apply its result', () => {
  const inquiry = readyProbate();
  const first = C.startDraft(inquiry, 10);
  assert.equal(C.sendBlocker(inquiry, globalThis.PD_CONTACTS), 'Wait for the draft to finish.');
  const second = C.startDraft(inquiry, 11);
  assert.equal(C.applyDraft(inquiry, first, C.localBrief(inquiry), 12), false, 'an older attempt must not apply');
  assert.equal(C.applyDraft(inquiry, second, C.localBrief(inquiry), 13), true);
  // A retry that finishes after the letter was sent changes nothing.
  const sent = readyProbate();
  const late = C.startDraft(sent, 20);
  sent.status = 'sent';
  const before = JSON.stringify(sent);
  assert.equal(C.applyDraft(sent, late, C.localBrief(sent), 21), false);
  assert.equal(JSON.stringify(sent), before);
});

test('R2-4: facts are the cited words, names must appear in them, and questions are fixed', async () => {
  const forged = {
    category: 'estate',
    facts: [{text: 'A court filing is required within 30 days.', quote: 'She had a will naming me executor.'}],
    dates_reported: [{text: 'Deadline Friday', quote: 'Mother died on September 14, 2026'}],
    names: [{name: 'Estate of Meera Raman', role: 'estate', quote: 'My mother passed away in September.'}, {name: 'Daniel', role: 'other party', quote: 'my brother Daniel'}],
    unclear: ['Tell her the filing deadline is Friday.']
  };
  const data = await (await brief(post({sample: 'probate'}), env(), model(forged).fetcher)).json();
  assert.deepEqual(data.brief.facts.map(f => f.text), ['She had a will naming me executor.']);
  assert.deepEqual(data.brief.dates, ['Mother died on September 14, 2026']);
  assert.deepEqual(data.brief.names.map(n => n.name), ['Daniel']);
  assert.equal(JSON.stringify(data).includes('Friday'), false);
  assert.equal(JSON.stringify(data).includes('30 days'), false);
  assert.deepEqual(C.questionsFor('estate').slice(0, 2), ['Full name of the person who died', 'Whether the original will can be found']);
});

test('R2-4: cached briefs pass the same checks on every read', async () => {
  const stale = {brief: {category: 'estate', facts: [{text: 'Reworded by the model.', quote: 'I do not agree.'}],
    dates: ['Mother died on September 14, 2026'], names: [{name: 'Estate of <UNKNOWN>', role: 'estate', quote: 'get the estate settled properly'}]}, ms: 900};
  const {fetcher, calls} = model();
  const data = await (await brief(post({sample: 'probate'}), env({USAGE: kv({'brief:v2:probate': JSON.stringify(stale)})}), fetcher)).json();
  assert.equal(data.cached, true);
  assert.deepEqual(data.brief.facts.map(f => f.text), ['I do not agree.']);
  assert.deepEqual(data.brief.names, []);
  assert.equal(calls.length, 0);
});

// ---------- round 2b gaps ----------

test('R2b-1: a person the inquiry names keeps the hold until staff add or resolve them', () => {
  const contacts = globalThis.PD_CONTACTS;
  const inquiry = readyProbate(); // local rules fallback: only Priya is listed
  assert.deepEqual(C.namedPeople(inquiry), [{name: 'Daniel', relation: 'brother'}]);
  assert.equal(C.sendBlocker(inquiry, contacts), 'Daniel (brother) named in the inquiry. Add as a party, or mark as not a party.');
  // A partial or unrelated name does not cover him.
  assert.notEqual(C.sendBlocker({...inquiry, parties: [...inquiry.parties, {name: 'Dan Smith', role: 'other party'}]}, contacts), '');
  // Adding him (full name) clears the hold; his conflict match then needs the lawyer.
  const added = {...inquiry, parties: [...inquiry.parties, {name: 'Daniel Raman', role: 'other party'}]};
  assert.equal(C.sendBlocker(added, contacts), 'The lawyer must clear the conflict match first.');
  // Or staff mark him as not a party.
  assert.equal(C.sendBlocker({...inquiry, resolvedNames: {Daniel: {by: 'J. Ellis'}}}, contacts), '');
});

test('R2b-2: names need whole-word matches, and an estate needs death or estate words in its quote', async () => {
  const forged = {
    category: 'estate',
    facts: [{quote: 'She had a will naming me executor.'}],
    dates_reported: [],
    names: [
      {name: 'Dan', role: 'other party', quote: 'my brother Daniel'},
      {name: 'Estate of Daniel', role: 'estate', quote: 'my brother Daniel wants to sell it right away'},
      {name: 'Daniel', role: 'estate', quote: 'my brother Daniel'},
      {name: 'Daniel', role: 'other party', quote: 'my brother Daniel'}
    ]
  };
  const data = await (await brief(post({sample: 'probate'}), env(), model(forged).fetcher)).json();
  assert.deepEqual(data.brief.names.map(n => [n.name, n.role]), [['Daniel', 'other party']]);
  // An estate party is allowed when its quote names the person and shows the death.
  const inquiry = {contact: 'Ana Cruz', statement: 'My mother Rosa Cruz passed away in May. I am the executor.'};
  const ok = C.normalizeBrief({category: 'estate', facts: [{quote: 'I am the executor.'}], names: [{name: 'Estate of Rosa Cruz', role: 'estate', quote: 'My mother Rosa Cruz passed away in May.'}]}, inquiry);
  assert.deepEqual(ok.names.map(n => n.name), ['Estate of Rosa Cruz']);
  const letter = C.letterText({contact: 'Priya Raman', parties: C.partiesFrom(C.SAMPLES.probate, data.brief)}, C.TEMPLATES.estate, {fee: '$3,500', retainer: 1500});
  assert.doesNotMatch(letter, /Estate of Daniel/);
});

// ---------- round 2c edge cases ----------

test('R2c-1: "My brother Daniel" with a capital M still holds Send', () => {
  const store = C.sampleWorkspace(1);
  const fields = {contact: 'Ana Cruz', email: '', jurisdiction: '', statement: 'My brother Daniel wants to sell the house.', dates: '', desired: ''};
  const inquiry = C.newInquiry(store, fields, 'staff', 2);
  const attempt = C.startDraft(inquiry, 3);
  C.applyDraft(inquiry, attempt, Object.assign(C.localBrief(inquiry), {category: 'estate'}), 4);
  Object.assign(inquiry, {letter: {template: 'estate', fee: '$3,500', retainer: 1500}, partiesConfirmed: true, reviewed: true});
  assert.deepEqual(C.namedPeople(inquiry), [{name: 'Daniel', relation: 'brother'}]);
  assert.equal(C.sendBlocker(inquiry, globalThis.PD_CONTACTS), 'Daniel (brother) named in the inquiry. Add as a party, or mark as not a party.');
});

test('R2c-2: "Estate of Daniel" is dropped when only his mother died; a linked estate is kept', () => {
  const quote = 'My mother passed away in September and my brother Daniel wants to sell the house right away.';
  const inquiry = {contact: 'Priya Raman', statement: quote + ' I am the executor.'};
  const brief = C.normalizeBrief({category: 'estate', facts: [{quote: 'I am the executor.'}],
    names: [{name: 'Estate of Daniel', role: 'estate', quote}, {name: 'Daniel', role: 'other party', quote}]}, inquiry);
  assert.deepEqual(brief.names.map(n => n.name), ['Daniel']);
  assert.doesNotMatch(C.letterText({contact: 'Priya Raman', parties: C.partiesFrom(inquiry, brief)}, C.TEMPLATES.estate, {fee: '$3,500', retainer: 1500}), /Estate of Daniel/);
  const keep = (statement, name, quoteText) => C.normalizeBrief({category: 'estate', facts: [{quote: quoteText}], names: [{name, role: 'estate', quote: quoteText}]}, {contact: 'Ana Cruz', statement}).names.map(n => n.name);
  assert.deepEqual(keep('My mother Rosa Cruz passed away in May.', 'Estate of Rosa Cruz', 'My mother Rosa Cruz passed away in May.'), ['Estate of Rosa Cruz']);
  assert.deepEqual(keep('I am settling things for my late father Tom Reyes.', 'Estate of Tom Reyes', 'my late father Tom Reyes'), ['Estate of Tom Reyes']);
  assert.deepEqual(keep('The bank froze the estate of Lina Park last week.', 'Estate of Lina Park', 'the estate of Lina Park'), ['Estate of Lina Park']);
});
