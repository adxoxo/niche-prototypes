import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { WorkspaceBrand } from '../components/WorkspaceBrand'
import { requestDraft, type TriageDraft } from './ai'
import { answers as sampleAnswers, history, packTitle, property, report, reservation, roster, units } from './fixtures'
import { readOrder, resetOrder, saveOrder, watchOrder } from './store'
import { assignOrder, buildIcs, closeOrder, localDay, localTime, ownerPack, previews, slotTime, triage } from './workflow'
import type { Answers, Answer, Decision, Order } from './workflow'
import sinkPhoto from './fixtures/sink-leak-example.webp'
import './desk.css'

const register = { units, roster, reservation }
const sampleUnit = units[0]
const savedDecision = triage(report, sampleAnswers, register)
const views = { intake: 'Intake', order: 'Work order', pack: 'Owner pack' }
type View = keyof typeof views
const priority = { urgent: 'Urgent', 'on-call': 'On-call review', routine: 'Routine review', hold: 'Assignment on hold' }
const saveError = 'Could not save this order. Check browser storage and try again.'

export default function Desk() {
  const [view, setView] = useState<View>('intake')
  const [order, setOrder] = useState<Order | null>(null)
  const [answers, setAnswers] = useState(sampleAnswers)
  const [result, setResult] = useState<Decision | null>(null)
  const [draft, setDraft] = useState<TriageDraft | null>(null)
  const [pending, setPending] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const nav = useRef<HTMLElement>(null)

  const workspaceRevision = useRef(0)

  const adoptSavedOrder = useCallback((current: Order | null, message: string) => {
    workspaceRevision.current++
    setOrder(current)
    setAnswers(sampleAnswers)
    setResult(current ? savedDecision : null)
    setDraft(null)
    setNotice(message)
    setError('')
  }, [])

  useEffect(() => {
    function refresh(fromAnotherTab = false) {
      try {
        const current = readOrder()
        adoptSavedOrder(current, fromAnotherTab ? otherTabNotice(current) : '')
      } catch {
        setError('Could not open the local workspace. Check browser storage and try again.')
      }
    }
    refresh()
    return watchOrder(() => refresh(true))
  }, [adoptSavedOrder])

  function open(next: View, focus = false) {
    setView(next)
    if (focus) nav.current?.querySelector<HTMLButtonElement>('[data-view="' + next + '"]')?.focus()
  }

  function changeAnswer(field: keyof Answers, value: Answer) {
    setAnswers((current) => ({ ...current, [field]: value }))
    setResult(null)
    setDraft(null)
    setNotice('')
    setError('')
  }

  async function runTriage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending || order) return
    const revision = workspaceRevision.current
    setPending(true)
    setNotice('')
    setError('')
    const decision = triage(report, answers, register)
    setResult(decision)
    try {
      if (decision.kind === 'urgent') {
        let assignedHere = false
        const saved = await saveOrder((current) => {
          assignedHere = current === null
          return assignOrder(current, report, decision)
        })
        if (revision !== workspaceRevision.current) return
        if (!assignedHere) {
          adoptSavedOrder(saved, otherTabNotice(saved))
          return
        }
        setOrder(saved)
        setNotice('MD-104 is in the local calendar.')
      } else {
        setNotice('Triage complete. Assignment paused.')
      }
      const summary = await requestDraft(answers)
      if (revision === workspaceRevision.current) setDraft(summary)
    } catch {
      if (revision === workspaceRevision.current) setError(saveError)
    } finally {
      setPending(false)
    }
  }

  async function resetSample() {
    if (pending) return
    setPending(true)
    try {
      await resetOrder()
      adoptSavedOrder(null, 'Sample reset. The report is ready for triage.')
      open('intake', true)
    } catch {
      setError('Could not reset the sample. Check browser storage and try again.')
    } finally {
      setPending(false)
    }
  }

  async function recordCompletion(current: Order) {
    if (pending || current.status === 'closed') return
    setPending(true)
    setError('')
    setNotice('')
    try {
      const saved = await saveOrder((latest) => {
        if (!latest) throw new Error('Sample order missing')
        return closeOrder(latest, current.id)
      })
      setOrder(saved)
      setNotice('MD-104 is closed and included in the owner pack.')
      nav.current?.querySelector<HTMLButtonElement>('[data-view="pack"]')?.focus()
    } catch {
      setError(saveError)
    } finally {
      setPending(false)
    }
  }

  return (
    <div className="shell desk-shell">
      <header className="topbar">
        <WorkspaceBrand />
        <p className="wordmark">Maintenance desk</p>
        <span className="desk-badge desk-example">Fictional example</span>
      </header>
      <main className="desk">
        <header className="intro desk-intro">
          <div>
            <p className="eyebrow">Service requests</p>
            <h1>Maintenance desk</h1>
            <p className="subtitle">Triage reports, assign repairs, and keep owners informed.</p>
          </div>
          <p className="desk-property">{property} · {sampleUnit.label}</p>
        </header>
        <div className="desk-toolbar">
          <nav aria-label="Maintenance desk views" className="desk-nav" ref={nav}>
            {(Object.keys(views) as View[]).map((item) => (
              <button key={item} type="button" data-view={item} aria-current={view === item ? 'page' : undefined} onClick={() => open(item)}>{views[item]}</button>
            ))}
          </nav>
          <button className="desk-action desk-reset" type="button" onClick={() => void resetSample()} disabled={pending}>Reset sample</button>
        </div>
        <div className="desk-feedback" role="status">{notice}</div>
        {error && <p className="desk-error" role="alert">{error}</p>}
        {view === 'intake' && (
          <section aria-label="Intake" className="desk-grid">
            <article className="desk-panel">
              <header className="desk-panel-head">
                <div><p className="desk-label">Tenant text · {report.id}</p><h2>{report.title}</h2></div>
                <span className="desk-badge">{localDay(report.receivedAt)} · {localTime(report.receivedAt)}</span>
              </header>
              <div className="desk-panel-body">
                <div className="desk-inset">
                  <p className="desk-label">{property} · {sampleUnit.label}</p>
                  <p>{report.text}</p>
                  <EvidencePhoto />
                </div>
                <form className="desk-questions" onSubmit={runTriage}>
                  <AnswerSelect label="Is water still flowing?" value={answers.water} onChange={(value) => changeAnswer('water', value)} disabled={pending || Boolean(order)} />
                  <AnswerSelect label="Is it near electrics or causing flooding?" value={answers.hazard} onChange={(value) => changeAnswer('hazard', value)} disabled={pending || Boolean(order)} />
                  <button className="desk-action desk-primary" disabled={pending || Boolean(order)}>{pending ? 'Triage in progress…' : order ? 'Report processed' : 'Run triage'}</button>
                </form>
              </div>
            </article>
            <article className="desk-panel" aria-busy={pending}>
              <header className="desk-panel-head">
                <div><p className="desk-label">Suggested work order</p><h2>Triage result</h2></div>
                {(result || order) && <span className="desk-badge desk-priority">{result ? priority[result.kind] : 'Urgent'}</span>}
              </header>
              <div className="desk-panel-body desk-details">
                {result && !('reviewer' in result) && <div className="desk-inset"><p className="desk-label">Fixed rules</p><p>{result.reason}</p></div>}
                {!result && !order && <p>Run triage to check the tenant answers, approved vendor, and reserved slot.</p>}
                {order && <>
                  <dl className="desk-facts">
                    <dt>Vendor</dt><dd>{order.vendor} · approved roster</dd>
                    <dt>Calendar</dt><dd>{localDay(order.slot.start)} · {slotTime(order.slot)} Central</dd>
                    <dt>Owner photo</dt><dd>{order.photoAllowed ? 'Approved for this example' : 'Held for review'}</dd>
                  </dl>
                  <button className="desk-action desk-primary" type="button" onClick={() => open('order', true)}>View work order {order.id}</button>
                </>}
                {result && 'reviewer' in result && (
                  <div className="desk-inset">
                    <p className="desk-label">Manual handoff preview · {report.id}</p>
                    <p><strong>{result.reviewer}</strong> reviews the report before assignment.</p>
                    <p>{result.reason}</p>
                    <p className="desk-label">Simulation · No message sent</p>
                  </div>
                )}
                {result && result.kind !== 'urgent' && <p>No calendar slot or owner photo preview.</p>}
                {pending && result && <p>Prepare the triage draft…</p>}
                {draft && (
                  <div className="desk-draft">
                    <p className="desk-label">{draft.source === 'haiku' ? 'Claude Haiku draft' : 'Rule-based fallback'} · {draft.category}</p>
                    <p>{draft.summary}</p>
                  </div>
                )}
              </div>
            </article>
          </section>
        )}
        {view === 'order' && (order ? (
          <WorkOrder order={order} pending={pending} close={() => void recordCompletion(order)} openPack={() => open('pack', true)} />
        ) : (
          <section className="desk-panel desk-empty">
            <h2>No work order yet</h2>
            <p>Run triage on the example report to check whether it can be assigned.</p>
            <button className="desk-action" type="button" onClick={() => open('intake', true)}>Open intake</button>
          </section>
        ))}
        {view === 'pack' && <OwnerPack order={order} />}
      </main>
      <footer className="footer desk-footer">Fictional records. Work orders stay in this browser. Messages are previews.</footer>
    </div>
  )
}

function otherTabNotice(order: Order | null): string {
  if (!order) return 'Sample reset in another tab.'
  return order.id + (order.status === 'closed' ? ' was closed in another tab.' : ' was assigned in another tab.')
}

function AnswerSelect({ label, value, onChange, disabled }: { label: string; value: Answer; onChange: (value: Answer) => void; disabled: boolean }) {
  return (
    <label className="desk-question"><span>{label}</span>
      <select value={value} onChange={(event) => onChange(event.target.value as Answer)} disabled={disabled}>
        <option value="yes">Yes</option><option value="no">No</option><option value="unknown">Unknown</option>
      </select>
    </label>
  )
}

function EvidencePhoto() {
  return (
    <figure className="desk-photo">
      <img src={sinkPhoto} width="640" height="480" alt="Fictional evidence of a water leak at a sink trap" />
      <figcaption>Sink leak · sample photo</figcaption>
    </figure>
  )
}

function downloadCalendar(order: Order) {
  const url = URL.createObjectURL(new Blob([buildIcs(order)], { type: 'text/calendar;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = order.id + '.ics'
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function WorkOrder({ order, pending, close, openPack }: { order: Order; pending: boolean; close: () => void; openPack: () => void }) {
  const [vendor, owner] = previews(order)
  return (
    <section aria-label="Work order" className="desk-grid">
      <article className="desk-panel">
        <header className="desk-panel-head">
          <div><p className="desk-label">Local calendar entry · {order.id}</p><h2>{order.title}</h2></div>
          <span className="desk-badge desk-priority">{order.status === 'closed' ? 'Closed' : 'Assigned'}</span>
        </header>
        <div className="desk-panel-body desk-details">
          <p>{order.property} · {order.unit}</p>
          <dl className="desk-facts">
            <dt>Vendor</dt><dd>{order.vendor}</dd>
            <dt>Slot</dt><dd>{localDay(order.slot.start)} · {slotTime(order.slot)} Central</dd>
            <dt>Source</dt><dd>Tenant report {order.reportId}</dd>
          </dl>
          <div className="desk-inset">
            <p className="desk-label">{vendor.channel} · {vendor.orderId}</p>
            <p>{vendor.text}</p>
          </div>
          {order.completion && <p>{order.completion.note}</p>}
          <div className="desk-actions">
            <button className="desk-action" type="button" onClick={() => downloadCalendar(order)}>Download calendar ICS</button>
            <button className="desk-action desk-primary" type="button" onClick={close} disabled={pending || order.status === 'closed'}>
              {order.status === 'closed' ? 'Completion recorded' : 'Record example completion'}
            </button>
          </div>
        </div>
      </article>
      <article className="desk-panel">
        <header className="desk-panel-head">
          <div><p className="desk-label">{owner.channel} · {owner.orderId}</p><h2>Owner update</h2></div>
          <span className="desk-badge">Preview only</span>
        </header>
        <div className="desk-panel-body desk-details">
          <p>{owner.text}</p>
          {owner.photo && <EvidencePhoto />}
          <button className="desk-action" type="button" onClick={openPack}>View owner pack</button>
        </div>
      </article>
    </section>
  )
}

function OwnerPack({ order }: { order: Order | null }) {
  const pack = ownerPack(order ? [...history, order] : history, sampleUnit.ownerId)
  const sample = pack.orders.find((row) => row.id === order?.id)
  const completed = sample?.completion
  return (
    <section aria-label="Owner pack" className="desk-pack">
      <div className="desk-pack-toolbar">
        <button className="desk-action" type="button" onClick={() => window.print()}>Print owner pack</button>
      </div>
      <div className="desk-grid">
        <article className="desk-panel">
          <header className="desk-panel-head">
            <div><p className="desk-label">Month-end snapshot · 30 Nov 2026</p><h2>{packTitle}</h2></div>
            <span className="desk-badge">{property}</span>
          </header>
          <div className="desk-panel-body">
            <p className="desk-totals"><span><strong>{pack.closed}</strong> closed</span><span><strong>{pack.open}</strong> open</span></p>
            <ul className="desk-pack-list">
              {pack.orders.map((row) => (
                <li key={row.id}>
                  <div><strong>{row.title}</strong><p>{row.id} · {row.unit} · {localDay(row.openedAt)}</p></div>
                  <span>{row.status === 'closed' ? 'Closed' : 'Open'}</span>
                </li>
              ))}
            </ul>
          </div>
        </article>
        <article className="desk-panel">
          <header className="desk-panel-head"><div><p className="desk-label">Job evidence</p><h2>What changed this month</h2></div></header>
          <div className="desk-panel-body desk-details">
            <p>{completed ? completed.note : sample ? 'MD-104 was open at the end of November.' : 'The pack will include this month’s sample leak once assigned.'}</p>
            {completed && <p className="desk-inset">{sample.id} · Vendor completion note · {localDay(completed.at)}, {localTime(completed.at)} Central</p>}
            {sample?.photoAllowed && <EvidencePhoto />}
          </div>
        </article>
      </div>
    </section>
  )
}
