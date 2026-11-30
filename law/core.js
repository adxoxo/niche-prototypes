'use strict';
// Practice Desk core: categories, fixed sample inquiries, local rules (the fallback and the only path for custom text),
// quote-checked brief validation, conflict matching, fee templates and the sample workspace.
// Used by the desk, the client view and the Worker.
(function (root) {
  const CATEGORIES = {
    review: {name: 'Needs staff classification', terms: [], docs: ['Contact details', 'Relevant dates and events', 'Description of the issue', 'Related correspondence']},
    estate: {name: 'Estate administration (probate)', terms: [/\bexecutor\b/i, /\bprobate\b/i, /\bestate\b/i, /\bpassed away\b/i, /\binheritance\b/i], docs: ['Death certificate', 'The will (original, or a copy for now)', 'Property deed or title record', 'List of bank accounts and assets']},
    family: {name: 'Family', terms: [/\bdivorce\b/i, /\bcustody\b/i, /\bchild support\b/i, /\bseparation\b/i], docs: ['Relevant existing agreements', 'Relevant orders, if any', 'Related correspondence', 'Reported dates and scheduled events']},
    immigration: {name: 'Immigration', terms: [/\bvisa\b/i, /\bimmigration\b/i, /\bgreen card\b/i, /\bresidency\b/i], docs: ['Passports', 'Marriage or relationship evidence', 'Prior immigration documents', 'Proof of address']},
    tenant: {name: 'Landlord–tenant / housing', terms: [/\blandlord\b/i, /\btenant\b/i, /\bsecurity deposit\b/i, /\beviction\b/i, /\blease\b/i], docs: ['Lease or tenancy agreement', 'Deposit or rent payment record', 'Relevant correspondence', 'Relevant notices and reported dates']},
    employment: {name: 'Employment', terms: [/\bemployer\b/i, /\bemployment\b/i, /\bfired\b/i, /\bunpaid wages\b/i, /\bdismiss(?:al|ed)\b/i], docs: ['Employment agreement', 'Pay statements or wage record', 'Employer correspondence', 'Reported employment dates']},
    injury: {name: 'Personal injury', terms: [/\bcar accident\b/i, /\binjur(?:y|ies|ed)\b/i, /\btraffic collision\b/i], docs: ['Incident account and reported date', 'Related correspondence', 'Available incident documents', 'Staff-approved document request list']},
    contract: {name: 'Contract / commercial dispute', terms: [/\bbreach\b/i, /\bsupplier\b/i, /\bcommercial contract\b/i, /\bunpaid invoice\b/i], docs: ['Agreement or accepted quote', 'Relevant invoices or payment record', 'Related correspondence', 'Reported event timeline']}
  };
  const ROLES = ['client', 'other party', 'estate', 'organisation', 'related person'];

  // The firm's own engagement templates. AI never writes these terms.
  const TEMPLATES = {
    estate: {name: 'Probate, flat fee (v3)', feeLabel: 'Flat fee', fee: '$3,500', retainer: 1500, scope: 'act for you as executor in the probate administration of the estate'},
    family: {name: 'Custody, hourly (v2)', feeLabel: 'Hourly rate', fee: '$350 per hour', retainer: 2500, scope: 'advise and act for you on the custody arrangements you described'},
    immigration: {name: 'Spousal visa, flat fee (v1)', feeLabel: 'Flat fee', fee: '$4,000', retainer: 2000, scope: 'prepare and file the spousal visa application you described'},
    tenant: {name: 'Housing, hourly (v1)', feeLabel: 'Hourly rate', fee: '$250 per hour', retainer: 1000, scope: 'advise and act for you on the housing matter you described'},
    employment: {name: 'Employment, hourly (v1)', feeLabel: 'Hourly rate', fee: '$300 per hour', retainer: 1500, scope: 'advise and act for you on the employment matter you described'},
    injury: {name: 'Injury, contingency (v1)', feeLabel: 'Fee', fee: '33% of any recovery', retainer: 0, scope: 'investigate and pursue the injury claim you described'},
    contract: {name: 'Commercial, hourly (v1)', feeLabel: 'Hourly rate', fee: '$300 per hour', retainer: 2000, scope: 'advise and act for you on the contract dispute you described'}
  };
  const FIRM = {name: 'Example Firm', replyBy: '10 AM'};

  // Fixed, neutral missing-information prompts for staff. Never shown to the person, never written by AI.
  const QUESTIONS = {
    all: ['Full names of everyone involved', 'Any letters, notices or court papers the person has received', 'Documents the person already has'],
    estate: ['Full name of the person who died', 'Whether the original will can be found'],
    family: ['Names and ages of any children involved', 'Any existing orders or written agreements'],
    immigration: ['Current immigration status of each person involved'],
    tenant: ['Address of the property and the dates of the tenancy'],
    employment: ['Name of the employer and the dates of employment'],
    injury: ['Date and place of the incident'],
    contract: ['Names of the other people or businesses in the agreement'],
    review: ['What the person wants help with, in their own words']
  };
  const questionsFor = key => [...(QUESTIONS[key] || []), ...QUESTIONS.all];

  // Fixed fictional sample inquiries. Only these may reach the AI model, and the server resolves their text.
  const SAMPLES = {
    probate: {label: 'Probate (film sample)', contact: 'Priya Raman', email: 'priya.raman@example.com', jurisdiction: 'Example City',
      statement: 'My mother passed away in September. She had a will naming me executor. The house is in her name and my brother Daniel wants to sell it right away. I do not agree. I need help to get the estate settled properly.',
      dates: 'Mother died on September 14, 2026', desired: 'Get the estate settled properly'},
    tenant: {label: 'Tenant deposit', contact: 'Avery Morgan', email: 'avery.morgan@example.com', jurisdiction: 'Example City', statement: 'My landlord has not returned my security deposit after I moved out. I have my lease and the emails I sent to request the deposit.', dates: 'Moved out on October 1, 2026', desired: 'Recover the deposit'},
    employment: {label: 'Employment', contact: 'Jordan Ellis', email: 'jordan.ellis@example.com', jurisdiction: 'Example City', statement: 'My employer dismissed me last week. I believe I also have unpaid wages. I have my employment agreement and recent pay statements.', dates: 'Dismissal reported on November 6, 2026', desired: 'Understand the next steps and recover unpaid wages'},
    unclear: {label: 'Unclear', contact: 'Casey Lane', email: 'casey.lane@example.com', jurisdiction: '', statement: 'I have a problem with someone and would like to know if your firm can help.', dates: '', desired: ''}
  };
  const FIELDS = ['contact', 'email', 'jurisdiction', 'statement', 'dates', 'desired'];

  function clean(value, limit) {
    return String(value == null ? '' : value).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim().slice(0, limit);
  }
  const norm = value => clean(value, 4000).toLowerCase().replace(/[‘’]/g, "'").replace(/[“”]/g, '"');

  // A sample key only when every field is exactly the sample's text. Any edit makes it custom text.
  function sampleKeyFor(fields) {
    return Object.keys(SAMPLES).find(key => FIELDS.every(field => clean(fields[field], 4000) === clean(SAMPLES[key][field], 4000))) || null;
  }
  function sourceText(inquiry) {
    return [inquiry.contact, inquiry.jurisdiction, inquiry.statement, inquiry.dates, inquiry.desired].map(value => clean(value, 4000)).join('\n');
  }

  function classify(statement) {
    const hits = Object.entries(CATEGORIES).filter(([key]) => key !== 'review')
      .map(([key, type]) => ({key, matches: type.terms.filter(term => term.test(statement)).map(term => statement.match(term)[0])}))
      .filter(hit => hit.matches.length);
    if (hits.length !== 1) {
      return {key: 'review', reason: hits.length ? 'Mixed signals: ' + hits.map(hit => CATEGORIES[hit.key].name).join('; ') + '. Staff must select the category.' : 'No supported category signal found. Ask for more detail and let staff classify the inquiry.'};
    }
    return {key: hits[0].key, reason: 'Matched intake terms: ' + [...new Set(hits[0].matches)].join(', ') + '. Staff review is required.'};
  }
  const checklist = key => CATEGORIES[key].docs.map(name => ({name, checked: false}));

  // The local brief: keyword rules and the person's own sentences. No model involved.
  function localBrief(inquiry) {
    const suggestion = classify(inquiry.statement || '');
    const sentences = clean(inquiry.statement, 4000).split(/(?<=[.!?])\s+/).filter(Boolean).slice(0, 6);
    return {
      source: 'rules', reason: suggestion.reason, category: suggestion.key, documents: checklist(suggestion.key),
      facts: sentences.map(text => ({text, quote: text, edited: false})),
      dates: inquiry.dates ? [clean(inquiry.dates, 200)] : [],
      names: inquiry.contact ? [{name: clean(inquiry.contact, 80), role: 'client', quote: clean(inquiry.contact, 80)}] : []
    };
  }

  // A name must appear as whole words in its quote ("Dan" is not "Daniel"). An "Estate of X" party also needs
  // the quote itself to show a death or an estate, for example "My mother Meera Raman passed away".
  function wholeName(name, text) {
    const words = clean(name, 120).toLowerCase().replace(/[^a-z0-9' -]/g, ' ').split(/\s+/).filter(Boolean);
    if (!words.length) return false;
    const pattern = new RegExp('(^|[^a-z0-9\'])' + words.map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+') + '($|[^a-z0-9\'])');
    return pattern.test(norm(text));
  }
  // "Estate of X" only when the inquiry ties X itself to a death or an estate: "X passed away", "X died",
  // "my late X" (or "my late mother X"), or "estate of X" in the inquiry's own words.
  function estateLinked(person, source) {
    const x = norm(person).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
    return new RegExp('\\b' + x + '\\s+(passed away|died|has died|is deceased)\\b|\\blate\\s+(\\w+\\s+)?' + x + '\\b|\\bestate of\\s+' + x + '\\b').test(source);
  }
  function nameSupported(item, source) {
    const estate = /^(the )?estate of /i.test(item.name);
    if (estate !== (item.role === 'estate')) return false;
    const person = item.name.replace(/^(the )?estate of /i, '');
    if (estate && !estateLinked(person, source)) return false;
    return wholeName(person, item.quote);
  }

  // People the inquiry names next to a relationship word ("my brother Daniel"). Plain rules, not AI.
  const ci = words => words.replace(/[a-z]/g, c => '[' + c + c.toUpperCase() + ']');
  const RELATION = new RegExp('\\b(?:' + ci('my|her|his|our|their') + ')\\s+(' + ci('brother|sister|mother|father|husband|wife|son|daughter|partner|spouse|uncle|aunt|cousin|nephew|niece|landlord|employer|boss|ex-husband|ex-wife|ex-partner|neighbou') + '?' + ci('r') + ')\\s+([A-Z][a-z]+(?:\\s+[A-Z][a-z]+)?)', 'g');
  function namedPeople(inquiry) {
    const found = [];
    for (const match of String(inquiry.statement || '').matchAll(RELATION)) {
      const name = match[2].replace(/\s+(Wants|Says|Is|Was|And|But|Has|Had)$/, '');
      if (!found.some(item => item.name === name)) found.push({name, relation: match[1].toLowerCase()});
    }
    return found;
  }

  // Check a brief against the inquiry text. Each fact IS a word-for-word excerpt of the inquiry (any model wording
  // is discarded). A name must appear inside its own cited words. Dates are excerpts. Documents come from the fixed
  // checklist and questions from the fixed list. Used on fresh model output and again on every cache read.
  function normalizeBrief(raw, inquiry) {
    if (!raw || typeof raw !== 'object' || !Object.prototype.hasOwnProperty.call(CATEGORIES, raw.category)) return null;
    const source = norm(sourceText(inquiry));
    const text = (value, limit) => (typeof value === 'string' ? clean(value, limit) : '');
    const grounded = (quote, min) => { const q = norm(quote); return q.length >= min && source.includes(q); };
    const list = (value, max) => (Array.isArray(value) ? value.slice(0, max) : []);
    const seen = new Set();
    const facts = list(raw.facts, 8).map(item => text(item && item.quote, 300))
      .filter(quote => grounded(quote, 8) && !seen.has(norm(quote)) && seen.add(norm(quote)))
      .map(quote => ({text: quote, quote, edited: false}));
    if (!facts.length) return null;
    const dates = list(raw.dates_reported || raw.dates, 6).map(item => text(typeof item === 'string' ? item : item && item.quote, 200)).filter(quote => grounded(quote, 4));
    const names = list(raw.names, 8).map(item => ({name: text(item && item.name, 80), role: item && item.role, quote: text(item && item.quote, 300)}))
      .filter(item => item.name && ROLES.includes(item.role) && !/[<>\[\]{}]/.test(item.name) && grounded(item.quote, 3) && nameSupported(item, source));
    return {category: raw.category, documents: checklist(raw.category), facts, dates: [...new Set(dates)], names};
  }
  const validateBrief = normalizeBrief;

  // Conflict check: plain name matching against the firm's contacts. A lawyer clears every match.
  function nameParts(name) {
    const words = clean(name, 120).toLowerCase().replace(/^(the )?estate of /, '').replace(/[^a-z\s'-]/g, ' ').split(/\s+/).filter(Boolean);
    return {first: words[0] || '', last: words[words.length - 1] || '', full: words.join(' ')};
  }
  function conflictMatches(name, contacts) {
    const wanted = nameParts(name);
    if (!wanted.full) return [];
    return (contacts || []).filter(contact => {
      const other = nameParts(contact.name);
      if (other.full === wanted.full) return true;
      if (wanted.full.split(' ').length < 2 || other.full.split(' ').length < 2 || other.last !== wanted.last) return false;
      // "D. Raman" can be "Daniel Raman": compare initials when either side gives only an initial.
      return other.first[0] === wanted.first[0] && (other.first.length <= 2 || wanted.first.length <= 2 || other.first === wanted.first);
    });
  }

  // Everyone the inquiry or the draft names must be listed as a party (whole-name match) or marked "not a party" by staff.
  function unresolvedPeople(inquiry) {
    const named = namedPeople(inquiry);
    for (const item of (inquiry.brief && inquiry.brief.names) || []) {
      if (item.role !== 'client' && item.role !== 'estate' && !named.some(n => n.name === item.name)) named.push({name: item.name, relation: item.role});
    }
    const parties = (inquiry.parties || []).filter(item => item.role !== 'estate');
    const resolved = inquiry.resolvedNames || {};
    return named.filter(item => !resolved[item.name] && !parties.some(party => wholeName(item.name, party.name)));
  }
  // Party hold: the named client must be listed, and staff must confirm the list. Returns a reason, or ''.
  function partyHold(inquiry) {
    const parties = inquiry.parties || [];
    const contact = norm(inquiry.contact);
    if (!parties.length) return 'The party list is empty. Add the named client and every other party.';
    if (contact && !parties.some(item => item.role === 'client' && norm(item.name) === contact)) return 'The named client must stay in the party list.';
    const open = unresolvedPeople(inquiry);
    if (open.length) return open.map(item => item.name + ' (' + item.relation + ')').join(', ') + ' named in the inquiry. Add as a party, or mark as not a party.';
    if (!inquiry.partiesConfirmed) return 'Confirm the party list first.';
    return '';
  }
  const openConflicts = (inquiry, contacts) => (inquiry.parties || []).filter(item =>
    conflictMatches(item.name, contacts).length && ((inquiry.conflicts || {})[item.name] || {}).state !== 'cleared');
  // Why Send is locked, or '' when it may go. One rule for the desk and the tests.
  function sendBlocker(inquiry, contacts) {
    if (inquiry.status === 'new' || inquiry.status === 'drafting') return 'Wait for the draft to finish.';
    if (inquiry.status !== 'ready' && inquiry.status !== 'classify') return 'This letter was already sent.';
    if (!inquiry.brief || inquiry.brief.category === 'review') return 'Choose a category first.';
    const hold = partyHold(inquiry);
    if (hold) return hold;
    if (openConflicts(inquiry, contacts).length) return 'The lawyer must clear the conflict match first.';
    if (!inquiry.letter || !inquiry.letter.fee) return 'Enter the fee.';
    if (!inquiry.reviewed) return 'Tick the review box first.';
    return '';
  }
  // Start a draft attempt. Only the same attempt may apply its result.
  function startDraft(inquiry, now) {
    inquiry.status = 'drafting';
    inquiry.draftAttempt = String(now) + '-' + Math.random().toString(36).slice(2, 8);
    inquiry.draftStartedAt = now;
    return inquiry.draftAttempt;
  }
  function applyDraft(inquiry, attempt, brief, now) {
    if (!inquiry || inquiry.status !== 'drafting' || inquiry.draftAttempt !== attempt) return false;
    inquiry.brief = brief;
    inquiry.reviewed = false;
    inquiry.conflicts = {};
    inquiry.parties = partiesFrom(inquiry, brief);
    inquiry.partiesConfirmed = false;
    inquiry.letter = null;
    inquiry.status = brief.category === 'review' ? 'classify' : 'ready';
    delete inquiry.draftAttempt;
    delete inquiry.draftStartedAt;
    return true;
  }
  // The client view's letter for one exact inquiry id. Never another inquiry's letter.
  function letterFor(store, id) {
    const inquiry = (store.inquiries || []).find(item => item.id === id);
    if (!inquiry) return {state: 'unknown', inquiry: null};
    if (!inquiry.letter || !['sent', 'signed', 'retained'].includes(inquiry.status)) return {state: 'waiting', inquiry};
    return {state: inquiry.status, inquiry};
  }

  function acknowledgement(fields) {
    const first = clean(fields.contact, 80).split(' ')[0] || 'there';
    return 'Hi ' + first + ', thank you for writing to ' + FIRM.name + '. A person from our team will review your message and reply by ' +
      FIRM.replyBy + '. This is an automatic reply. It is not legal advice, and it does not mean we act for you yet.';
  }

  // The letter uses only staff-confirmed parties and the firm's template.
  function letterText(inquiry, template, letter) {
    const estate = (inquiry.parties || []).find(item => item.role === 'estate');
    return 'Dear ' + clean(inquiry.contact, 80) + ', thank you for choosing ' + FIRM.name + '. We will ' + template.scope +
      (estate ? ' (' + estate.name + ')' : '') + '. ' + template.feeLabel + ': ' + letter.fee + '. ' +
      (letter.retainer > 0 ? 'Retainer due now: $' + Number(letter.retainer).toLocaleString('en-US') + ', paid to the firm’s configured payment destination. ' : '') +
      'Please read the full terms before you sign.';
  }

  // Parties start from the draft's names (plus the contact). Staff confirm or correct the list.
  function partiesFrom(inquiry, brief) {
    const list = (brief.names || []).map(item => ({name: item.name, role: item.role, quote: item.quote || '', addedBy: 'draft'}));
    if (inquiry.contact && !list.some(item => item.name.toLowerCase() === inquiry.contact.toLowerCase())) list.unshift({name: inquiry.contact, role: 'client', quote: inquiry.contact, addedBy: 'draft'});
    return list;
  }

  function sampleWorkspace(now) {
    const day = 86400000;
    // Fixed offsets back from now, so samples are never in the future and a new inquiry always sorts first.
    const at = (daysAgo, hoursAgo, minutesAgo) => now - daysAgo * day - hoursAgo * 3600000 - minutesAgo * 60000;
    const event = (time, text, sys) => ({at: time, text, sys: !!sys});
    const facts = list => list.map(([, quote]) => ({text: quote, quote, edited: false}));
    const docs = (key, checked) => checklist(key).map((doc, i) => Object.assign(doc, {checked: i < checked}));
    const make = (n, fields, received, status, brief, extra) => {
      const inquiry = Object.assign({id: 'INT-' + String(n).padStart(3, '0'), source: 'web', sampleKey: null, receivedAt: received, ackAt: received,
        status, brief, conflicts: {}, partiesConfirmed: false, reviewed: false, letter: null, matter: null, events: []}, fields, extra || {});
      inquiry.parties = inquiry.parties || partiesFrom(inquiry, brief);
      inquiry.events.unshift(event(received, 'Web form received. Acknowledgement sent (simulated email).'),
        event(received + 11000, brief.source === 'ai' ? 'AI draft brief ready (Claude Haiku, sample). Lead created in Clio (simulated).' : 'Local rules brief ready. Lead created in Clio (simulated).', true));
      return inquiry;
    };
    const marcus = make(13, {contact: 'Marcus Webb', email: 'marcus.webb@example.com', jurisdiction: 'Example City',
      statement: 'I want to change the custody schedule for my daughter. Her mother moved to another town in October and the current weekday schedule no longer works for school. We have a custody order from 2024.',
      dates: 'Mother moved in October 2026', desired: 'A new schedule that fits school'}, at(0, 1, 35), 'ready',
      {source: 'ai', model: 'sample', category: 'family', documents: docs('family', 1),
        facts: facts([['He wants to change the custody schedule for his daughter.', 'I want to change the custody schedule for my daughter'], ['Her mother moved to another town in October.', 'Her mother moved to another town in October'], ['The weekday schedule no longer works for school.', 'the current weekday schedule no longer works for school'], ['There is a custody order from 2024.', 'We have a custody order from 2024']]),
        dates: ['Mother moved in October 2026'], names: [{name: 'Marcus Webb', role: 'client', quote: 'Marcus Webb'}]});
    const tomFields = {contact: 'Tom Becker', email: 'tom.becker@example.com', jurisdiction: '', statement: 'I have a problem with a contract and need advice about what to do next.', dates: '', desired: ''};
    const tom = make(12, tomFields, at(0, 3, 10), 'classify', Object.assign(localBrief(tomFields), {category: 'review', documents: checklist('review')}));
    const lena = make(11, {contact: 'Lena Ortiz', email: 'lena.ortiz@example.com', jurisdiction: 'Example City',
      statement: 'My husband and I want to apply for his spousal visa. We married in June and he is currently abroad.', dates: 'Married in June 2026', desired: 'File the spousal visa'}, at(3, 2, 0), 'sent',
      {source: 'ai', model: 'sample', category: 'immigration', documents: docs('immigration', 2),
        facts: facts([['She and her husband want to apply for his spousal visa.', 'My husband and I want to apply for his spousal visa'], ['They married in June.', 'We married in June'], ['Her husband is currently abroad.', 'he is currently abroad']]),
        dates: ['Married in June 2026'], names: [{name: 'Lena Ortiz', role: 'client', quote: 'Lena Ortiz'}]},
      {partiesConfirmed: true, reviewed: true, letter: {template: 'immigration', fee: '$4,000', retainer: 2000, sentAt: at(2, 3, 58)}});
    lena.events.push(event(at(2, 4, 0), 'J. Ellis confirmed the parties and approved the brief.'), event(at(2, 3, 58), 'Engagement letter and $2,000 payment link sent (simulated).'));
    const avery = make(10, {contact: 'Avery Morgan', email: 'avery.morgan@example.com', jurisdiction: 'Example City', statement: SAMPLES.tenant.statement, dates: SAMPLES.tenant.dates, desired: SAMPLES.tenant.desired},
      at(5, 2, 0), 'retained',
      {source: 'ai', model: 'sample', category: 'tenant', documents: docs('tenant', 4),
        facts: facts([['Avery moved out and the landlord has not returned the security deposit.', 'My landlord has not returned my security deposit after I moved out'], ['Avery has the lease and the emails asking for the deposit.', 'I have my lease and the emails I sent to request the deposit']]),
        dates: ['Moved out on October 1, 2026'], names: [{name: 'Avery Morgan', role: 'client', quote: 'Avery Morgan'}]},
      {partiesConfirmed: true, reviewed: true, matter: '2026-117', conflicts: {'Avery Morgan': {state: 'cleared', by: 'the lawyer', at: at(4, 5, 0), note: 'Same person, existing client. No conflict.'}},
        letter: {template: 'tenant', fee: '$250 per hour', retainer: 1000, sentAt: at(4, 4, 55), signedAt: at(4, 1, 0), paidAt: at(4, 0, 58)}});
    avery.events.push(event(at(4, 4, 55), 'Engagement letter and $1,000 payment link sent (simulated).'), event(at(4, 1, 0), 'Avery Morgan signed the letter (simulated e-sign).'),
      event(at(4, 0, 58), 'Retainer paid (simulated). Matter 2026-117 opened in Clio (simulated).'));
    return {version: 2, nextId: 14, nextMatter: 118, selected: marcus.id, inquiries: [marcus, tom, lena, avery]};
  }

  function newInquiry(store, fields, source, now) {
    const id = 'INT-' + String(store.nextId).padStart(3, '0');
    store.nextId += 1;
    const clean100 = Object.fromEntries(FIELDS.map(key => [key, clean(fields[key], key === 'statement' ? 4000 : 300)]));
    const inquiry = Object.assign({id, source, sampleKey: sampleKeyFor(clean100), receivedAt: now, ackAt: source === 'web' ? now : null, status: 'new', brief: null,
      parties: [], partiesConfirmed: false, conflicts: {}, reviewed: false, letter: null, matter: null}, clean100);
    inquiry.events = [{at: now, sys: false, text: source === 'web' ? 'Web form received. Acknowledgement sent (simulated email): “' + acknowledgement(clean100) + '”' : 'Inquiry added by staff.'}];
    store.inquiries.unshift(inquiry);
    store.selected = id;
    return inquiry;
  }

  const STORE_KEY = 'practice-intake-v2';
  function loadStore(now) {
    try {
      const saved = JSON.parse(root.localStorage.getItem(STORE_KEY) || 'null');
      if (saved && saved.version === 2 && Array.isArray(saved.inquiries)) return {store: saved, ok: true};
      return {store: sampleWorkspace(now), ok: true};
    } catch {
      return {store: sampleWorkspace(now), ok: false};
    }
  }
  function saveStore(store) {
    try { root.localStorage.setItem(STORE_KEY, JSON.stringify(store)); return true; } catch { return false; }
  }

  root.PDCore = {CATEGORIES, ROLES, TEMPLATES, FIRM, SAMPLES, FIELDS, STORE_KEY, clean, sampleKeyFor, classify, checklist, localBrief, validateBrief,
    normalizeBrief, questionsFor, namedPeople, unresolvedPeople, partyHold, openConflicts, sendBlocker, startDraft, applyDraft, letterFor,
    conflictMatches, acknowledgement, letterText, partiesFrom, sampleWorkspace, newInquiry, loadStore, saveStore};
})(globalThis);
