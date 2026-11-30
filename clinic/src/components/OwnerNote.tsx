import { useEffect, useRef, useState } from 'react';
import { BENCHMARK_NOTE } from '../benchmarks';
import type { Row } from '../data';
import { aiNoteRequest, createRequestGate, reportText, standardNote, type DataSource, type OwnerNoteText, type Scorecard } from '../scorecard';

type NoteState =
  | { phase: 'before' }
  | { phase: 'writing' }
  | { phase: 'ai'; note: OwnerNoteText }
  | { phase: 'standard'; note: OwnerNoteText; why: 'imported' | 'unavailable' };

/**
 * The owner note panel.
 * - The AI note runs for the built-in sample only. For imported data no request leaves the browser.
 * - `noteKey` changes with the data, the month and the location. Every change resets the note and
 *   invalidates the request in flight. Only the newest request may update the note, so an old reply
 *   cannot come back when the user returns to the same view.
 */
export default function OwnerNote({ scorecard, rows, source, noteKey, download }: { scorecard: Scorecard; rows: Row[]; source: DataSource; noteKey: string; download: (text: string, name: string) => void }) {
  const [state, setState] = useState<{ key: string; value: NoteState }>({ key: noteKey, value: { phase: 'before' } });
  const [copied, setCopied] = useState('');
  const gate = useRef(createRequestGate()).current;
  useEffect(() => {
    gate.invalidate();
    setState({ key: noteKey, value: { phase: 'before' } });
    setCopied('');
  }, [noteKey, gate]);

  const value: NoteState = state.key === noteKey ? state.value : { phase: 'before' };
  const request = aiNoteRequest(rows, scorecard.month, scorecard.location, source);

  async function write(fresh: boolean) {
    const key = noteKey;
    const ticket = gate.begin();
    const put = (next: NoteState) => {
      if (gate.isCurrent(ticket)) setState({ key, value: next });
    };
    const fallback = (why: 'imported' | 'unavailable') => put({ phase: 'standard', note: standardNote(scorecard), why });
    if (!request) return fallback('imported');
    put({ phase: 'writing' });
    try {
      const response = await fetch('/api/owner-note', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...request, fresh }), signal: AbortSignal.timeout(25000) });
      const data: unknown = await response.json();
      const note = response.ok ? readAiNote(data) : null;
      if (note) put({ phase: 'ai', note });
      else fallback('unavailable');
    } catch {
      fallback('unavailable');
    }
  }

  const note = value.phase === 'ai' || value.phase === 'standard' ? value.note : null;
  const kind = value.phase === 'ai' ? 'ai' : value.phase === 'standard' ? 'standard' : null;
  const noteText = note ? [...note.gaps.map((gap, index) => `${index + 1}. ${gap.text}`), ...(note.action ? [`Action for this week: ${note.action}`] : [])].join('\n') : '';
  const fileName = `scorecard-${scorecard.month}${scorecard.location ? `-${scorecard.location.toLowerCase().replace(/[^a-z0-9]+/g, '-')}` : ''}.txt`;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(noteText);
      setCopied('Note copied.');
    } catch {
      setCopied('Copy did not work. Select the text and copy it.');
    }
  };

  return (
    <div className="sc-card sc-note" aria-busy={value.phase === 'writing'}>
      <div className="sc-note-head">
        <h3>{scorecard.monthLabel}{scorecard.location ? ` · ${scorecard.location}` : ''}</h3>
        {value.phase === 'writing' && <span className="sc-badge">AI selects the points</span>}
        {value.phase === 'ai' && <span className="sc-badge">Points selected by AI</span>}
        {value.phase === 'standard' && <span className="sc-badge plain">Standard note</span>}
      </div>

      {value.phase === 'before' && (
        <>
          <p className="sc-note-intro">
            {request
              ? 'Get a short note with the largest gaps and one action for this week. The AI selects the points. Code writes every figure.'
              : 'Get a short note with the largest gaps. Your imported totals stay on this device, so this note uses fixed rules, not AI.'}
          </p>
          <div className="sc-note-buttons">
            <button className="action-button" onClick={() => void write(false)}>{request ? 'Write owner note' : 'Show owner note'}</button>
          </div>
        </>
      )}

      {value.phase === 'writing' && (
        <>
          <div className="sc-skeleton" aria-hidden="true">
            {Array.from({ length: 9 }, (_, index) => <div key={index} />)}
          </div>
          <p className="sc-note-checks" role="status">The AI reads the gaps of the fictional sample. No patient data exists in this workspace.</p>
        </>
      )}

      {note && (
        <>
          {note.gaps.length ? (
            <ol>
              {note.gaps.map((gap) => <li key={gap.kpi}>{gap.text}</li>)}
            </ol>
          ) : (
            <p className="sc-note-intro">No dollar gap to the top 10% this month.</p>
          )}
          {note.action && (
            <div className="sc-note-action">
              <p className="sc-eyebrow">One action for this week</p>
              <p>{note.action}</p>
            </div>
          )}
          <p className="sc-note-checks">
            {value.phase === 'ai' && 'The AI selected the points and the action. Code wrote every figure from the scorecard.'}
            {value.phase === 'standard' && value.why === 'imported' && 'Your imported totals stay on this device. This standard note uses fixed rules, not AI.'}
            {value.phase === 'standard' && value.why === 'unavailable' && 'The AI note is not available now. This standard note uses the same figures.'}
          </p>
          <div className="sc-note-buttons">
            <button className="action-button" onClick={() => download(reportText(scorecard, note, kind, BENCHMARK_NOTE, source), fileName)}>Download report</button>
            <button className="secondary-button" onClick={() => void copy()}>Copy note</button>
            {request && <button className="secondary-button" onClick={() => void write(true)}>{value.phase === 'ai' ? 'Write again' : 'Try the AI note again'}</button>}
          </div>
          <p className="sc-note-checks" role="status">{copied}</p>
        </>
      )}
    </div>
  );
}

/** Accepts the note function's reply only in its exact shape. */
function readAiNote(data: unknown): OwnerNoteText | null {
  if (typeof data !== 'object' || data === null) return null;
  const { source, note } = data as { source?: unknown; note?: { gaps?: unknown; action?: unknown } };
  if (source !== 'ai' || !note || !Array.isArray(note.gaps) || typeof note.action !== 'string') return null;
  if (!note.gaps.every((gap) => gap && typeof gap.kpi === 'string' && typeof gap.text === 'string')) return null;
  return note as OwnerNoteText;
}
