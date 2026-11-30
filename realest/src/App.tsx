import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { loadWorkspace, saveWorkspace } from './workspace'
import { CompleteDialog } from './components/CompleteDialog'
import { DataError } from './components/DataError'
import { PhotoViewer } from './components/PhotoViewer'
import { PropertySection } from './components/PropertySection'
import { WorkspaceBrand } from './components/WorkspaceBrand'
import { sourceData } from './data/source'
import { formatCalendarDate, formatLongDate, todayLocal } from './domain/dates'
import { buildPropertyGroups, completeItem, countViews, filterGroupsByView } from './domain/maintenance'
import type { CompletionPhoto, CompletionRecord, LoadResult, MaintenanceData, TaskView } from './domain/types'

const Desk = lazy(() => import('./maintenanceDesk/Desk'))

const ALL_PROPERTIES = 'all'

const VIEW_OPTIONS: [TaskView, string][] = [
  ['all', 'All tasks'],
  ['due', 'Due & overdue'],
  ['completed-today', 'Completed today'],
]

const EMPTY_MESSAGE: Record<TaskView, string> = {
  all: 'No tasks match these filters.',
  due: 'No tasks are due or overdue for this selection.',
  'completed-today':
    'No tasks were completed today for this selection. Mark a task done, then return here. Records stay in this browser workspace.',
}

interface AppProps {
  /** Tests pass an invalid result here. The page normally uses the bundled CSVs. */
  source?: LoadResult
}

export default function App({ source = sourceData }: AppProps) {
  if (new URLSearchParams(globalThis.location?.search).get('view') === 'maintenance-desk') {
    return <Suspense fallback={<p className="shell" role="status">Opening the maintenance desk…</p>}><Desk /></Suspense>
  }
  return (
    <div className="shell">
      <header className="topbar">
        <WorkspaceBrand />
      </header>
      {source.ok ? <MaintenanceCalendar data={source.data} /> : <DataError errors={source.errors} />}
      <footer className="footer">
        <span>Mark done starts the next maintenance cycle. Records stay in this browser workspace.</span>
      </footer>
    </div>
  )
}

function MaintenanceCalendar({ data }: { data: MaintenanceData }) {
  const properties = data.properties
  const [storageReady, setStorageReady] = useState(false)
  const [storageStatus, setStorageStatus] = useState('Open workspace…')
  const saveQueue = useRef(Promise.resolve())
  const saveRevision = useRef(0)
  const [items, setItems] = useState(data.items)
  const [today, setToday] = useState(() => todayLocal())
  const [propertyFilter, setPropertyFilter] = useState(ALL_PROPERTIES)
  const [view, setView] = useState<TaskView>('all')
  const [lastCompletedId, setLastCompletedId] = useState<string | null>(null)
  const [confirmationId, setConfirmationId] = useState<string | null>(null)
  // The item whose completion dialog is open, with the date shown in it.
  const [pending, setPending] = useState<{ itemId: string; date: string } | null>(null)
  // Notes and photos by item ID. Like completions, they stay in browser memory only.
  const [completions, setCompletions] = useState<Record<string, CompletionRecord>>({})
  const [viewedPhoto, setViewedPhoto] = useState<CompletionPhoto | null>(null)
  const viewSelect = useRef<HTMLSelectElement>(null)
  const statusRegion = useRef<HTMLDivElement>(null)
  const content = useRef<HTMLElement>(null)
  // The item ID of a closed dialog. Its row button takes focus again after the next render.
  const focusCheckId = useRef<string | null>(null)

  useEffect(() => {
    let cancelled = false
    void loadWorkspace().then((saved) => {
      if (cancelled) return
      if (saved) { setItems(saved.items); setCompletions(saved.completions) }
      setStorageStatus('Saved in this browser')
      setStorageReady(true)
    }).catch(() => {
      if (cancelled) return
      setStorageStatus('Storage unavailable. Changes will last for this session only.')
      setStorageReady(true)
    })
    return () => { cancelled = true }
  }, [])

  useEffect(() => {
    if (!storageReady) return
    const revision = ++saveRevision.current
    setStorageStatus('Save workspace…')
    saveQueue.current = saveQueue.current.catch(() => {}).then(() => saveWorkspace(items, completions)).then(() => {
      if (revision === saveRevision.current) setStorageStatus('Saved in this browser')
    }).catch(() => {
      if (revision === saveRevision.current) setStorageStatus('Could not save. Keep this tab open and check browser storage.')
    })
  }, [items, completions, storageReady])

  // Keep "today" current when the user returns to the tab or window.
  useEffect(() => {
    function refreshToday() {
      if (document.visibilityState === 'visible') setToday(todayLocal())
    }
    window.addEventListener('focus', refreshToday)
    document.addEventListener('visibilitychange', refreshToday)
    return () => {
      window.removeEventListener('focus', refreshToday)
      document.removeEventListener('visibilitychange', refreshToday)
    }
  }, [])

  /** Mark done opens the completion dialog. Nothing changes until the user confirms. */
  function handleMarkDone(itemId: string) {
    const actionDate = todayLocal()
    setToday(actionDate)
    // A Completed today button (aria-disabled) and a same-day repeat both stop here. The guard uses
    // the fresh date, so a click after midnight completes the task even if the display date is stale.
    const item = items.find((candidate) => candidate.item_id === itemId)
    if (!storageReady || !item || item.last_completed === actionDate) return
    setPending({ itemId, date: actionDate })
  }

  function handleConfirmDone(note: string, photos: CompletionPhoto[]) {
    if (!pending) return
    const { itemId } = pending
    // Use the date of the confirm click. The dialog can stay open across midnight.
    const actionDate = todayLocal()
    setToday(actionDate)
    setPending(null)
    focusCheckId.current = itemId
    const item = items.find((candidate) => candidate.item_id === itemId)
    if (!storageReady || !item || item.last_completed === actionDate) return
    saveRevision.current += 1
    setStorageStatus('Save workspace…')
    setItems((previous) => completeItem(previous, itemId, actionDate))
    // A new completion replaces the item's earlier note. Release its photos.
    for (const photo of completions[itemId]?.photos ?? []) URL.revokeObjectURL(photo.url)
    setCompletions((previous) => ({ ...previous, [itemId]: { date: actionDate, note, photos } }))
    setLastCompletedId(itemId)
    setConfirmationId(itemId)
  }

  function handleCancelDone() {
    if (!pending) return
    focusCheckId.current = pending.itemId
    setPending(null)
  }

  /** The action button of a visible row. Compare dataset values: a CSV item_id can contain quotes or brackets. */
  function rowButton(itemId: string | null): HTMLElement | null {
    const rows = content.current ? [...content.current.querySelectorAll<HTMLElement>('[data-item-id]')] : []
    return rows.find((row) => row.dataset.itemId === itemId)?.querySelector<HTMLElement>('button.done') ?? null
  }

  function focusViewSelect() {
    viewSelect.current?.focus()
  }

  function handleViewCompletedToday() {
    setView('completed-today')
    setConfirmationId(null)
    focusViewSelect()
  }

  function handleDismiss() {
    const active = document.activeElement
    const itemId = confirmationId
    setConfirmationId(null)
    // The dismiss button leaves the page. Move focus only if it was inside the confirmation.
    if (active && active !== document.body && !statusRegion.current?.contains(active)) return
    // Return to the completed row's button if it is still shown, else the View select. Keep the scroll position.
    const target = rowButton(itemId) ?? viewSelect.current
    target?.focus({ preventScroll: true })
  }

  function handleResetFilters() {
    setPropertyFilter(ALL_PROPERTIES)
    setView('all')
    focusViewSelect()
  }

  const groups = useMemo(() => buildPropertyGroups(properties, items, today), [properties, items, today])
  const overdueTotal = groups.reduce((total, group) => total + group.overdueCount, 0)
  const propertyGroups =
    propertyFilter === ALL_PROPERTIES
      ? groups
      : groups.filter((group) => group.property.property_id === propertyFilter)
  const viewCounts = countViews(propertyGroups.flatMap((group) => group.items))
  const visibleGroups = filterGroupsByView(propertyGroups, view)

  const completed = groups
    .flatMap((group) => group.items.map((row) => ({ row, property: group.property })))
    .find(({ row }) => row.item_id === confirmationId)

  const savedDetails = completed ? completions[completed.row.item_id] : undefined
  const savedWith =
    savedDetails && savedDetails.date === completed?.row.last_completed
      ? [
          savedDetails.note && 'note',
          savedDetails.photos.length > 0 &&
            `${savedDetails.photos.length} ${savedDetails.photos.length === 1 ? 'photo' : 'photos'}`,
        ]
          .filter(Boolean)
          .join(' and ')
      : ''

  const pendingItem = pending ? items.find((item) => item.item_id === pending.itemId) : undefined
  const pendingProperty = pendingItem
    ? properties.find((property) => property.property_id === pendingItem.property_id)
    : undefined

  // When the dialog closes, return focus to the row's button. After a completion the row can
  // leave the current view (Due & overdue). Its button then no longer exists, so use the View select.
  useEffect(() => {
    const itemId = focusCheckId.current
    if (itemId === null) return
    focusCheckId.current = null
    const target = rowButton(itemId) ?? viewSelect.current
    target?.focus({ preventScroll: true })
  })

  return (
    <main className="content" ref={content}>
      <div className="workspace-status"><span>Sample workspace</span><span role="status">{storageStatus}</span><details><summary>Workspace details</summary><p>Fictional property data. Your notes and photos stay on this device. Other visitors have a separate workspace. No shared property system is connected.</p></details></div>
      <header className="intro">
        <div>
          <p className="eyebrow">Property care, on schedule</p>
          <h1>Preventative maintenance</h1>
          <p className="subtitle">See what is due. Keep each property on track.</p>
        </div>
        <p className="today">
          <span>As of today</span>
          <strong>
            <time dateTime={today}>{formatLongDate(today)}</time>
          </strong>
        </p>
      </header>

      <div className="toolbar">
        <section className="totals" aria-label="Portfolio summary">
          <p className="metric">
            <b>{properties.length}</b> properties
          </p>
          <p className="metric">
            <b>{items.length}</b> tasks
          </p>
          <p className="metric" data-testid="overdue-total">
            <b>{overdueTotal}</b> overdue
          </p>
        </section>
        <div className="filters">
          <div className="filter">
            <label htmlFor="property-filter">Property</label>
            <select
              id="property-filter"
              value={propertyFilter}
              onChange={(event) => setPropertyFilter(event.target.value)}
            >
              <option value={ALL_PROPERTIES}>All properties</option>
              {properties.map((property) => (
                <option key={property.property_id} value={property.property_id}>
                  {property.property_name}
                </option>
              ))}
            </select>
          </div>
          <div className="filter">
            <label htmlFor="view-filter">View</label>
            <select
              id="view-filter"
              ref={viewSelect}
              value={view}
              onChange={(event) => setView(event.target.value as TaskView)}
            >
              {VIEW_OPTIONS.map(([value, label]) => (
                <option key={value} value={value}>
                  {label} ({viewCounts[value]})
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Fixed to the viewport, so a message never moves the task list. */}
      <div role="status" className="status-region" ref={statusRegion}>
        {completed && (
          <div className="toast">
            <svg className="toast-icon" viewBox="0 0 20 20" fill="none" aria-hidden="true">
              <path d="m4 10 4 4 8-8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <div className="toast-copy">
              <p>
                <b>
                  {completed.row.task} at {completed.property.property_name} marked done on{' '}
                  {formatCalendarDate(completed.row.last_completed)}.
                </b>
                <small>
                  Next due {formatCalendarDate(completed.row.next_due)}.
                  {savedWith && ` Saved with ${savedWith}.`}
                </small>
              </p>
              {completed.row.completed_today && (
                <button type="button" className="view-done" onClick={handleViewCompletedToday}>
                  View completed today
                </button>
              )}
            </div>
            <button type="button" className="dismiss" aria-label="Dismiss confirmation" onClick={handleDismiss}>
              <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
                <path d="m5 5 10 10M15 5 5 15" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
              </svg>
            </button>
          </div>
        )}
      </div>

      {visibleGroups.length === 0 ? (
        <section className="no-results" aria-labelledby="no-results-title">
          <h2 id="no-results-title">No tasks to show</h2>
          <p>{EMPTY_MESSAGE[view]}</p>
          <button type="button" className="reset" onClick={handleResetFilters}>
            Show all tasks
          </button>
        </section>
      ) : (
        visibleGroups.map((group) => (
          <PropertySection
            key={group.property.property_id}
            group={group}
            position={properties.indexOf(group.property) + 1}
            highlightedId={lastCompletedId}
            completions={completions}
            onMarkDone={handleMarkDone}
            onViewPhoto={setViewedPhoto}
          />
        ))
      )}

      {pending && pendingItem && pendingProperty && (
        <CompleteDialog
          key={pending.itemId}
          item={pendingItem}
          property={pendingProperty}
          date={pending.date}
          onConfirm={handleConfirmDone}
          onCancel={handleCancelDone}
        />
      )}
      <PhotoViewer photo={viewedPhoto} onClose={() => setViewedPhoto(null)} />
    </main>
  )
}
