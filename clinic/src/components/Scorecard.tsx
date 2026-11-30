import type { ReactNode } from 'react';
import { BENCHMARK_NOTE, KPIS } from '../benchmarks';
import { formatUsd, statusLabel, type KpiResult, type Scorecard as ScorecardData } from '../scorecard';

/** The scorecard page body: gap tiles, benchmark rows beside the owner note, and the locations. */
export default function Scorecard({ scorecard, note }: { scorecard: ScorecardData; note: ReactNode }) {
  return (
    <>
      <h2 className="sc-title first">Largest gaps to the top 10% this month</h2>
      <p className="sc-sub">A gap is the distance to the benchmark. It is not money you lost.</p>
      {scorecard.topGaps.length ? (
        <div className="sc-gaps">
          {scorecard.topGaps.map((kpi) => (
            <GapTile key={kpi.key} kpi={kpi} />
          ))}
        </div>
      ) : (
        <div className="sc-card sc-gap">
          <p className="why">No dollar gap to the top 10% this month.</p>
        </div>
      )}

      <div className="sc-two">
        <section>
          <h2 className="sc-title first">You, the average, and the top 10%</h2>
          <div className="sc-legend" aria-hidden="true">
            <span><i className="l-you" />You</span>
            <span><i className="l-avg" />Average practice</span>
            <span><i className="l-top" />Top 10%</span>
          </div>
          <div className="sc-card sc-kpis">
            {scorecard.kpis.map((kpi) => (
              <KpiRow key={kpi.key} kpi={kpi} />
            ))}
          </div>
          <p className="sc-source">{BENCHMARK_NOTE}</p>
        </section>
        <aside className="sc-note-col" aria-label="Owner note">
          <h2 className="sc-title first">Owner note</h2>
          {note}
        </aside>
      </div>

      <h2 className="sc-title">Locations</h2>
      <LocationsTable scorecard={scorecard} />
    </>
  );
}

function GapTile({ kpi }: { kpi: KpiResult }) {
  return (
    <div className="sc-card sc-gap">
      <p className="sc-eyebrow">{kpi.def.label}</p>
      <p className="value">{kpi.gapDisplay}</p>
      <p className="caption">{kpi.gapCaption}</p>
      <p className="why">{kpi.why}</p>
      {kpi.perVisit !== null && (
        <p className="where">
          Estimate: {kpi.gapUnits} visits at {formatUsd(kpi.perVisit)} of production per visit.
        </p>
      )}
      {kpi.weakest && (
        <p className="where">
          {kpi.weakest.label}: {kpi.weakest.location}, {kpi.weakest.display}
        </p>
      )}
    </div>
  );
}

function KpiRow({ kpi }: { kpi: KpiResult }) {
  const { def, position } = kpi;
  const average = `${def.average}${def.unit}`;
  return (
    <div className="sc-kpi">
      <div className="sc-kpi-name">
        {def.label}
        <small>{def.hint}</small>
      </div>
      <div className="sc-kpi-you">
        {kpi.display}
        {kpi.trend && <small>{kpi.trend}</small>}
      </div>
      <div className="sc-track-wrap">
        {position ? (
          <>
            <div className="sc-track" role="img" aria-label={`You ${kpi.display}. Average ${average}. Top 10% ${def.topDisplay}.`}>
              <span className="fill" style={{ width: `${position.you}%` }} />
              <span className="avg" style={{ left: `${position.average}%` }} />
              <span className="top" style={{ left: `${position.top}%` }} />
              <span className="you" style={{ left: `${position.you}%` }} />
            </div>
            <div className="sc-track-scale">
              <span>avg {average}</span>
              <span>top {def.topDisplay}</span>
            </div>
          </>
        ) : (
          <p className="sc-track-empty">Nothing to measure this month.</p>
        )}
      </div>
      <div className="sc-kpi-gap">
        <b>{kpi.gapDisplay}</b>
        <small>{kpi.perVisit !== null ? `${kpi.gapCaption}, at ${formatUsd(kpi.perVisit)} per visit` : kpi.gapCaption}</small>
        <span className={`sc-status ${kpi.status ?? ''}`}>{kpi.statusLabel}</span>
      </div>
    </div>
  );
}

function LocationsTable({ scorecard }: { scorecard: ScorecardData }) {
  const cell = (status: string | null) => (status === 'below' ? 'low' : undefined);
  return (
    <>
      <div className="sc-card sc-table-wrap swap">
        <table className="sc-table">
          <thead>
            <tr>
              <th scope="col">Location</th>
              <th scope="col">Production</th>
              {KPIS.map((def) => (
                <th scope="col" key={def.key}>{def.label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {scorecard.locations.map((loc) => (
              <tr key={loc.name}>
                <td><b>{loc.name}</b></td>
                <td>{formatUsd(loc.production)}</td>
                {KPIS.map((def) => (
                  <td key={def.key} className={cell(loc.kpis[def.key].status)}>
                    {loc.kpis[def.key].display}
                    {loc.kpis[def.key].status === 'below' && <small>{statusLabel('below').toLowerCase()}</small>}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td>Average practice</td>
              <td />
              {KPIS.map((def) => (
                <td key={def.key}>{def.average}{def.unit}</td>
              ))}
            </tr>
            <tr>
              <td>Top 10%</td>
              <td />
              {KPIS.map((def) => (
                <td key={def.key}>{def.topDisplay}</td>
              ))}
            </tr>
          </tfoot>
        </table>
      </div>
      <div className="sc-loc-cards">
        {scorecard.locations.map((loc) => (
          <div className="sc-card sc-loc-card" key={loc.name}>
            <h3>{loc.name}</h3>
            <dl>
              <dt>Production</dt>
              <dd>{formatUsd(loc.production)}</dd>
              {KPIS.map((def) => (
                <div key={def.key} style={{ display: 'contents' }}>
                  <dt>{def.label}</dt>
                  <dd className={cell(loc.kpis[def.key].status)}>
                    {loc.kpis[def.key].display}
                    {loc.kpis[def.key].status === 'below' && <small>below average</small>}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        ))}
      </div>
    </>
  );
}
