/**
 * Scorecard math and the owner note. Pure functions: the browser and the note function use the same code,
 * so a figure on the page and a figure in the note cannot differ.
 *
 * The AI never writes a figure, a label or a location name. It selects claim IDs and one action ID from the
 * brief built here. Code renders every sentence.
 */
import { KPIS, kpiByKey, type KpiDef, type KpiKey } from './benchmarks';
import { sample, type Row } from './data';

export type Status = 'top' | 'above' | 'below';

export type Totals = {
  locations: number;
  production: number;
  collections: number;
  treatmentPresented: number;
  treatmentAccepted: number;
  newPatients: number;
  visits: number;
  noShows: number;
  hygieneVisits: number;
  hygieneRebooked: number;
  productionGoal: number;
};

export type KpiResult = {
  key: KpiKey;
  def: KpiDef;
  /** Null when nothing qualifies, for example no treatment was presented. */
  value: number | null;
  display: string;
  previousDisplay: string | null;
  trend: string | null;
  status: Status | null;
  statusLabel: string;
  /** Dollar gap to the top 10%, rounded to the nearest 100. Null when the KPI has no dollar gap. */
  gapDollars: number | null;
  /** Visits or patients behind the top 10%, whole number. */
  gapUnits: number | null;
  gapDisplay: string;
  gapCaption: string;
  /** Set when the dollar gap values visits at the average production per visit. */
  perVisit: number | null;
  /** Positions on the benchmark track, 0 to 100. Null when the value is null. */
  position: { you: number; average: number; top: number } | null;
  /** One sentence for the gap tile. */
  why: string;
  /** The weakest location for this KPI. Null for one location or a location filter. */
  weakest: { location: string; display: string; label: string } | null;
};

export type LocationKpi = { value: number | null; display: string; status: Status | null; gapDollars: number | null };

export type LocationResult = {
  name: string;
  production: number;
  productionGoal: number;
  collections: number;
  kpis: Record<KpiKey, LocationKpi>;
  belowAverageCount: number;
};

export type Scorecard = {
  month: string;
  monthLabel: string;
  previousMonth: string | null;
  location: string | null;
  locationCount: number;
  hasData: boolean;
  kpis: KpiResult[];
  /** Up to three KPIs with the largest dollar gaps to the top 10%, largest first. */
  topGaps: KpiResult[];
  locations: LocationResult[];
  totals: Totals;
};

const usd = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });

export function formatUsd(amount: number): string {
  const rounded = Math.round(amount);
  return rounded < 0 ? `-$${usd.format(-rounded)}` : `$${usd.format(rounded)}`;
}

const monthFormat = (options: Intl.DateTimeFormatOptions) => (month: string) => new Intl.DateTimeFormat('en-US', { ...options, timeZone: 'UTC' }).format(new Date(`${month}-01T00:00:00Z`));
export const monthLabel = monthFormat({ month: 'long', year: 'numeric' });
const monthName = monthFormat({ month: 'long' });

export function previousMonthOf(month: string): string {
  const [year, value] = month.split('-').map(Number);
  return value === 1 ? `${year - 1}-12` : `${year}-${String(value - 1).padStart(2, '0')}`;
}

export function sumRows(rows: Row[]): Totals {
  const totals: Totals = { locations: rows.length, production: 0, collections: 0, treatmentPresented: 0, treatmentAccepted: 0, newPatients: 0, visits: 0, noShows: 0, hygieneVisits: 0, hygieneRebooked: 0, productionGoal: 0 };
  for (const row of rows) {
    totals.production += row.production;
    totals.collections += row.collections;
    totals.treatmentPresented += row.treatmentPresented;
    totals.treatmentAccepted += row.treatmentAccepted;
    totals.newPatients += row.newPatients;
    totals.visits += row.visits;
    totals.noShows += row.noShows;
    totals.hygieneVisits += row.hygieneVisits;
    totals.hygieneRebooked += row.hygieneRebooked;
    totals.productionGoal += row.productionGoal;
  }
  return totals;
}

/** A rate in percent. Null when the denominator is zero: nothing qualifies, so there is no rate. */
const rate = (part: number, whole: number): number | null => (whole > 0 ? (part / whole) * 100 : null);

export function kpiValue(key: KpiKey, t: Totals): number | null {
  switch (key) {
    case 'collectionRate':
      return rate(t.collections, t.production);
    case 'caseAcceptance':
      return rate(t.treatmentAccepted, t.treatmentPresented);
    case 'hygieneReappointment':
      return rate(t.hygieneRebooked, t.hygieneVisits);
    case 'noShowRate':
      return rate(t.noShows, t.visits + t.noShows);
    case 'newPatients':
      return t.locations > 0 ? t.newPatients / t.locations : null;
  }
}

export function roundValue(def: KpiDef, value: number): number {
  const factor = 10 ** def.decimals;
  return Math.round(value * factor) / factor;
}

export function displayValue(def: KpiDef, value: number | null): string {
  return value === null ? 'N/A' : `${roundValue(def, value).toFixed(def.decimals)}${def.unit}`;
}

export function statusOf(def: KpiDef, value: number | null): Status | null {
  if (value === null) return null;
  // The lower-is-better benchmark reads "under 1%", so the top level is a strict limit.
  if (def.higherIsBetter ? value >= def.top : value < def.top) return 'top';
  return (def.higherIsBetter ? value >= def.average : value <= def.average) ? 'above' : 'below';
}

const statusLabels: Record<Status, string> = { top: 'Top 10%', above: 'Above average', below: 'Below average' };
export const statusLabel = (status: Status | null) => (status ? statusLabels[status] : 'No data');

/** Average production per completed visit, in whole dollars. The visit-based gaps use this value. */
export function productionPerVisit(t: Totals): number | null {
  return t.visits > 0 ? Math.round(t.production / t.visits) : null;
}

/**
 * Gap to the top 10%. A gap is the distance to a benchmark, not money the practice lost.
 * Collection rate and case acceptance: the benchmark rate times the base, minus the actual amount.
 * Hygiene reappointment and no-show rate: the fewest whole visits that reach the benchmark, times the
 * production per visit. Visits are rounded in the direction that reaches the benchmark, so the statement
 * "N visits would reach the top 10% level" is true.
 * New patients: a count only. No cost assumption exists, so there is no dollar gap.
 */
export function gapOf(key: KpiKey, t: Totals): { dollars: number | null; units: number | null; perVisit: number | null } {
  const def = kpiByKey[key];
  const value = kpiValue(key, t);
  if (value === null) return { dollars: null, units: null, perVisit: null };
  const roundGap = (amount: number) => Math.round(Math.max(0, amount) / 100) * 100;
  const perVisit = productionPerVisit(t);
  const visitGap = (visits: number) => ({ dollars: perVisit === null ? null : roundGap(visits * perVisit), units: visits, perVisit });
  switch (key) {
    case 'collectionRate':
      return { dollars: roundGap(t.production * (def.top / 100) - t.collections), units: null, perVisit: null };
    case 'caseAcceptance':
      return { dollars: roundGap(t.treatmentPresented * (def.top / 100) - t.treatmentAccepted), units: null, perVisit: null };
    case 'hygieneReappointment':
      // Rebooked visits needed for 92% or more: round up.
      return visitGap(Math.max(0, Math.ceil((t.hygieneVisits * def.top) / 100) - t.hygieneRebooked));
    case 'noShowRate': {
      // "Under 1%": the most no-shows that stay under the limit is the largest whole number below 1% of scheduled visits.
      const scheduled = t.visits + t.noShows;
      const allowed = Math.max(0, Math.ceil((scheduled * def.top) / 100) - 1);
      return visitGap(Math.max(0, t.noShows - allowed));
    }
    case 'newPatients':
      return { dollars: null, units: Math.max(0, def.top - roundValue(def, value)), perVisit: null };
  }
}

/** How a gap is written when it has no dollar value. */
function countGap(key: KpiKey, units: number | null): { display: string; caption: string } {
  if (!units) return { display: 'No gap', caption: 'to the top 10%' };
  if (key === 'hygieneReappointment') return { display: `${units} visits`, caption: 'short of the top 10% level' };
  if (key === 'noShowRate') return { display: `${units} no-shows`, caption: 'above the top 10% level' };
  return { display: `${units} fewer`, caption: 'per location than the top 10%' };
}

function trackPosition(def: KpiDef, value: number): number {
  const [worst, best] = def.scale;
  return Math.min(100, Math.max(0, ((value - worst) / (best - worst)) * 100));
}

function trendText(def: KpiDef, current: number, previous: number): string {
  const diff = roundValue(def, current) - roundValue(def, previous);
  const size = Math.abs(diff).toFixed(def.decimals);
  if (Number(size) === 0) return 'no change';
  const unit = def.unit === '%' ? (Number(size) === 1 ? ' pt' : ' pts') : '';
  return `${diff > 0 ? 'up' : 'down'} ${size}${unit}`;
}

/** The benchmark comparison in one sentence. `who` is "You" on the page and "The group" or a location name in the note. */
function comparison(def: KpiDef, display: string, who: string): string {
  const s = who === 'You' ? '' : 's';
  switch (def.key) {
    case 'collectionRate':
      return `${who} collect${s} ${display.replace('%', '')} cents of each production dollar. Top practices collect ${def.top}.`;
    case 'caseAcceptance':
      return `Patients accepted ${display} of presented treatment. Top practices reach ${def.topDisplay}.`;
    case 'hygieneReappointment':
      return `${display} of hygiene patients left with a next visit. Top practices reach ${def.topDisplay}.`;
    case 'noShowRate':
      return `${display} of scheduled visits were no-shows. Top practices stay ${def.topDisplay}.`;
    case 'newPatients':
      return `${display} new patients per location. Top practices reach ${def.topDisplay}.`;
  }
}

function locationKpis(row: Row): LocationResult['kpis'] {
  const t = sumRows([row]);
  return Object.fromEntries(
    KPIS.map((def) => {
      const value = kpiValue(def.key, t);
      return [def.key, { value, display: displayValue(def, value), status: statusOf(def, value), gapDollars: gapOf(def.key, t).dollars }];
    }),
  ) as LocationResult['kpis'];
}

/** Builds every figure the page and the note use, for one month and an optional location filter. */
export function buildScorecard(rows: Row[], month: string, location: string | null): Scorecard {
  const monthRows = rows.filter((row) => row.month === month);
  const previousMonth = previousMonthOf(month);
  const pick = (list: Row[]) => (location ? list.filter((row) => row.location === location) : list);
  const selected = pick(monthRows);
  const previous = pick(rows.filter((row) => row.month === previousMonth));
  const totals = sumRows(selected);
  const previousTotals = previous.length ? sumRows(previous) : null;

  const locations: LocationResult[] = monthRows.map((row) => {
    const kpis = locationKpis(row);
    return { name: row.location, production: row.production, productionGoal: row.productionGoal, collections: row.collections, kpis, belowAverageCount: KPIS.filter((def) => kpis[def.key].status === 'below').length };
  });

  const kpis: KpiResult[] = KPIS.map((def) => {
    const value = kpiValue(def.key, totals);
    const display = displayValue(def, value);
    const status = statusOf(def, value);
    const gap = gapOf(def.key, totals);
    const previousValue = previousTotals ? kpiValue(def.key, previousTotals) : null;
    let weakest: KpiResult['weakest'] = null;
    const withValue = locations.filter((loc) => loc.kpis[def.key].value !== null);
    if (!location && withValue.length > 1) {
      const sorted = [...withValue].sort((a, b) => (def.higherIsBetter ? 1 : -1) * ((a.kpis[def.key].value ?? 0) - (b.kpis[def.key].value ?? 0)));
      weakest = { location: sorted[0].name, display: sorted[0].kpis[def.key].display, label: def.higherIsBetter ? 'Lowest' : 'Highest' };
    }
    const hasTrend = value !== null && previousValue !== null;
    return {
      key: def.key,
      def,
      value,
      display,
      previousDisplay: hasTrend ? displayValue(def, previousValue) : null,
      trend: hasTrend ? trendText(def, value, previousValue) : null,
      status,
      statusLabel: statusLabel(status),
      gapDollars: gap.dollars,
      gapUnits: gap.units,
      gapDisplay: value === null ? 'N/A' : gap.dollars !== null ? formatUsd(gap.dollars) : countGap(def.key, gap.units).display,
      gapCaption: value === null ? 'nothing to measure' : gap.dollars !== null ? 'gap to the top 10%' : countGap(def.key, gap.units).caption,
      perVisit: gap.perVisit,
      position: value === null ? null : { you: trackPosition(def, value), average: trackPosition(def, def.average), top: trackPosition(def, def.top) },
      why: value === null ? 'Nothing to measure this month.' : comparison(def, display, 'You'),
      weakest,
    };
  });

  const topGaps = kpis
    .filter((kpi) => (kpi.gapDollars ?? 0) > 0)
    .sort((a, b) => (b.gapDollars ?? 0) - (a.gapDollars ?? 0))
    .slice(0, 3);

  return { month, monthLabel: monthLabel(month), previousMonth: previousTotals ? previousMonth : null, location, locationCount: selected.length, hasData: selected.length > 0, kpis, topGaps, locations, totals };
}

/* ---------- The owner note ---------- */

/** Office actions the note may recommend. No clinical advice. */
export const ACTIONS: Record<KpiKey, { id: string; text: string }[]> = {
  collectionRate: [
    { id: 'collect-at-visit', text: 'Collect the patient portion at check-out, before the patient leaves.' },
    { id: 'review-unpaid-claims', text: 'Review the list of unpaid insurance claims once a week.' },
  ],
  caseAcceptance: [
    { id: 'present-same-day', text: 'Present the treatment plan and the payment options on the same day.' },
    { id: 'call-open-plans', text: 'Call patients with an open treatment plan within two days.' },
  ],
  hygieneReappointment: [
    { id: 'book-before-leaving', text: 'Book the next hygiene visit before the patient leaves the chair.' },
    { id: 'call-overdue-recall', text: 'Call the patients on the overdue recall list each week.' },
  ],
  noShowRate: [
    { id: 'confirm-twice', text: 'Confirm each visit by text two days before and again the day before.' },
    { id: 'short-notice-list', text: 'Keep a short-notice list to fill a slot when a patient cancels.' },
  ],
  newPatients: [
    { id: 'answer-and-book', text: 'Answer each new-patient call in person and offer a visit within the week.' },
    { id: 'ask-for-reviews', text: 'Ask each satisfied patient for an online review at check-out.' },
  ],
};

export type Claim = { id: string; text: string };
export type BriefGap = { kpi: KpiKey; headline: string; claims: Claim[]; actions: Claim[] };
export type BriefLocation = { id: string; name: string; belowAverageCount: number };

/** Everything the note can say, already rendered by code. This is also the only data the model receives. */
export type NoteBrief = { month: string; scope: string; gaps: BriefGap[]; locations: BriefLocation[] };

export type OwnerNoteText = { gaps: { kpi: KpiKey; text: string }[]; action: string | null };

/** Builds the brief: for each top gap, one fixed headline and a list of true supporting claims. */
export function buildNoteBrief(sc: Scorecard): NoteBrief {
  const who = sc.location ?? 'The group';
  const gaps: BriefGap[] = sc.topGaps.map((kpi) => {
    const { def, key } = kpi;
    const name = def.label.toLowerCase();
    const visitNote = kpi.perVisit !== null ? `, at ${formatUsd(kpi.perVisit)} of production per visit` : '';
    const claims: Claim[] = [{ id: 'benchmark', text: comparison(def, kpi.display, who) }];
    if (kpi.weakest) {
      const measured = sc.locations.filter((loc) => loc.kpis[key].value !== null);
      const byStrength = [...measured].sort((a, b) => (def.higherIsBetter ? -1 : 1) * ((a.kpis[key].value ?? 0) - (b.kpis[key].value ?? 0)));
      const strongest = byStrength[0];
      const weakest = byStrength[byStrength.length - 1];
      // "Weakest" and "strongest" are true only when the locations differ.
      if (strongest.kpis[key].value !== weakest.kpis[key].value) {
        claims.push({ id: 'weakest', text: `${weakest.name} is the weakest location at ${weakest.kpis[key].display}.` });
        claims.push({ id: 'strongest', text: `${strongest.name} is the strongest at ${strongest.kpis[key].display}.` });
      }
      // A location's own gap uses that location's totals. It is a local gap, not a share of the group gap:
      // a location above the benchmark offsets the others, so local gaps need not add up to the group gap.
      const largest = [...sc.locations].sort((a, b) => (b.kpis[key].gapDollars ?? 0) - (a.kpis[key].gapDollars ?? 0))[0];
      if (largest && (largest.kpis[key].gapDollars ?? 0) > 0) claims.push({ id: 'local_gap', text: `${largest.name} has the largest local gap to the top 10%: ${formatUsd(largest.kpis[key].gapDollars ?? 0)}.` });
    }
    if (kpi.previousDisplay && sc.previousMonth) {
      const last = monthName(sc.previousMonth);
      claims.push({ id: 'trend', text: kpi.trend === 'no change' ? `It did not change from ${last}.` : `It moved from ${kpi.previousDisplay} in ${last} to ${kpi.display}.` });
    }
    if (kpi.gapUnits && key === 'hygieneReappointment') claims.push({ id: 'units', text: `${kpi.gapUnits} more hygiene visits with a next visit booked would reach the top 10% level.` });
    if (kpi.gapUnits && key === 'noShowRate') claims.push({ id: 'units', text: `${kpi.gapUnits} fewer no-shows would reach the top 10% level.` });
    return { kpi: key, headline: `${kpi.gapDisplay} gap to the top 10% in ${name}${visitNote}.`, claims, actions: ACTIONS[key] };
  });
  const shown = sc.location ? sc.locations.filter((loc) => loc.name === sc.location) : sc.locations;
  return {
    month: sc.monthLabel,
    scope: sc.location ? `one location: ${sc.location}` : `the group of ${sc.locationCount} locations`,
    gaps,
    locations: shown.map((loc, index) => ({ id: `loc-${index + 1}`, name: loc.name, belowAverageCount: loc.belowAverageCount })),
  };
}

const gapText = (gap: BriefGap, claimIds: string[]) => [gap.headline, ...claimIds.map((id) => gap.claims.find((claim) => claim.id === id)?.text ?? '')].join(' ').trim();

/** The note with no AI: the headline, the benchmark comparison and the weakest location for each gap. */
export function standardNote(sc: Scorecard): OwnerNoteText {
  const brief = buildNoteBrief(sc);
  return { gaps: brief.gaps.map((gap) => ({ kpi: gap.kpi, text: gapText(gap, gap.claims.filter((claim) => claim.id === 'benchmark' || claim.id === 'weakest').map((claim) => claim.id)) })), action: null };
}

/** The shape the model must return: IDs only. */
export type AiSelection = { gaps: { kpi: string; claim_ids: string[] }[]; action_id: string; focus_location: string };

export type NoteResult = { ok: true; note: OwnerNoteText } | { ok: false; reason: string };

export const MAX_CLAIMS_PER_GAP = 2;

/**
 * Turns the model's selection into the note. Every sentence comes from the brief.
 * The selection is rejected when an ID is unknown, belongs to another measure, or the order differs.
 */
export function renderAiNote(selection: unknown, brief: NoteBrief): NoteResult {
  if (typeof selection !== 'object' || selection === null) return { ok: false, reason: 'not an object' };
  const { gaps, action_id: actionId, focus_location: focus } = selection as Partial<AiSelection>;
  if (!Array.isArray(gaps) || gaps.length !== brief.gaps.length) return { ok: false, reason: 'wrong number of gaps' };
  const out: OwnerNoteText['gaps'] = [];
  for (let i = 0; i < brief.gaps.length; i++) {
    const gap = brief.gaps[i];
    const item = gaps[i];
    if (!item || item.kpi !== gap.kpi) return { ok: false, reason: `gap ${i + 1}: wrong measure` };
    const ids = item.claim_ids;
    if (!Array.isArray(ids) || ids.length < 1 || ids.length > MAX_CLAIMS_PER_GAP || new Set(ids).size !== ids.length) return { ok: false, reason: `gap ${i + 1}: select 1 or ${MAX_CLAIMS_PER_GAP} claims` };
    if (!ids.every((id) => gap.claims.some((claim) => claim.id === id))) return { ok: false, reason: `gap ${i + 1}: unknown claim` };
    out.push({ kpi: gap.kpi, text: gapText(gap, ids) });
  }
  const action = brief.gaps.flatMap((gap) => gap.actions).find((item) => item.id === actionId);
  if (!action) return { ok: false, reason: 'unknown action' };
  const location = focus === 'group' ? null : brief.locations.find((loc) => loc.id === focus);
  if (location === undefined) return { ok: false, reason: 'unknown location' };
  const lead = location && location.belowAverageCount > 0 ? `${location.name} is below average on ${location.belowAverageCount} of ${KPIS.length} measures. Start there. ` : '';
  return { ok: true, note: { gaps: out, action: `${lead}${action.text}` } };
}

/* ---------- Which data may use the AI note ---------- */

/** Where the rows in the browser came from. Stored with the rows, so an import stays an import after a reload. */
export type DataSource = 'sample' | 'imported';

/**
 * The AI note runs only for the built-in fictional sample. Imported totals stay on the device,
 * also when the imported file is a copy of the sample.
 * Returns the request body for the note function, or null when no request may be sent.
 */
export function aiNoteRequest(rows: Row[], month: string, location: string | null, source: DataSource): { month: string; location: string | null } | null {
  if (source !== 'sample' || !isSampleData(rows)) return null;
  if (!sample.some((row) => row.month === month)) return null;
  if (location !== null && !sample.some((row) => row.month === month && row.location === location)) return null;
  return { month, location };
}

export function isSampleData(rows: Row[]): boolean {
  if (rows.length !== sample.length) return false;
  const key = (row: Row) => JSON.stringify([row.month, row.location, row.production, row.collections, row.treatmentPresented, row.treatmentAccepted, row.newPatients, row.visits, row.noShows, row.hygieneVisits, row.hygieneRebooked, row.productionGoal]);
  const known = new Set(sample.map(key));
  return rows.every((row) => known.has(key(row))) && new Set(rows.map(key)).size === sample.length;
}

/**
 * Lets only the newest note request update the note.
 * `begin` starts a request and returns its ticket. `invalidate` runs on every view change.
 * A reply may be used only while its ticket is current, so an old reply cannot come back when the
 * user returns to the same month and location.
 */
export function createRequestGate() {
  let current = 0;
  return {
    begin: () => ++current,
    invalidate: () => void current++,
    isCurrent: (ticket: number) => ticket === current,
  };
}

/** Plain-text report for the download button. */
export function reportText(sc: Scorecard, note: OwnerNoteText | null, noteKind: 'ai' | 'standard' | null, benchmarkNote: string, source: DataSource): string {
  const lines = [`Scorecard · ${sc.monthLabel}${sc.location ? ` · ${sc.location}` : ''}`, 'Currency: USD', ''];
  for (const kpi of sc.kpis) {
    const gap = kpi.value === null ? 'N/A' : `${kpi.gapDisplay} ${kpi.gapCaption}`;
    lines.push(`${kpi.def.label}: ${kpi.display} (average ${kpi.def.average}${kpi.def.unit}, top 10% ${kpi.def.topDisplay}). ${kpi.statusLabel}. Gap: ${gap}.`);
  }
  lines.push('', 'Locations');
  for (const loc of sc.locations) {
    lines.push(`${loc.name}: production ${formatUsd(loc.production)}; ${KPIS.map((def) => `${def.label.toLowerCase()} ${loc.kpis[def.key].display}`).join('; ')}.`);
  }
  if (note && note.gaps.length) {
    lines.push('', noteKind === 'ai' ? 'Owner note (AI selected the points and the action; code wrote every figure)' : 'Owner note (standard note)');
    note.gaps.forEach((gap, index) => lines.push(`${index + 1}. ${gap.text}`));
    if (note.action) lines.push(`Action for this week: ${note.action}`);
  }
  lines.push('', 'A gap is the distance to the top 10% benchmark. It is not money the practice lost.', benchmarkNote, source === 'sample' ? 'Data: the built-in fictional sample. Totals only, no patient records.' : 'Data: totals imported in this browser. They were not sent to an AI provider.');
  return lines.join('\n');
}
