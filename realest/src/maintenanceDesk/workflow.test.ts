import { describe, expect, it, vi } from 'vitest'
import { answers, history, report, reservation, roster, units } from './fixtures'
import { assignOrder, buildIcs, closeOrder, ownerPack, previews, triage } from './workflow'
import { requestDraft } from './ai'
import { parseDraft } from './triage-contract'

const register = { units, roster, reservation }
const decision = triage(report, answers, register)

function assigned() {
  const order = assignOrder(null, report, decision)
  if (!order) throw new Error('Expected one assigned sample order')
  return order
}

describe('Maintenance desk workflow', () => {
  it('assigns the preapproved urgent report once', () => {
    const order = assigned()
    expect(order).toMatchObject({ id: 'MD-104', reportId: 'TR-104', status: 'assigned' })
    expect(assignOrder(order, report, decision)).toBe(order)
    expect(assignOrder(closeOrder(order, order.id), report, decision)?.status).toBe('closed')
  })

  it.each([
    { water: 'unknown', hazard: 'no' },
    { water: 'yes', hazard: 'unknown' },
    { water: 'yes', hazard: 'yes' },
  ] as const)('holds assignment for incomplete or hazardous answers ($water, $hazard)', (input) => {
    const hold = triage(report, input, register)
    expect(hold).toMatchObject({ kind: 'on-call', reviewer: 'On-call manager' })
    expect(assignOrder(null, report, hold)).toBeNull()
  })

  it('holds an unresolved unit, missing slot, or unapproved vendor', () => {
    expect(triage({ ...report, unitId: 'missing' }, answers, register).kind).toBe('on-call')
    expect(triage(report, answers, { ...register, reservation: null })).toMatchObject({
      kind: 'hold', reviewer: 'On-call manager', reason: 'No reserved slot is available.',
    })
    expect(triage(report, answers, { ...register, roster: [] }).kind).toBe('hold')
    expect(triage(report, { ...answers, water: 'no' }, register).kind).toBe('routine')
  })

  it('uses the same ID and slot in the calendar export and message previews', () => {
    const order = assigned()
    const ics = buildIcs(order)
    expect(ics).toContain('UID:MD-104@maintenance-desk.invalid\r\n')
    expect(ics).toContain('DTSTART:20261201T003000Z\r\nDTEND:20261201T010000Z\r\n')
    expect(previews(order).map((preview) => preview.orderId)).toEqual(['MD-104', 'MD-104'])
    expect(previews(order).every((preview) => preview.text.includes('18:30–19:00'))).toBe(true)
  })

  it('replaces the pending owner message with a dated closure preview', () => {
    const order = assigned()
    const [vendor, owner] = previews(closeOrder(order, order.id))
    expect(vendor.channel).toBe('Original assignment preview')
    expect(owner).toMatchObject({ orderId: 'MD-104', channel: 'Owner closure preview', photo: true })
    expect(owner.text).toContain('30 Nov at 18:56 Central time')
    expect(owner.text).toContain('confirmed the leak had stopped')
    expect(owner.text).not.toContain('pending')
    expect(previews({ ...closeOrder(order, order.id), photoAllowed: false })[1].photo).toBe(false)
  })

  it('keeps denied photos out of the previews and owner pack', () => {
    const privateReport = { ...report, photoAllowed: false }
    const order = assignOrder(null, privateReport, triage(privateReport, answers, register))!
    expect(previews(order).every((preview) => !preview.photo)).toBe(true)
    expect(ownerPack([...history, closeOrder(order, order.id)], order.ownerId).orders.find((row) => row.id === order.id)?.photoAllowed).toBe(false)
  })

  it('uses the property month and owner, and counts completion once', () => {
    const order = assigned()
    const records = [...history, order, { ...order, id: 'MD-105', openedAt: '2026-12-01T06:01:00Z' }]
    expect(ownerPack(records, order.ownerId)).toMatchObject({ open: 2, closed: 1 })
    expect(closeOrder(order, 'MD-999')).toBe(order)
    const closed = closeOrder(order, order.id)
    expect(closeOrder(closed, order.id)).toBe(closed)
    const pack = ownerPack([...history, closed], order.ownerId)
    expect(pack).toMatchObject({ open: 1, closed: 2 })
    expect(pack.orders.map((row) => row.id)).toEqual(['MD-104', 'MD-103', 'MD-102'])
  })

  it('snapshots October carry-ins and December closures at the November cutoff', () => {
    const order = assigned()
    const carryIn = { ...order, id: 'OCT-OPEN', openedAt: '2026-10-31T18:00:00Z' }
    const closedLater = {
      ...order, id: 'NOV-OPEN', status: 'closed' as const,
      completion: { at: '2026-12-01T06:00:00Z', note: 'December job evidence' },
    }
    const alreadyClosed = {
      ...carryIn, id: 'OCT-CLOSED', status: 'closed' as const,
      completion: { at: '2026-11-01T04:59:59Z', note: 'October job evidence' },
    }
    const pack = ownerPack([...history, carryIn, closedLater, alreadyClosed], order.ownerId)
    expect(pack).toMatchObject({ open: 3, closed: 1 })
    expect(pack.orders.find(({ id }) => id === 'OCT-OPEN')?.status).toBe('assigned')
    expect(pack.orders.find(({ id }) => id === 'NOV-OPEN')).toMatchObject({ status: 'assigned', completion: undefined })
    expect(pack.orders.some(({ id }) => id === 'OCT-CLOSED')).toBe(false)
  })
})

describe('Haiku draft boundary', () => {
  it('accepts sourced drafts and rejects extra fields or invalid sources', () => {
    const draft = { category: 'plumbing', sourceFields: ['report'] }
    expect(parseDraft(draft)).toEqual(draft)
    expect(parseDraft({ ...draft, priority: 'urgent' })).toBeNull()
    expect(parseDraft({ ...draft, sourceFields: ['vendor'] })).toBeNull()
    expect(parseDraft({ ...draft, sourceFields: ['water'] })).toBeNull()
    expect(parseDraft({ ...draft, category: 'electrical' })).toBeNull()
    expect(parseDraft({ ...draft, summary: 'Water is reported under the sink.' })).toBeNull()
  })

  it('renders the canonical safety answers with the provider’s classification', async () => {
    const send = vi.fn().mockResolvedValue(Response.json({ category: 'plumbing', sourceFields: ['report'] }))
    const draft = await requestDraft(answers, send)
    expect(draft).toMatchObject({ source: 'haiku', category: 'plumbing' })
    expect(draft.summary).toContain('Water is still flowing.')
    expect(draft.summary).toContain('The tenant reported no electrical risk or flooding.')
  })

  it('uses canonical facts after a fake provider contradicts the report and adds an action', async () => {
    const send = vi.fn().mockResolvedValue(Response.json({
      summary: 'Water stopped and flooding was confirmed. Dispatch an electrician.',
      category: 'plumbing',
      sourceFields: ['report', 'water', 'hazard'],
    }))
    const draft = await requestDraft(answers, send)
    expect(draft).toMatchObject({ source: 'fallback', category: 'plumbing' })
    expect(draft.summary).toContain('Water is still flowing.')
    expect(draft.summary).toContain('The tenant reported no electrical risk or flooding.')
  })

  it('returns the rule-based draft when the provider fails or returns an invalid result', async () => {
    const call = vi.fn().mockRejectedValueOnce(new Error('Timeout')).mockResolvedValueOnce(Response.json({ summary: 'Wrong format' }))
    for (let run = 0; run < 2; run++) {
      expect(await requestDraft(answers, call)).toMatchObject({ source: 'fallback', category: 'plumbing' })
    }
    expect(JSON.parse(call.mock.calls[0][1].body)).toEqual({ reportId: 'TR-104', ...answers })
  })
})
