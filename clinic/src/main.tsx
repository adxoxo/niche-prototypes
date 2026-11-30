import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import Papa from 'papaparse';
import OwnerNote from './components/OwnerNote';
import Scorecard from './components/Scorecard';
import { BENCHMARK_NOTE, KPIS } from './benchmarks';
import { fields, sample, validateRows, type Row } from './data';
import { buildScorecard, formatUsd, isSampleData, monthLabel, type DataSource } from './scorecard';
import './styles.css';

const STORAGE = 'scorecard-workspace-v2';
const views = [['/', 'Scorecard'], ['/goal', 'Goal vs. actual'], ['/upload', 'Import']] as const;
const paths = ['/', '/goal', '/upload', '/workspace'];
const currentPath = () => (paths.includes(window.location.pathname) ? window.location.pathname : '/');

/** Where each column comes from. Report names differ between practice software products. */
const columnGuide: [string, string, string][] = [
  ['month', 'The month of the totals, as YYYY-MM', 'You enter it'],
  ['location', 'Office name', 'You enter it'],
  ['production', 'Production for the month, in dollars', 'Month-end production report'],
  ['collections', 'Payments collected in the month, in dollars', 'Month-end collection report'],
  ['treatmentPresented', 'Treatment presented in the month, in dollars', 'Treatment plan report'],
  ['treatmentAccepted', 'Treatment accepted in the month, in dollars', 'Treatment plan report'],
  ['newPatients', 'New patients in the month', 'New patient report'],
  ['visits', 'Completed visits', 'Appointment report'],
  ['noShows', 'Visits the patient did not attend', 'Appointment report'],
  ['hygieneVisits', 'Completed hygiene visits', 'Hygiene or recall report'],
  ['hygieneRebooked', 'Hygiene visits where the patient left with a next visit booked', 'Hygiene or recall report'],
  ['productionGoal', 'Your own production goal for the month, in dollars', 'You enter it'],
];

type Workspace = { source: DataSource; rows: Row[] };

/** The stored workspace keeps where the rows came from. Rows count as the sample only when they were restored, not imported. */
function initial(): Workspace {
  try {
    const value = localStorage.getItem(STORAGE);
    if (!value) return { source: 'sample', rows: sample };
    const stored = JSON.parse(value) as { source?: unknown; rows?: unknown };
    const rows = validateRows(stored.rows as Record<string, unknown>[]);
    return { source: stored.source === 'sample' && isSampleData(rows) ? 'sample' : 'imported', rows };
  } catch {
    return { source: 'sample', rows: sample };
  }
}

function download(text: string, name: string, type = 'text/plain') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function App() {
  const importSequence = useRef(0);
  const [workspace, setWorkspace] = useState<Workspace>(initial);
  const { rows, source } = workspace;
  const [dataVersion, setDataVersion] = useState(0);
  const [path, setPath] = useState(currentPath);
  const [month, setMonth] = useState('2026-10');
  const [location, setLocation] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [storageError, setStorageError] = useState('');

  useEffect(() => {
    const onPop = () => setPath(currentPath());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE, JSON.stringify(workspace));
      setStorageError('');
    } catch {
      setStorageError('Browser storage is unavailable. This session still works, but changes may not survive a reload.');
    }
  }, [workspace]);

  const months = [...new Set(rows.map((row) => row.month))].sort().reverse();
  const selectedMonth = months.includes(month) ? month : months[0];
  const monthRows = rows.filter((row) => row.month === selectedMonth);
  const locationNames = monthRows.map((row) => row.location);
  const selectedLocation = location && locationNames.includes(location) ? location : null;
  const scorecard = buildScorecard(rows, selectedMonth, selectedLocation);
  const noteKey = `${dataVersion}|${selectedMonth}|${selectedLocation ?? 'all'}`;

  const sum = (key: 'production' | 'productionGoal' | 'collections') => monthRows.reduce((total, row) => total + row[key], 0);
  const production = sum('production');
  const goal = sum('productionGoal');

  const nav = (href: string) => {
    history.pushState(null, '', href);
    setPath(href);
    setNotice('');
    window.scrollTo(0, 0);
  };
  const replaceRows = (next: Row[], nextSource: DataSource, message: string) => {
    setWorkspace({ source: nextSource, rows: next });
    setDataVersion((version) => version + 1);
    setMonth(next.map((row) => row.month).sort().at(-1)!);
    setLocation(null);
    setNotice(message);
  };

  async function importFile(file: File) {
    const revision = ++importSequence.current;
    setNotice('Read monthly totals…');
    try {
      if (file.size > 1024 * 1024) throw new Error('Use a totals file under 1 MB.');
      const text = await file.text();
      if (revision !== importSequence.current) return;
      const parsed = Papa.parse<Record<string, string>>(text, { header: true, skipEmptyLines: 'greedy', transformHeader: (header) => header.trim(), transform: (value) => value.trim() });
      if (parsed.errors.length || parsed.meta.fields?.length !== fields.length || fields.some((field) => !parsed.meta.fields?.includes(field))) {
        throw new Error('Check the CSV columns. Use the 12 columns of the sample file and no others. Use location totals only.');
      }
      const next = validateRows(parsed.data);
      replaceRows(next, 'imported', `Imported ${next.length} rows. Your totals stay in this browser.`);
    } catch (error) {
      if (revision !== importSequence.current) return;
      setNotice(`Import rejected. Previous data preserved. ${error instanceof Error ? error.message : 'Check the file.'}`);
    }
  }

  const title = views.find((view) => view[0] === path)?.[1] ?? 'Scorecard';
  const subtitle = path === '/' ? 'Your practice against the average practice and the top 10%.' : path === '/goal' ? 'Production for the month against your own goal.' : 'Month-end totals for each location.';

  return (
    <>
      <header className="border-b border-brand-border bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-8 gap-y-3 px-4 py-4 sm:px-8">
          <a href="/" onClick={(event) => { event.preventDefault(); nav('/'); }} aria-label="Practice Operations home" className="brand-slot">
            <span className="brand-name">Sample Dental Group</span>
            <span className="text-xs tracking-widest text-brand-muted">PRACTICE OPERATIONS</span>
          </a>
          <nav aria-label="Main navigation" className="flex flex-wrap gap-4 text-sm font-bold text-brand-muted">
            {views.map(([href, label]) => (
              <a key={href} href={href} onClick={(event) => { event.preventDefault(); nav(href); }} aria-current={path === href ? 'page' : undefined} className={`min-h-11 inline-flex items-center border-b-2 ${path === href ? 'border-brand-mint-accent text-brand-ink' : 'border-transparent'}`}>
                {label}
              </a>
            ))}
          </nav>
          <button className="ml-auto workspace-link" onClick={() => nav('/workspace')}>{source === 'sample' ? 'Sample workspace' : 'Imported workspace'}</button>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl p-4 sm:p-8">
        {storageError && <p role="alert" className="mb-4 rounded border border-brand-red p-3 text-brand-red-text">{storageError}</p>}

        {path !== '/workspace' && (
          <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
            <div>
              <h1 className="text-2xl font-bold text-brand-ink">{title}</h1>
              <p className="mt-1 text-sm text-brand-muted">{subtitle}</p>
            </div>
            {path !== '/upload' && (
              <div className="sc-filters flex gap-4">
                <label className="text-sm font-bold">
                  Month
                  <select className="field-select" value={selectedMonth} onChange={(event) => setMonth(event.target.value)}>
                    {months.map((value) => <option key={value} value={value}>{monthLabel(value)}</option>)}
                  </select>
                </label>
                {path === '/' && (
                  <label className="text-sm font-bold">
                    Location
                    <select className="field-select" value={selectedLocation ?? ''} onChange={(event) => setLocation(event.target.value || null)}>
                      <option value="">All locations ({locationNames.length})</option>
                      {locationNames.map((name) => <option key={name} value={name}>{name}</option>)}
                    </select>
                  </label>
                )}
              </div>
            )}
          </div>
        )}

        {path === '/' && (scorecard.hasData ? (
          <Scorecard scorecard={scorecard} note={<OwnerNote scorecard={scorecard} rows={rows} source={source} noteKey={noteKey} download={download} />} />
        ) : (
          <section className="sc-card sc-empty">
            <h2 className="text-lg font-bold">No results for this month yet</h2>
            <p>Import the month-end totals from your practice software. The scorecard needs one row per location.</p>
            <button className="action-button" onClick={() => nav('/upload')}>Import monthly results</button>
          </section>
        ))}

        {path === '/goal' && (
          <>
            <div className="grid gap-4 sm:grid-cols-3">
              {[['Production', formatUsd(production)], ['Production goal', formatUsd(goal)], ['Variance', formatUsd(production - goal)]].map(([label, value]) => (
                <div className="sc-card p-4" key={label}>
                  <p className="sc-eyebrow">{label}</p>
                  <p className="mt-1 text-2xl font-bold">{value}</p>
                </div>
              ))}
            </div>
            <div className="sc-card sc-table-wrap mt-6">
              <table className="sc-table">
                <thead>
                  <tr>{['Location', 'Production', 'Goal', 'Variance', 'Collections'].map((label) => <th scope="col" key={label}>{label}</th>)}</tr>
                </thead>
                <tbody>
                  {monthRows.map((row) => (
                    <tr key={row.location}>
                      <td><b>{row.location}</b></td>
                      <td>{formatUsd(row.production)}</td>
                      <td>{formatUsd(row.productionGoal)}</td>
                      <td className={row.production < row.productionGoal ? 'low' : undefined}>{formatUsd(row.production - row.productionGoal)}</td>
                      <td>{formatUsd(row.collections)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        {path === '/upload' && (
          <section className="sc-card p-6">
            <h2 className="text-lg font-bold">Import monthly results</h2>
            <p className="mt-2 text-sm text-brand-muted">Use one row per location and month. Use totals only: the file has no patient names or records. Your totals stay in this browser. The AI note works on the built-in sample only. An imported file is never sent to an AI provider, also when it is a copy of the sample file.</p>
            <button className="action-button mt-5" onClick={() => download(Papa.unparse(sample, { columns: [...fields] }), 'sample-month-end-totals.csv', 'text/csv')}>Download sample CSV</button>
            <label className="mt-6 block text-sm font-bold">
              Monthly totals file (CSV)
              <input className="mt-2 block w-full rounded border border-brand-border bg-white p-3 font-normal" type="file" accept=".csv,text/csv" onChange={(event) => { const file = event.target.files?.[0]; if (file) void importFile(file); event.target.value = ''; }} />
            </label>
            <p role="status" className="mt-4 text-sm">{notice}</p>
            <h3 className="mt-6 font-bold">The 12 columns, and where each one comes from</h3>
            <p className="mt-1 text-sm text-brand-muted">Report names differ between practice software products. The sample file has every column filled in.</p>
            <div className="sc-table-wrap mt-3">
              <table className="sc-map">
                <thead>
                  <tr><th scope="col">Column</th><th scope="col">Meaning</th><th scope="col">Source</th></tr>
                </thead>
                <tbody>
                  {columnGuide.map(([column, meaning, source]) => (
                    <tr key={column}><td><code>{column}</code></td><td>{meaning}</td><td>{source}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {path === '/workspace' && (
          <section className="sc-card max-w-3xl p-6">
            <h1 className="text-2xl font-bold">Workspace</h1>
            <p className="mt-4">This public working prototype uses a fictional dental group. It shows how a monthly scorecard can work on top of the practice software a clinic already has.</p>
            <p className="mt-4">Your changes stay in this browser on this device. They are separate from other visitors. No clinic database or patient records are connected. Amounts are in USD.</p>
            <h2 className="mt-6 text-lg font-bold">How each measure is calculated</h2>
            <ul className="mt-2 list-disc pl-5 text-sm">
              {KPIS.map((def) => <li key={def.key} className="mt-1"><b>{def.label}.</b> {def.definition}</li>)}
              <li className="mt-1"><b>Not applicable.</b> A measure shows N/A when its base is zero, for example a month with no treatment presented.</li>
            </ul>
            <h2 className="mt-6 text-lg font-bold">How each gap is calculated</h2>
            <p className="mt-2 text-sm">A gap is the distance to the top 10% benchmark. It is not money the practice lost. Gaps are never added into one total. A location's own gap is a local gap: local gaps need not add up to the group gap.</p>
            <ul className="mt-2 list-disc pl-5 text-sm">
              <li className="mt-1"><b>Collection rate.</b> Production × 97%, minus collections.</li>
              <li className="mt-1"><b>Case acceptance.</b> Treatment presented × 75%, minus treatment accepted. This is treatment value, not cash.</li>
              <li className="mt-1"><b>Hygiene reappointment.</b> The fewest more rebooked visits that reach 92%. Each visit counts at the average production per visit.</li>
              <li className="mt-1"><b>No-show rate.</b> The fewest no-shows to remove to get under 1% of scheduled visits. Each visit counts at the average production per visit.</li>
              <li className="mt-1"><b>New patients.</b> A count only. No dollar value is assumed.</li>
              <li className="mt-1"><b>Average production per visit.</b> Production divided by completed visits, in whole dollars. Dollar gaps are rounded to the nearest $100.</li>
            </ul>
            <h2 className="mt-6 text-lg font-bold">Benchmarks</h2>
            <p className="mt-2 text-sm">{BENCHMARK_NOTE}</p>
            <h2 className="mt-6 text-lg font-bold">The owner note</h2>
            <p className="mt-2 text-sm">For the built-in sample, an AI model selects which points to show and one action from a fixed list. Code writes every sentence and figure. For imported totals, the note uses fixed rules and nothing leaves this device.</p>
            <button className="action-button mt-6" onClick={() => { if (confirm('Restore the fictional sample? Your imported workspace data will be replaced.')) { ++importSequence.current; replaceRows(sample, 'sample', 'Sample workspace restored.'); setMonth('2026-10'); } }}>Restore sample data</button>
            <p role="status" className="mt-3 text-sm">{notice}</p>
          </section>
        )}
      </main>

      <footer className="mx-auto mt-auto w-full max-w-6xl px-4 py-6 text-xs text-brand-muted sm:px-8">Practice Operations · Browser workspace · Fictional data. Totals only, no patient records.</footer>
    </>
  );
}

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
