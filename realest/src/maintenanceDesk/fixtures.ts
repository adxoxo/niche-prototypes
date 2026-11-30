import type { Answers, OrderSummary, Report, Reservation, Unit, Vendor } from './workflow'

export const property = 'Mossglass Court'
export const propertyZone = 'America/Chicago'
// Chicago is on daylight time at the start of November and standard time at the cutoff.
export const packWindow = {
  start: '2026-11-01T05:00:00Z',
  end: '2026-12-01T06:00:00Z',
}
export const packTitle = 'November owner pack'

export const report: Report = {
  id: 'TR-104',
  title: 'Kitchen sink leak',
  text: 'Water is leaking under the kitchen sink. I’ve attached a photo.',
  unitId: 'mossglass-2b',
  receivedAt: '2026-12-01T00:10:00Z',
  photoAllowed: true,
}
export const answers: Answers = { water: 'yes', hazard: 'no' }

export const units: Unit[] = [
  { id: 'mossglass-2b', label: 'Unit 2B', property, ownerId: 'mossglass-owner' },
  { id: 'bayfern-1a', label: 'Unit 1A', property: 'Bayfern Row', ownerId: 'bayfern-owner' },
]
export const roster: Vendor[] = [
  { id: 'example-plumbing', name: 'Example Plumbing', property, approved: true },
]
export const reservation: Reservation = {
  id: 'mossglass-evening-01',
  vendorId: 'example-plumbing',
  start: '2026-12-01T00:30:00Z',
  end: '2026-12-01T01:00:00Z',
  available: true,
}
export const completion = {
  at: '2026-12-01T00:56:00Z',
  note: 'The vendor replaced the sink trap and confirmed the leak had stopped.',
}
export const history: OrderSummary[] = [
  {
    id: 'MD-103', title: 'Entry light flicker', unit: 'Common area', ownerId: 'mossglass-owner',
    status: 'assigned', openedAt: '2026-11-29T15:00:00Z', photoAllowed: false,
  },
  {
    id: 'MD-102', title: 'Door closer repair', unit: 'Common area', ownerId: 'mossglass-owner',
    status: 'closed', openedAt: '2026-11-14T16:00:00Z', photoAllowed: false,
    completion: { at: '2026-11-14T18:00:00Z', note: 'The vendor adjusted the door closer.' },
  },
  {
    id: 'MD-101', title: 'Hallway hinge repair', unit: 'Unit 1A', ownerId: 'bayfern-owner',
    status: 'closed', openedAt: '2026-11-12T16:00:00Z', photoAllowed: false,
    completion: { at: '2026-11-12T18:00:00Z', note: 'The vendor replaced the hinge.' },
  },
]
