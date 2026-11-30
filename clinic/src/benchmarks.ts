/**
 * Published benchmark values for dental practices. Change the values here only.
 * The publisher gives values, not formulas. The `definition` of each measure is this workspace's own.
 * `scale` is the range the benchmark track draws: the first value sits at the left (worse) end.
 */
export type BenchmarkSource = { id: 'index' | 'checklist'; label: string };

export const SOURCES: Record<BenchmarkSource['id'], BenchmarkSource> = {
  index: { id: 'index', label: 'Henry Schein One, 2026 Catalyst Index, practices with 1 to 7 locations' },
  checklist: { id: 'checklist', label: 'Henry Schein One, 2026 performance checklist, reappointment rate. The source does not state the practice size or limit the measure to hygiene' },
};

export type KpiKey = 'collectionRate' | 'caseAcceptance' | 'hygieneReappointment' | 'noShowRate' | 'newPatients';

export type KpiDef = {
  key: KpiKey;
  label: string;
  /** Short formula under the name. */
  hint: string;
  /** Full definition with the denominator, shown on the Workspace page. */
  definition: string;
  unit: '%' | '';
  decimals: number;
  higherIsBetter: boolean;
  average: number;
  top: number;
  /** How the top value is written. "under 1%" is not a plain number. */
  topDisplay: string;
  scale: [number, number];
  source: BenchmarkSource['id'];
};

export const KPIS: KpiDef[] = [
  { key: 'collectionRate', label: 'Collection rate', hint: 'Collections / production', definition: 'Collections for the month divided by production for the month.', unit: '%', decimals: 0, higherIsBetter: true, average: 80, top: 97, topDisplay: '97%', scale: [60, 100], source: 'index' },
  { key: 'caseAcceptance', label: 'Case acceptance', hint: 'Accepted $ / presented $', definition: 'Dollars of treatment accepted divided by dollars of treatment presented in the month.', unit: '%', decimals: 0, higherIsBetter: true, average: 42, top: 75, topDisplay: '75%', scale: [20, 90], source: 'index' },
  { key: 'hygieneReappointment', label: 'Hygiene reappointment', hint: 'Rebooked / hygiene visits', definition: 'Hygiene visits where the patient left with a next visit booked, divided by all hygiene visits in the month.', unit: '%', decimals: 0, higherIsBetter: true, average: 76, top: 92, topDisplay: '92%', scale: [50, 100], source: 'checklist' },
  { key: 'noShowRate', label: 'No-show rate', hint: 'No-shows / scheduled visits', definition: 'No-shows divided by scheduled visits. Scheduled visits are completed visits plus no-shows. Lower is better.', unit: '%', decimals: 1, higherIsBetter: false, average: 4, top: 1, topDisplay: 'under 1%', scale: [8, 0], source: 'index' },
  { key: 'newPatients', label: 'New patients', hint: 'Per location, per month', definition: 'New patients in the month divided by the number of locations.', unit: '', decimals: 0, higherIsBetter: true, average: 30, top: 81, topDisplay: '81', scale: [0, 100], source: 'index' },
];

export const kpiByKey = Object.fromEntries(KPIS.map((kpi) => [kpi.key, kpi])) as Record<KpiKey, KpiDef>;

/** One line for the page and the report. */
export const BENCHMARK_NOTE = `Benchmarks: ${SOURCES.index.label} (collection rate, case acceptance, no-show rate, new patients). ${SOURCES.checklist.label} (hygiene reappointment). The source gives values only; the formulas are this workspace's own.`;
