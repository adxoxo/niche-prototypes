import { answers, report, reservation, roster, units } from './fixtures'
import { assignOrder, closeOrder, triage, type Order } from './workflow'

const key = 'realest:maintenance-desk:v1'
const sample = assignOrder(null, report, triage(report, answers, { units, roster, reservation }))

export function readOrder(): Order | null {
  const raw = localStorage.getItem(key)
  if (raw === null) return null
  const saved = JSON.parse(raw)
  if (saved?.version !== 1 || saved.reportId !== report.id || !sample) throw new Error('Invalid sample workspace')
  if (saved.status === 'assigned') return sample
  if (saved.status === 'closed') return closeOrder(sample, sample.id)
  throw new Error('Invalid sample order status')
}

export function saveOrder(update: (current: Order | null) => Order | null): Promise<Order | null> {
  function write() {
    const current = readOrder()
    const next = update(current)
    if (next && next !== current) {
      localStorage.setItem(key, JSON.stringify({ version: 1, reportId: next.reportId, status: next.status }))
    }
    return next
  }
  return withWorkspaceLock(write)
}

export function resetOrder(): Promise<void> {
  return withWorkspaceLock(() => localStorage.removeItem(key))
}

function withWorkspaceLock<T>(operation: () => T): Promise<T> {
  if (navigator.locks) return navigator.locks.request(key, operation)
  return Promise.resolve().then(operation)
}

export function watchOrder(onChange: () => void) {
  const listener = (event: StorageEvent) => {
    if (event.key === key || event.key === null) onChange()
  }
  window.addEventListener('storage', listener)
  return () => window.removeEventListener('storage', listener)
}
