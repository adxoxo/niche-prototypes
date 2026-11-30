import { completion, packWindow, propertyZone } from './fixtures'

export type Answer = 'yes' | 'no' | 'unknown'
export interface Answers { water: Answer; hazard: Answer }
export interface Report {
  id: string
  title: string
  text: string
  unitId: string
  receivedAt: string
  photoAllowed: boolean
}
export interface Unit { id: string; label: string; property: string; ownerId: string }
export interface Vendor { id: string; name: string; property: string; approved: boolean }
export interface Reservation { id: string; vendorId: string; start: string; end: string; available: boolean }
interface Register { units: Unit[]; roster: Vendor[]; reservation: Reservation | null }

export type Decision =
  | { kind: 'on-call' | 'hold'; reason: string; reviewer: 'On-call manager' }
  | { kind: 'routine'; reason: string }
  | { kind: 'urgent'; reason: string; unit: Unit; vendor: Vendor; slot: Reservation }

export interface OrderSummary {
  id: string
  title: string
  unit: string
  ownerId: string
  status: 'assigned' | 'closed'
  openedAt: string
  photoAllowed: boolean
  completion?: typeof completion
}
export interface Order extends OrderSummary {
  reportId: string
  property: string
  vendor: string
  slot: Reservation
}

export function isKnownAnswer(value: unknown): value is 'yes' | 'no' {
  return value === 'yes' || value === 'no'
}

export function triage(report: Report, answers: Answers, register: Register): Decision {
  const unit = register.units.find(({ id }) => id === report.unitId)
  if (!unit) return { kind: 'on-call', reviewer: 'On-call manager', reason: 'The unit is missing from the register.' }
  if (answers.hazard === 'yes') {
    return { kind: 'on-call', reviewer: 'On-call manager', reason: 'The tenant reported a hazard.' }
  }
  if (!isKnownAnswer(answers.water) || !isKnownAnswer(answers.hazard)) {
    return { kind: 'on-call', reviewer: 'On-call manager', reason: 'A safety answer is missing.' }
  }
  if (answers.water === 'no') {
    return { kind: 'routine', reason: 'The tenant says the water stopped. Staff select the next suitable slot.' }
  }
  const slot = register.reservation
  if (!slot?.available) return { kind: 'hold', reviewer: 'On-call manager', reason: 'No reserved slot is available.' }
  const vendor = register.roster.find(({ id, approved, property }) => id === slot.vendorId && approved && property === unit.property)
  if (!vendor) return { kind: 'hold', reviewer: 'On-call manager', reason: 'The reserved vendor is absent from the approved roster.' }
  return { kind: 'urgent', reason: 'Water is still flowing. The tenant reported no electrical risk or flooding.', unit, vendor, slot }
}

export function assignOrder(existing: Order | null, report: Report, decision: Decision): Order | null {
  if (existing || decision.kind !== 'urgent') return existing
  return {
    id: 'MD-104',
    reportId: report.id,
    title: report.title,
    property: decision.unit.property,
    ownerId: decision.unit.ownerId,
    unit: decision.unit.label,
    vendor: decision.vendor.name,
    slot: decision.slot,
    status: 'assigned',
    openedAt: report.receivedAt,
    photoAllowed: report.photoAllowed,
  }
}

export function closeOrder(order: Order, orderId: string): Order {
  if (order.id !== orderId || order.status === 'closed') return order
  return { ...order, status: 'closed', completion }
}

const day = new Intl.DateTimeFormat('en-GB', { timeZone: propertyZone, day: 'numeric', month: 'short' })
const time = new Intl.DateTimeFormat('en-GB', { timeZone: propertyZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
export const localDay = (value: string) => day.format(new Date(value))
export const localTime = (value: string) => time.format(new Date(value))
export const slotTime = (slot: Reservation) => localTime(slot.start) + '–' + localTime(slot.end)

export function ownerPack(records: OrderSummary[], ownerId: string) {
  const start = Date.parse(packWindow.start)
  const cutoff = Date.parse(packWindow.end)
  const orders = records
    .filter((order) => order.ownerId === ownerId && Date.parse(order.openedAt) < cutoff && (
      !order.completion || Date.parse(order.completion.at) >= start
    ))
    .map((order): OrderSummary => {
      if (order.completion && Date.parse(order.completion.at) < cutoff) {
        return { ...order, status: 'closed' }
      }
      return { ...order, status: 'assigned', completion: undefined }
    })
    .sort((left, right) => Date.parse(right.openedAt) - Date.parse(left.openedAt))
  const closed = orders.filter((order) => order.status === 'closed').length
  return { orders, open: orders.length - closed, closed }
}

export function previews(order: Order) {
  const slot = localDay(order.slot.start) + ', ' + slotTime(order.slot) + ' Central time'
  const closure = order.completion
  const place = order.property + ', ' + order.unit
  const ownerMessage = closure
    ? 'The repair at ' + place + ' was confirmed on ' + localDay(closure.at) + ' at ' + localTime(closure.at) + ' Central time. ' + closure.note
    : 'We received a report of an active sink leak at ' + place + '. ' + order.vendor + ' is assigned for ' + slot + '. The repair is pending.'
  return [
    {
      orderId: order.id,
      channel: closure ? 'Original assignment preview' : 'Vendor text preview',
      text: 'Inspect and repair the reported sink leak at ' + order.property + ', ' + order.unit + '. Scheduled for ' + slot + '.',
      photo: false,
    },
    {
      orderId: order.id,
      channel: closure ? 'Owner closure preview' : 'Owner message preview',
      text: ownerMessage,
      photo: order.photoAllowed,
    },
  ]
}

export function buildIcs(order: Order) {
  const utc = (value: string) => new Date(value).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z')
  const escapeText = (value: string) => value.replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/([,;])/g, '\\$1')
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Property Operations//Maintenance Desk Demo//EN',
    'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    'UID:' + order.id + '@maintenance-desk.invalid',
    'DTSTAMP:' + utc(order.openedAt),
    'DTSTART:' + utc(order.slot.start),
    'DTEND:' + utc(order.slot.end),
    'SUMMARY:' + escapeText(order.id + ' ' + order.title + ' (fictional)'),
    'LOCATION:' + escapeText(order.property + ', ' + order.unit),
    'DESCRIPTION:' + escapeText('Fictional work order for ' + order.vendor + '.'),
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ].join('\r\n')
}
