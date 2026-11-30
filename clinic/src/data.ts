/** One row of month-end totals for one location. Totals only: no patient-level fields exist in this app. */
export type Row = {
  month: string;
  location: string;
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

export const fields = [
  'month',
  'location',
  'production',
  'collections',
  'treatmentPresented',
  'treatmentAccepted',
  'newPatients',
  'visits',
  'noShows',
  'hygieneVisits',
  'hygieneRebooked',
  'productionGoal',
] as const;

const moneyFields = ['production', 'collections', 'treatmentPresented', 'treatmentAccepted', 'productionGoal'] as const;
const countFields = ['newPatients', 'visits', 'noShows', 'hygieneVisits', 'hygieneRebooked'] as const;

export const MAX_LOCATIONS = 5;
export const MAX_ROWS = 180;

/** Fictional dental group. Amounts are USD. */
export const sample: Row[] = [
  { month: '2026-08', location: 'Downtown', production: 171000, collections: 148770, treatmentPresented: 226000, treatmentAccepted: 117500, newPatients: 41, visits: 975, noShows: 31, hygieneVisits: 400, hygieneRebooked: 340, productionGoal: 185000 },
  { month: '2026-08', location: 'Riverside', production: 121000, collections: 90750, treatmentPresented: 180000, treatmentAccepted: 64800, newPatients: 23, visits: 735, noShows: 45, hygieneVisits: 290, hygieneRebooked: 212, productionGoal: 140000 },
  { month: '2026-08', location: 'Northgate', production: 91000, collections: 73710, treatmentPresented: 114000, treatmentAccepted: 49000, newPatients: 27, visits: 570, noShows: 23, hygieneVisits: 240, hygieneRebooked: 187, productionGoal: 100000 },
  { month: '2026-09', location: 'Downtown', production: 176000, collections: 154880, treatmentPresented: 232000, treatmentAccepted: 123000, newPatients: 43, visits: 990, noShows: 30, hygieneVisits: 410, hygieneRebooked: 353, productionGoal: 185000 },
  { month: '2026-09', location: 'Riverside', production: 124000, collections: 91760, treatmentPresented: 186000, treatmentAccepted: 65100, newPatients: 21, visits: 745, noShows: 47, hygieneVisits: 295, hygieneRebooked: 215, productionGoal: 140000 },
  { month: '2026-09', location: 'Northgate', production: 94000, collections: 77080, treatmentPresented: 118000, treatmentAccepted: 51900, newPatients: 29, visits: 580, noShows: 22, hygieneVisits: 245, hygieneRebooked: 192, productionGoal: 100000 },
  { month: '2026-10', location: 'Downtown', production: 182000, collections: 163800, treatmentPresented: 240000, treatmentAccepted: 132000, newPatients: 46, visits: 1010, noShows: 28, hygieneVisits: 420, hygieneRebooked: 357, productionGoal: 185000 },
  { month: '2026-10', location: 'Riverside', production: 128000, collections: 97280, treatmentPresented: 190000, treatmentAccepted: 70300, newPatients: 24, visits: 760, noShows: 44, hygieneVisits: 300, hygieneRebooked: 213, productionGoal: 140000 },
  { month: '2026-10', location: 'Northgate', production: 96000, collections: 80640, treatmentPresented: 120000, treatmentAccepted: 54000, newPatients: 31, visits: 590, noShows: 19, hygieneVisits: 250, hygieneRebooked: 195, productionGoal: 100000 },
];

/**
 * Checks imported or stored rows. Throws a message a person can act on.
 * The same check runs in the browser and in the note function.
 */
export function validateRows(input: Record<string, unknown>[]): Row[] {
  if (!Array.isArray(input) || !input.length || input.length > MAX_ROWS) throw new Error(`Use 1 to ${MAX_ROWS} data rows.`);
  const seen = new Set<string>();
  const perMonth = new Map<string, number>();
  return input.map((raw, i) => {
    const line = i + 2;
    if (typeof raw !== 'object' || raw === null) throw new Error(`Row ${line}: check the row.`);
    const extra = Object.keys(raw).filter((key) => !(fields as readonly string[]).includes(key));
    if (extra.length) throw new Error(`Row ${line}: remove the column "${extra[0]}". Use location totals only.`);
    const row: Record<string, unknown> = { ...raw };
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(row.month))) throw new Error(`Row ${line}: use a YYYY-MM month.`);
    if (typeof row.location !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9 .'&-]{0,39}$/.test(row.location.trim())) {
      throw new Error(`Row ${line}: use a short location name (letters, numbers and spaces, up to 40 characters).`);
    }
    row.location = (row.location as string).trim();
    const id = `${row.month}|${(row.location as string).toLowerCase()}`;
    if (seen.has(id)) throw new Error(`Row ${line}: duplicate location and month.`);
    seen.add(id);
    perMonth.set(row.month as string, (perMonth.get(row.month as string) ?? 0) + 1);
    if ((perMonth.get(row.month as string) ?? 0) > MAX_LOCATIONS) throw new Error(`Row ${line}: use up to ${MAX_LOCATIONS} locations per month.`);
    for (const key of [...moneyFields, ...countFields]) {
      const value = String(row[key]);
      if (!/^\d+(\.\d{1,2})?$/.test(value) || Number(value) > 1e9) throw new Error(`Row ${line}: ${label(key)} must be a number that is zero or more.`);
      row[key] = Number(value);
    }
    for (const key of countFields) if (!Number.isInteger(row[key])) throw new Error(`Row ${line}: ${label(key)} must be a whole number.`);
    const r = row as Row;
    if (r.production <= 0) throw new Error(`Row ${line}: production must be more than zero.`);
    // Scheduled visits are completed visits plus no-shows. A month can have no-shows and no completed visits.
    if (r.visits + r.noShows <= 0) throw new Error(`Row ${line}: visits plus no-shows must be more than zero.`);
    if (r.treatmentAccepted > r.treatmentPresented) throw new Error(`Row ${line}: treatment accepted cannot be more than treatment presented.`);
    if (r.hygieneRebooked > r.hygieneVisits) throw new Error(`Row ${line}: hygiene visits rebooked cannot be more than hygiene visits.`);
    if (r.hygieneVisits > r.visits) throw new Error(`Row ${line}: hygiene visits cannot be more than visits.`);
    if (r.newPatients > r.visits) throw new Error(`Row ${line}: new patients cannot be more than visits.`);
    return r;
  });
}

const labels: Record<string, string> = {
  production: 'production',
  collections: 'collections',
  treatmentPresented: 'treatment presented',
  treatmentAccepted: 'treatment accepted',
  newPatients: 'new patients',
  visits: 'visits',
  noShows: 'no-shows',
  hygieneVisits: 'hygiene visits',
  hygieneRebooked: 'hygiene visits rebooked',
  productionGoal: 'production goal',
};
function label(key: string): string {
  return labels[key] ?? key;
}
