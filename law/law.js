'use strict';
// Practice Desk: the intake desk. Drafts briefs through /api/brief and falls back to local rules.
(() => {
  const C = globalThis.PDCore;
  const contacts = globalThis.PD_CONTACTS || [];
  const $ = id => document.getElementById(id);
  let {store, ok: storageOk} = C.loadStore(Date.now());
  let editing = null; // index of the fact being edited

  // ---------- small helpers ----------
  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs || {})) {
      if (value == null || value === false) continue;
      if (key === 'class') el.className = value;
      else if (key === 'text') el.textContent = value;
      else if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
      else el.setAttribute(key, value === true ? '' : value);
    }
    for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
    return el;
  }
  const time = ms => new Date(ms).toLocaleTimeString('en-US', {hour: 'numeric', minute: '2-digit'});
  function when(ms) {
    const d = new Date(ms), now = new Date();
    if (d.toDateString() === now.toDateString()) return time(ms);
    return d.toLocaleDateString('en-US', {weekday: 'short'}) + ' ' + time(ms);
  }
  const money = n => '$' + Number(n).toLocaleString('en-US');
  const current = () => store.inquiries.find(item => item.id === store.selected) || store.inquiries[0] || null;
  function save() {
    storageOk = C.saveStore(store);
    $('storage-status').textContent = storageOk ? 'Saved in this browser.' : 'Browser storage is unavailable. Keep this tab open; changes may not survive a reload.';
  }
  function log(inquiry, text, sys) { inquiry.events.push({at: Date.now(), text, sys: !!sys}); }
  function unreview(inquiry) { if (!['sent', 'signed', 'retained', 'declined'].includes(inquiry.status)) inquiry.reviewed = false; }

  // ---------- drafting ----------
  const REASONS = {
    custom: 'Custom text stays in this browser and is never sent to an AI model. Practice Desk used its local rules, so the category and document list are basic. Use a sample inquiry to see the AI draft.',
    not_configured: 'AI drafting is not connected in this workspace. Practice Desk used its local rules, so the category and document list are basic. Check every field.',
    daily_cap: 'Today’s AI budget for this demo is used up. Practice Desk used its local rules. Check every field.',
    unavailable: 'The AI draft is not available right now. Practice Desk used its local rules instead, so the category and document list are basic. Check every field.'
  };
  async function draft(id) {
    const inquiry = store.inquiries.find(item => item.id === id);
    if (!inquiry || ['sent', 'signed', 'retained', 'declined'].includes(inquiry.status)) return;
    // Send stays locked while this attempt runs. Only this attempt may apply its result.
    const attempt = C.startDraft(inquiry, Date.now());
    save(); render();
    let brief = null, reason = 'custom';
    // Only fixed sample inquiries go to the server, by key. Custom text never leaves this browser.
    if (inquiry.sampleKey) {
      reason = 'unavailable';
      try {
        const response = await fetch('api/brief', {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify({sample: inquiry.sampleKey})});
        const data = await response.json().catch(() => null);
        if (response.ok && data && data.source === 'ai' && data.brief && Array.isArray(data.brief.facts) && C.CATEGORIES[data.brief.category]) {
          brief = Object.assign({}, data.brief, {source: 'ai', model: data.model, ms: data.ms, cached: !!data.cached});
        } else if (response.status === 404) reason = 'not_configured';
        else if (data && REASONS[data.reason]) reason = data.reason;
      } catch { reason = 'unavailable'; }
    }
    if (!brief) brief = Object.assign(C.localBrief(inquiry), {fallbackReason: reason});
    // Another tab may have changed the workspace while the draft ran.
    store = C.loadStore(Date.now()).store;
    const fresh = store.inquiries.find(item => item.id === id);
    if (!C.applyDraft(fresh, attempt, brief, Date.now())) return; // a newer attempt or a sent letter wins
    log(fresh, (brief.source === 'ai' ? 'AI draft brief ready (Claude Haiku' + (brief.cached ? ', cached sample' : ', ' + Math.max(1, Math.round(brief.ms / 1000)) + ' s') + ').' : brief.fallbackReason === 'custom' ? 'Local rules brief ready (custom text, no AI call).' : 'AI draft unavailable. Local rules brief ready.') + ' Lead created in Clio (simulated).', true);
    save(); render();
  }
  function draftWaiting() {
    for (const inquiry of store.inquiries) {
      const stale = inquiry.status === 'drafting' && Date.now() - (inquiry.draftStartedAt || 0) > 60000;
      if (inquiry.status === 'new' || stale) draft(inquiry.id);
    }
  }

  // ---------- conflict check ----------
  function partiesFor(inquiry) {
    return (inquiry.parties || []).map(item => ({...item, matches: C.conflictMatches(item.name, contacts)}));
  }

  // ---------- rendering ----------
  function render() {
    const items = store.inquiries.slice().sort((a, b) => b.receivedAt - a.receivedAt);
    $('empty').hidden = items.length > 0;
    $('desk').hidden = items.length === 0;
    renderTop(items);
    if (!items.length) { $('sync-preview').textContent = 'No inquiry selected.'; return; }
    if (!current()) store.selected = items[0].id;
    renderInbox(items);
    renderReview(current());
    renderSync(current());
  }

  function renderTop(items) {
    const count = statuses => items.filter(item => statuses.includes(item.status)).length;
    const stages = [['Brief ready', ['new', 'drafting', 'ready'], true], ['To classify', ['classify']], ['Letter sent', ['sent']], ['Payment pending', ['signed']], ['Retained', ['retained']]];
    $('pipeline').replaceChildren(...stages.map(([label, statuses, hot]) => h('div', {class: 'stage' + (hot ? ' hot' : '')}, h('b', {text: String(count(statuses))}), h('small', {text: label}))));
    const waits = items.filter(item => item.source === 'web' && item.ackAt).map(item => (item.ackAt - item.receivedAt) / 1000).sort((a, b) => a - b);
    const median = waits.length ? waits[Math.floor(waits.length / 2)] : null;
    $('kpi').replaceChildren('Sample acknowledgement time', h('b', {text: median == null ? 'No inquiries yet' : median < 60 ? 'Under 1 min median' : Math.round(median / 60) + ' min median'}), 'Simulated email, every web inquiry');
  }

  const TAGS = {new: ['Drafting the brief', ''], drafting: ['Drafting the brief', ''], ready: ['Brief ready', ''], classify: ['To classify', 'warn'], sent: ['Letter sent · not signed', 'plain'], signed: ['Signed · payment pending', 'warn'], retained: ['Retained', 'ok'], declined: ['Declined · conflict', 'plain']};
  function renderInbox(items) {
    $('inbox-count').textContent = String(items.length);
    $('inbox').replaceChildren(...items.map(item => {
      const [label, tone] = TAGS[item.status] || ['', ''];
      return h('li', null, h('button', {type: 'button', 'aria-current': item.id === store.selected ? 'true' : 'false', onclick: () => { store.selected = item.id; editing = null; save(); render(); $('review').querySelector('h2')?.focus(); }},
        h('span', {class: 'who'}, h('span', {text: item.contact || 'No name given'}), h('span', {text: when(item.receivedAt)})),
        h('span', {class: 'what', text: item.statement}),
        h('span', {class: 'tag ' + tone, text: label})));
    }));
  }

  function renderReview(inquiry) {
    const brief = inquiry.brief;
    const category = brief ? C.CATEGORIES[brief.category] : null;
    const title = (inquiry.contact || 'No name given') + (category ? ' · ' + category.name : '');
    const head = h('section', {class: 'panel'}, h('div', {class: 'case-head'},
      h('div', null,
        h('span', {class: 'step', text: 'Inquiry ' + inquiry.id + ' · ' + (inquiry.source === 'web' ? 'web form' : 'added by staff') + ' · ' + when(inquiry.receivedAt)}),
        h('h2', {tabindex: '-1', text: title}),
        h('div', {class: 'meta'}, inquiry.jurisdiction && h('span', {text: inquiry.jurisdiction}), inquiry.email && h('span', {text: inquiry.email}),
          inquiry.ackAt && h('span', {text: 'Acknowledgement sent ' + time(inquiry.ackAt) + ' (simulated)'}))),
      brief && (brief.source === 'ai'
        ? h('span', {class: 'ai-mark', text: 'AI draft' + (brief.ms && !brief.cached ? ' · ' + Math.max(1, Math.round(brief.ms / 1000)) + ' s' : '') + ' · staff review required'})
        : h('span', {class: 'tag warn', text: 'Local rules draft'}))));
    const parts = [head];
    if (!brief) {
      parts.push(h('section', {class: 'panel drafting', 'aria-busy': 'true'}, h('span', {class: 'step', text: 'Drafting the brief'}),
        h('p', {class: 'muted', text: 'Claude Haiku is organising the reported facts. This usually takes a few seconds.'}),
        h('span', {class: 'bar-skel', style: 'width:90%'}), h('span', {class: 'bar-skel', style: 'width:70%'}), h('span', {class: 'bar-skel', style: 'width:80%'})));
      parts.push(activity(inquiry));
      $('review').replaceChildren(...parts);
      return;
    }
    if (brief.source === 'rules' && brief.fallbackReason) {
      const custom = brief.fallbackReason === 'custom';
      parts.push(h('div', {class: custom ? 'notice' : 'error', role: custom ? 'status' : 'alert'}, REASONS[brief.fallbackReason] || REASONS.unavailable,
        brief.fallbackReason !== 'custom' && !locked(inquiry) && h('div', {class: 'actions', style: 'margin-top:8px'}, h('button', {type: 'button', class: 'secondary', onclick: () => draft(inquiry.id), text: 'Try the AI draft again'}))));
    }
    parts.push(h('div', {class: 'cols'}, factsPanel(inquiry), conflictPanel(inquiry)));
    parts.push(h('div', {class: 'cols'}, categoryPanel(inquiry), letterPanel(inquiry)));
    parts.push(activity(inquiry));
    $('review').replaceChildren(...parts);
  }

  const locked = inquiry => ['sent', 'signed', 'retained', 'declined'].includes(inquiry.status);

  function factsPanel(inquiry) {
    const facts = inquiry.brief.facts;
    const list = h('ul', {class: 'facts'}, facts.map((fact, index) => {
      if (editing === index && !locked(inquiry)) {
        const input = h('input', {value: fact.text, maxlength: '300', 'aria-label': 'Edit fact ' + (index + 1)});
        const form = h('form', {onsubmit: event => {
          event.preventDefault();
          const text = C.clean(input.value, 300);
          if (text && text !== fact.text) { fact.text = text; fact.edited = true; unreview(inquiry); log(inquiry, 'Staff edited a reported fact.'); }
          editing = null; save(); render();
        }}, input, h('button', {type: 'submit', text: 'Save'}), h('button', {type: 'button', class: 'secondary', text: 'Cancel', onclick: () => { editing = null; render(); }}));
        setTimeout(() => input.focus(), 0);
        return h('li', null, form);
      }
      const showQuote = fact.edited && fact.quote && fact.quote !== fact.text;
      return h('li', null, h('span', null, fact.text, showQuote && h('span', {class: 'quote', text: 'Original words: “' + fact.quote + '”'}), fact.edited && h('span', {class: 'edited', text: 'Edited by staff'})),
        !locked(inquiry) && h('button', {type: 'button', class: 'link', 'aria-label': 'Edit fact ' + (index + 1), text: 'Edit', onclick: () => { editing = index; render(); }}));
    }));
    return h('section', {class: 'panel'}, h('span', {class: 'step', text: '01 · Reported facts'}), list,
      h('p', {class: 'muted small', style: 'margin-top:10px', text: 'The person’s own words, picked from the inquiry. Nothing here is verified or assessed.'}),
      h('details', {class: 'original'}, h('summary', {text: 'Original inquiry text'}), h('blockquote', {text: inquiry.statement})));
  }

  function conflictPanel(inquiry) {
    const editable = !locked(inquiry);
    const role = r => r.charAt(0).toUpperCase() + r.slice(1);
    const changed = text => { inquiry.partiesConfirmed = false; unreview(inquiry); log(inquiry, text); save(); render(); };
    const parties = partiesFor(inquiry);
    const rows = h('ul', {class: 'parties'}, parties.map((p, index) => h('li', null,
      h('span', null, h('b', {text: p.name}), ' \u00b7 ' + role(p.role) + ' \u00b7 ', p.matches.length ? h('b', {text: p.matches.length + ' possible match' + (p.matches.length > 1 ? 'es' : '')}) : 'no match',
        p.addedBy === 'staff' && h('span', {class: 'edited', text: 'Added by staff'})),
      editable && !(p.role === 'client' && p.name.toLowerCase() === (inquiry.contact || '').toLowerCase()) && h('button', {type: 'button', class: 'link', text: 'Remove', 'aria-label': 'Remove party ' + p.name, onclick: () => {
        inquiry.parties.splice(index, 1); delete inquiry.conflicts[p.name]; changed('Staff removed a party: ' + p.name + '.');
      }}))));
    const parts = [h('span', {class: 'step', text: '02 \u00b7 Parties and conflict check'}),
      h('p', {class: 'small', style: 'margin-top:6px', text: 'Every person and organisation in the inquiry, matched against the firm\u2019s contacts in Clio (simulated). Plain name matching, not AI.'}), rows];
    if (editable) {
      const name = h('input', {maxlength: '80', 'aria-label': 'Party name', placeholder: 'Name'});
      const pick = h('select', {'aria-label': 'Party role'}, C.ROLES.map(r => h('option', {value: r, text: role(r)})));
      pick.value = 'other party';
      parts.push(h('form', {class: 'add-party', onsubmit: event => {
        event.preventDefault();
        const value = C.clean(name.value, 80);
        if (!value) { name.focus(); return; }
        inquiry.parties.push({name: value, role: pick.value, quote: '', addedBy: 'staff'});
        changed('Staff added a party: ' + value + ' (' + pick.value + ').');
      }}, name, pick, h('button', {type: 'submit', class: 'secondary', text: 'Add party'})));
      const hold = C.partyHold(Object.assign({}, inquiry, {partiesConfirmed: true}));
      const confirm = h('input', {type: 'checkbox', checked: inquiry.partiesConfirmed && !hold, disabled: !!hold, onchange: () => {
        inquiry.partiesConfirmed = confirm.checked; unreview(inquiry);
        if (confirm.checked) log(inquiry, 'J. Ellis confirmed the party list.');
        save(); render();
      }});
      parts.push(h('label', {class: 'check'}, confirm, 'All people and organisations in the inquiry are listed.'));
      if (hold) parts.push(h('p', {class: 'notice', role: 'status'}, h('b', {text: 'On hold. '}), hold));
      for (const person of C.unresolvedPeople(inquiry)) {
        parts.push(h('div', {class: 'actions named', style: 'margin-top:8px'}, h('span', {class: 'small', text: person.name + ' (' + person.relation + ')'}),
          h('button', {type: 'button', class: 'secondary', text: 'Add as other party', 'aria-label': 'Add ' + person.name + ' as other party', onclick: () => {
            inquiry.parties.push({name: person.name, role: 'other party', quote: '', addedBy: 'staff'});
            changed('Staff added a party: ' + person.name + ' (other party).');
          }}),
          h('button', {type: 'button', class: 'secondary', text: 'Not a party', 'aria-label': person.name + ' is not a party', onclick: () => {
            inquiry.resolvedNames = Object.assign({}, inquiry.resolvedNames, {[person.name]: {by: 'J. Ellis', at: Date.now()}});
            changed('J. Ellis marked ' + person.name + ' as not a party in this matter.');
          }})));
      }
    }
    for (const p of parties.filter(item => item.matches.length)) {
      const decision = inquiry.conflicts[p.name] || {};
      const found = p.matches.map(m => m.name + ', ' + m.role.toLowerCase() + ', ' + m.status + ' matter ' + m.matter).join('; ');
      const decide = (state, by, text) => { inquiry.conflicts[p.name] = {state, by, at: Date.now()}; if (state === 'declined') inquiry.status = 'declined'; unreview(inquiry); log(inquiry, text); save(); render(); };
      if (decision.state === 'cleared') { parts.push(h('div', {class: 'conflict clear'}, h('b', {text: 'Cleared by ' + decision.by + ', ' + time(decision.at) + '.'}), ' ' + (decision.note || 'No conflict with ' + found + '.'))); continue; }
      if (decision.state === 'declined') { parts.push(h('div', {class: 'conflict'}, h('b', {text: 'Declined by the lawyer: conflict with ' + found + '.'}), ' The firm will not take this matter.')); continue; }
      parts.push(h('div', {class: 'conflict'}, h('b', {text: 'Possible match for ' + p.name + ': '}), found + '. ',
        decision.state === 'lawyer' ? 'Recorded by ' + decision.by + '. Waiting for the lawyer.' : 'Record it for the lawyer. Only the lawyer can clear a match.',
        editable && h('div', {class: 'actions', style: 'margin-top:8px'}, decision.state === 'lawyer'
          ? [h('button', {type: 'button', class: 'secondary', text: 'Lawyer: no conflict, clear it', onclick: () => decide('cleared', 'the lawyer', 'The lawyer cleared the match for ' + p.name + ': no conflict.')}),
            h('button', {type: 'button', class: 'secondary', text: 'Lawyer: conflict, decline', onclick: () => decide('declined', 'the lawyer', 'The lawyer declined the matter: conflict for ' + p.name + '.')})]
          : h('button', {type: 'button', class: 'secondary', text: 'Record for the lawyer', onclick: () => decide('lawyer', 'J. Ellis', 'J. Ellis recorded the possible match for ' + p.name + ' for the lawyer.')}))));
    }
    return h('section', {class: 'panel'}, parts);
  }

  function categoryPanel(inquiry) {
    const brief = inquiry.brief;
    const select = h('select', {id: 'category', disabled: locked(inquiry), onchange: () => {
      brief.category = select.value;
      brief.documents = C.CATEGORIES[select.value].docs.map(name => ({name, checked: false}));
      inquiry.status = select.value === 'review' ? 'classify' : 'ready';
      inquiry.letter = null; unreview(inquiry); log(inquiry, 'Staff set the category: ' + C.CATEGORIES[select.value].name + '.');
      save(); render();
    }}, Object.entries(C.CATEGORIES).map(([key, type]) => h('option', {value: key, selected: key === brief.category, text: type.name})));
    const docs = brief.documents.map(doc => {
      const box = h('input', {type: 'checkbox', checked: doc.checked, disabled: locked(inquiry), onchange: () => { doc.checked = box.checked; save(); }});
      return h('label', {class: 'check'}, box, doc.name);
    });
    const dates = brief.dates.length
      ? brief.dates.map(date => h('p', {class: 'notice'}, 'Date reported: ' + date + '. ', h('b', {text: 'Staff check any filing deadline.'}), ' Practice Desk does not compute deadlines.'))
      : [h('p', {class: 'notice', text: 'No dates reported. Ask about court dates or deadlines.'})];
    return h('section', {class: 'panel'}, h('span', {class: 'step', text: '03 · Category and documents'}),
      h('div', {class: 'field'}, h('label', {for: 'category', text: 'Category (staff can change)'}), select),
      brief.source === 'rules' && brief.reason && h('p', {class: 'muted small', text: brief.reason}),
      h('h3', {text: 'Documents to request'}), docs, dates,
      h('h3', {text: 'Missing information to ask for'}), h('p', {class: 'muted small', text: 'Staff only. A fixed checklist for this category, not written by AI.'}),
      h('ul', {class: 'small'}, C.questionsFor(brief.category).map(q => h('li', {text: q}))));
  }

  function letterPanel(inquiry) {
    const panel = h('section', {class: 'panel'}, h('span', {class: 'step', text: '04 · Engagement letter and payment link'}));
    const key = inquiry.brief.category;
    const template = C.TEMPLATES[key];
    if (!template) { panel.append(h('p', {class: 'notice', text: 'Choose a category first. Each category has the firm’s own letter template.'})); return panel; }
    const letter = inquiry.letter || {template: key, fee: template.fee, retainer: template.retainer};
    if (!inquiry.letter) inquiry.letter = letter;
    if (locked(inquiry)) {
      panel.append(h('div', {class: 'paper', text: C.letterText(inquiry, template, letter)}));
      if (inquiry.status === 'retained') panel.append(h('div', {class: 'success'}, 'Signed ' + time(letter.signedAt) + ' (simulated e-sign). ' + (letter.retainer > 0 ? 'Retainer of ' + money(letter.retainer) + ' paid ' + time(letter.paidAt) + ' (simulated payment). ' : ''), h('b', {text: 'Matter ' + inquiry.matter + ' opened in Clio (simulated).'})));
      else if (inquiry.status === 'signed') panel.append(h('p', {class: 'notice'}, 'Signed ' + time(letter.signedAt) + ' (simulated e-sign). ', h('b', {text: 'Payment pending.'}), ' The matter opens when the retainer is paid. ', h('a', {href: 'client.html?id=' + encodeURIComponent(inquiry.id), text: 'Open the client view'})));
      else if (inquiry.status === 'declined') panel.append(h('p', {class: 'notice', text: 'Declined after the conflict check. No letter was sent.'}));
      else panel.append(h('div', {class: 'success'}, 'Sent ' + time(letter.sentAt) + ' (simulated). Waiting for the client to sign' + (letter.retainer > 0 ? ' and pay' : '') + '. ', h('a', {href: 'client.html?id=' + encodeURIComponent(inquiry.id), text: 'Open the client view'})));
      return panel;
    }
    const fee = h('input', {id: 'fee', value: letter.fee, maxlength: '60', oninput: () => { letter.fee = C.clean(fee.value, 60); unreview(inquiry); save(); refresh(); }});
    const retainer = h('input', {id: 'retainer', value: String(letter.retainer), inputmode: 'numeric', maxlength: '7', oninput: () => { const n = Number(retainer.value.replace(/[^0-9]/g, '')); letter.retainer = Number.isFinite(n) ? n : 0; unreview(inquiry); save(); refresh(); }});
    const paper = h('div', {class: 'paper'});
    const reviewed = h('input', {type: 'checkbox', id: 'reviewed', checked: inquiry.reviewed, onchange: () => { inquiry.reviewed = reviewed.checked; save(); refresh(); }});
    const send = h('button', {type: 'button', id: 'send', text: letter.retainer > 0 ? 'Send letter and payment link' : 'Send letter'});
    const reason = h('span', {class: 'locked', id: 'send-reason'});
    const blocker = () => C.sendBlocker(inquiry, contacts);
    function refresh() {
      paper.replaceChildren(h('b', {text: 'Engagement letter (preview)'}), h('br'), C.letterText(inquiry, template, letter), ' ', h('span', {class: 'muted', text: 'Template text, not written by AI.'}));
      reviewed.checked = inquiry.reviewed;
      const why = blocker();
      send.disabled = !!why;
      send.textContent = letter.retainer > 0 ? 'Send letter and ' + money(letter.retainer) + ' payment link' : 'Send letter';
      reason.textContent = why;
    }
    send.addEventListener('click', () => {
      if (blocker()) return;
      letter.sentAt = Date.now();
      inquiry.status = 'sent';
      log(inquiry, 'J. Ellis approved the brief and the final letter.');
      log(inquiry, 'Engagement letter' + (letter.retainer > 0 ? ' and ' + money(letter.retainer) + ' payment link' : '') + ' sent to ' + (inquiry.email || inquiry.contact) + ' (simulated).');
      save(); render();
    });
    refresh();
    panel.append(
      h('div', {class: 'letter'},
        h('p', {class: 'template small'}, h('b', {text: 'Letter template: '}), template.name),
        h('div', null, h('label', {for: 'fee', text: template.feeLabel}), fee),
        h('div', null, h('label', {for: 'retainer', text: 'Retainer now ($)'}), retainer)),
      paper,
      h('p', {class: 'muted small', text: 'The payment link opens the firm’s own payment page (simulated here). Money goes to the firm’s configured payment destination, never through Practice Desk.'}),
      h('label', {class: 'check'}, reviewed, 'I checked the facts against the inquiry, the parties, and the final letter.'),
      h('div', {class: 'actions'}, send, reason));
    return panel;
  }

  function activity(inquiry) {
    const download = h('button', {type: 'button', class: 'secondary', text: 'Download brief', disabled: !inquiry.brief, onclick: () => downloadBrief(inquiry)});
    return h('section', {class: 'panel'}, h('div', {class: 'case-head'}, h('span', {class: 'step', text: 'Activity'}), h('span', {class: 'sync', text: 'Writes to: Clio (simulated) · e-sign (simulated) · firm payment page (simulated)'})),
      h('ul', {class: 'timeline'}, inquiry.events.map(event => h('li', null, h('time', {text: when(event.at)}), h('span', {class: event.sys ? 'sys' : '', text: event.text})))),
      h('div', {class: 'actions', style: 'margin-top:12px'}, download));
  }

  function briefText(inquiry) {
    const b = inquiry.brief;
    return ['Intake brief · ' + inquiry.id, inquiry.reviewed ? 'Status: staff reviewed.' : 'Status: draft, staff review required.',
      'Method: ' + (b.source === 'ai' ? 'AI draft (Claude Haiku, fixed rules), reviewed by staff.' : 'Local keyword rules and an extractive summary.'), '',
      'Contact: ' + (inquiry.contact || 'Not supplied'), 'Location, as reported: ' + (inquiry.jurisdiction || 'Not supplied'), 'Category: ' + C.CATEGORIES[b.category].name, '',
      'Reported facts:', ...b.facts.map(f => '- ' + f.text + (f.edited ? ' (edited by staff)' : '')), '',
      'Dates reported (staff check deadlines):', ...(b.dates.length ? b.dates.map(d => '- ' + d) : ['- None']), '',
      'Documents to request:', ...b.documents.map(d => '- [' + (d.checked ? 'x' : ' ') + '] ' + d.name), '',
      'Names for the conflict check:', ...partiesFor(inquiry).map(p => '- ' + p.name + ' (' + p.role + '): ' + (p.matches.length ? (inquiry.conflicts[p.name] || {}).state === 'cleared' ? 'match cleared' : 'possible match, not cleared' : 'no match')), '',
      'Original inquiry:', inquiry.statement, '',
      'The brief records the person’s account. Nothing is verified. No legal advice or deadline calculation is provided.'].join('\n');
  }
  function downloadBrief(inquiry) {
    const url = URL.createObjectURL(new Blob([briefText(inquiry)], {type: 'text/plain;charset=utf-8'}));
    const a = h('a', {href: url, download: 'intake-brief-' + inquiry.id + (inquiry.reviewed ? '-reviewed' : '-draft') + '.txt'});
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function renderSync(inquiry) {
    if (!inquiry.brief) { $('sync-preview').textContent = 'The lead is created when the brief is ready.'; return; }
    const lead = {lead: {name: inquiry.contact, email: inquiry.email || null, source: inquiry.source === 'web' ? 'Website form' : 'Phone or email',
      practice_area: C.CATEGORIES[inquiry.brief.category].name, summary: inquiry.brief.facts.map(f => f.text).join(' '), received_at: new Date(inquiry.receivedAt).toISOString()}};
    const out = [lead];
    if (inquiry.matter) out.push({matter: {display_number: inquiry.matter, client: inquiry.contact, practice_area: lead.lead.practice_area, status: 'Open',
      description: 'Opened after signed engagement letter' + (inquiry.letter && inquiry.letter.retainer > 0 ? ' and paid retainer' : '')}});
    $('sync-preview').textContent = JSON.stringify(out, null, 2);
  }

  // ---------- staff-added inquiries ----------
  const FIELDS = C.FIELDS;
  document.querySelectorAll('[data-sample]').forEach(button => button.addEventListener('click', () => {
    const sample = C.SAMPLES[button.dataset.sample];
    FIELDS.forEach(key => { $('f-' + key).value = sample[key] || ''; });
  }));
  $('add-form').addEventListener('submit', event => {
    event.preventDefault();
    const fields = Object.fromEntries(FIELDS.map(key => [key, $('f-' + key).value]));
    if (!C.clean(fields.statement, 4000)) { $('f-statement').focus(); return; }
    const inquiry = C.newInquiry(store, fields, 'staff', Date.now());
    $('add-form').reset();
    save(); render();
    draft(inquiry.id);
  });
  $('load-sample').addEventListener('click', () => { store = C.sampleWorkspace(Date.now()); save(); render(); });
  $('reset').addEventListener('click', () => { if (confirm('Replace this browser’s workspace with the sample inquiries?')) { store = C.sampleWorkspace(Date.now()); editing = null; save(); render(); } });
  $('clear-all').addEventListener('click', () => { if (confirm('Remove every inquiry from this browser?')) { store.inquiries = []; save(); render(); } });
  // The client view writes to the same browser storage. Pick up new inquiries and signatures.
  window.addEventListener('storage', event => {
    if (event.key !== C.STORE_KEY) return;
    store = C.loadStore(Date.now()).store;
    render(); draftWaiting();
  });

  if (!storageOk) $('storage-status').textContent = 'Browser storage is unavailable. Keep this tab open; changes may not survive a reload.';
  save(); render(); draftWaiting();
})();
