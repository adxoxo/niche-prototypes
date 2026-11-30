'use strict';
// Practice Desk client view: a simulated web form, the acknowledgement, and the e-sign and payment steps.
// It writes to the same browser workspace as the desk. The desk drafts the brief.
(() => {
  const C = globalThis.PDCore;
  const $ = id => document.getElementById(id);
  let store = C.loadStore(Date.now()).store;
  let lastId = null;
  const save = () => C.saveStore(store);
  const time = ms => new Date(ms).toLocaleTimeString('en-US', {hour: 'numeric', minute: '2-digit'});
  const money = n => '$' + Number(n).toLocaleString('en-US');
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
  const log = (inquiry, text) => inquiry.events.push({at: Date.now(), text, sys: false});

  // ---------- views ----------
  function show(view) {
    document.querySelectorAll('[data-view]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.view === view)));
    document.querySelectorAll('[data-screen]').forEach(s => { s.hidden = s.dataset.screen !== view; });
    $('where').textContent = view === 'form' ? 'firm.example/contact' : view === 'reply' ? 'Mail' : 'sign.example';
    if (view === 'reply') renderReply();
    if (view === 'letter') renderLetter();
  }
  document.querySelectorAll('[data-view]').forEach(b => b.addEventListener('click', () => show(b.dataset.view)));
  const tick = () => { $('clock').textContent = time(Date.now()); };
  tick(); setInterval(tick, 30000);

  // ---------- 1. write in ----------
  const FIELDS = C.FIELDS;
  Object.entries(C.SAMPLES).forEach(([key, sample]) => $('sample').add(new Option(sample.label, key)));
  $('sample').add(new Option('Write your own (local rules only)', ''));
  function fill(key) {
    const sample = C.SAMPLES[key] || {};
    FIELDS.forEach(field => { $('c-' + field).value = sample[field] || ''; });
    kind();
  }
  function kind() {
    const fields = Object.fromEntries(FIELDS.map(field => [field, $('c-' + field).value]));
    $('text-kind').textContent = C.sampleKeyFor(fields)
      ? 'Fixed sample: the firm’s desk gets an AI draft brief for it.'
      : 'Custom text: it stays in this browser. The desk uses its local rules, with no AI call.';
  }
  $('sample').addEventListener('change', () => fill($('sample').value));
  ['c-contact', 'c-email', 'c-statement'].forEach(id => $(id).addEventListener('input', kind));
  $('client-form').addEventListener('submit', event => {
    event.preventDefault();
    const fields = Object.fromEntries(FIELDS.map(field => [field, $('c-' + field).value]));
    if (!C.clean(fields.statement, 4000)) { $('c-statement').focus(); return; }
    store = C.loadStore(Date.now()).store;
    const inquiry = C.newInquiry(store, fields, 'web', Date.now());
    lastId = inquiry.id;
    save();
    show('reply');
  });

  // ---------- 2. reply ----------
  function renderReply() {
    store = C.loadStore(Date.now()).store;
    const inquiry = store.inquiries.find(item => item.id === lastId) || store.inquiries.find(item => item.source === 'web');
    if (!inquiry) { $('mail').replaceChildren(h('p', {class: 'muted', text: 'No message yet. Send the form first.'})); return; }
    $('mail').replaceChildren(h('div', {class: 'from'}, 'From: Example Firm intake', h('br'), 'Subject: We received your message', h('br'), 'Sent ' + time(inquiry.ackAt || inquiry.receivedAt)),
      C.acknowledgement(inquiry));
  }

  // ---------- 3. sign and pay ----------
  // The letter for one exact inquiry: the id in the link, or the inquiry sent from this page. Never another inquiry's letter.
  function targetId() { return new URLSearchParams(location.search).get('id') || lastId; }
  function waiting() {
    store = C.loadStore(Date.now()).store;
    const id = targetId();
    return id ? C.letterFor(store, id) : {state: 'none', inquiry: null};
  }
  function renderLetter(message) {
    const {state, inquiry} = waiting();
    const body = $('letter-body');
    if (state === 'none') {
      body.replaceChildren(h('p', {class: 'muted', text: 'Open the letter from its link. In this demo, use “Open the client view” on the desk after a letter is sent.'}));
      return;
    }
    if (state === 'unknown') {
      body.replaceChildren(h('p', {class: 'notice', role: 'status', text: 'This letter link is not valid in this browser. Ask the firm for a new link.'}));
      return;
    }
    if (state === 'waiting') {
      body.replaceChildren(h('p', {class: 'notice', role: 'status', text: 'Your engagement letter is not ready yet. The firm sends it after a person reviews your inquiry and a lawyer clears the conflict check.'}));
      return;
    }
    lastId = inquiry.id;
    if (inquiry.status === 'retained') {
      body.replaceChildren(h('div', {class: 'success', text: (inquiry.letter.retainer > 0 ? 'Paid. ' : 'Signed. ') + 'Your matter ' + inquiry.matter + ' is open. We will be in touch today.'}));
      return;
    }
    const template = C.TEMPLATES[inquiry.letter.template];
    const letter = inquiry.letter;
    const parts = [h('div', {class: 'paper', text: C.letterText(inquiry, template, letter)})];
    if (inquiry.status === 'sent') {
      const name = h('input', {id: 'sign-name', maxlength: '100', autocomplete: 'off', 'aria-describedby': 'sign-help'});
      parts.push(h('form', {onsubmit: event => {
        event.preventDefault();
        if (C.clean(name.value, 100).toLowerCase() !== C.clean(inquiry.contact, 100).toLowerCase()) { renderLetter('Type your full name exactly as it appears in the letter.'); return; }
        const fresh = waiting().inquiry;
        if (!fresh || fresh.id !== inquiry.id || fresh.status !== 'sent') { renderLetter(); return; }
        fresh.letter.signedAt = Date.now();
        log(fresh, fresh.contact + ' signed the letter (simulated e-sign).');
        if (fresh.letter.retainer > 0) fresh.status = 'signed';
        else openMatter(fresh);
        save(); renderLetter();
      }}, h('label', {for: 'sign-name', text: 'Type your full name to sign'}), h('p', {id: 'sign-help', class: 'muted small', text: 'Simulated e-sign. Nothing is signed for real.'}), name,
        h('button', {type: 'submit', style: 'margin-top:8px', text: 'Sign the letter'})));
    } else {
      parts.push(h('div', null, h('div', {class: 'row'}, h('span', {text: 'Signed'}), h('span', {text: inquiry.contact + ', ' + time(letter.signedAt)})),
        h('div', {class: 'row'}, h('span', {text: 'Retainer'}), h('span', {text: money(letter.retainer)}))));
      parts.push(h('button', {type: 'button', id: 'pay', text: 'Pay ' + money(letter.retainer) + ' on Example Firm’s payment page', onclick: () => pay(true)}));
      parts.push(h('button', {type: 'button', class: 'secondary', text: 'Simulate a failed payment', onclick: () => pay(false)}));
    }
    if (message) parts.push(h('p', {class: message.startsWith('Payment failed') || message.startsWith('Type') ? 'error' : 'success', role: 'alert', text: message}));
    body.replaceChildren(...parts);
  }
  function openMatter(inquiry) {
    if (inquiry.status === 'retained' || inquiry.matter) return; // repeat events open one matter only
    inquiry.matter = '2026-' + String(store.nextMatter || 118);
    store.nextMatter = (store.nextMatter || 118) + 1;
    inquiry.status = 'retained';
    log(inquiry, 'Matter ' + inquiry.matter + ' opened in Clio (simulated). Document request sent (simulated email).');
  }
  function pay(success) {
    const inquiry = waiting().inquiry;
    if (!inquiry || inquiry.status !== 'signed') { renderLetter(); return; } // a repeat click after payment does nothing
    if (!success) {
      log(inquiry, 'Retainer payment failed (simulated). The client can retry.');
      save(); renderLetter('Payment failed (simulated). Nothing was charged. Try again, or contact the firm.');
      return;
    }
    inquiry.letter.paidAt = Date.now();
    log(inquiry, 'Retainer of ' + money(inquiry.letter.retainer) + ' paid (simulated payment) to the firm’s configured payment destination.');
    openMatter(inquiry);
    save(); renderLetter();
  }

  fill('probate');
  show(new URLSearchParams(location.search).get('id') ? 'letter' : 'form');
})();
