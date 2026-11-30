# Public niche prototypes

created_at: 2026-11-13

Three demo apps for small businesses. All data is fictional: this repository and the live sites hold no real client, patient, tenant or case data.
Each app uses an isolated browser workspace. The live addresses are below.

## Addresses

Clinic:

```text
https://clinic.aquryu.space/
```

Property maintenance:

```text
https://realest.aquryu.space/
```

Law firm intake:

```text
https://law.aquryu.space/
```

## Clinic

Owner scorecard for a fictional dental group: 5 KPIs for each location against the average practice and the top 10%.
Fixed rules compute every figure and each dollar gap to the top 10%. A gap is a distance to a benchmark, not a loss.
Owner note: for the built-in sample, `clinic/worker/index.ts` (`POST /api/owner-note`) asks Claude Haiku to select claim and action IDs. Code writes every sentence.
The page sends a month and a location only. An imported CSV stays in the browser and gets the standard note, with no request. This also applies to an imported copy of the sample file: the workspace stores where its rows came from.
With no key, a failed call or a failed check, the page shows the standard note.
Known limit: the daily call limits (10 per visitor, 200 in total) are approximate. The count lives in the edge cache, per data center, and is not atomic. The 12 possible sample notes are cached, and a spend cap on the key is the only hard limit.
Monthly CSV imports hold location totals only (12 columns, sample file on the Import page). The app keeps the mint/violet palette and self-hosts Lato. Amounts are USD.
Tests: `npx vitest run --root clinic --environment node`. Local Worker: `wrangler dev` in `clinic/` with `ANTHROPIC_API_KEY` in `clinic/.dev.vars`.
Released on 2026-11-30 with the `ANTHROPIC_API_KEY` secret set. Redeploy: `npm run build:clinic`, then `wrangler deploy` in `clinic/`. With no secret the live site shows the standard note.

## Property maintenance

The app retains the existing calendar, property filters, completion dialog, notes, photos, and recurring due dates.
IndexedDB stores completion records and photo blobs. Wait for the save status before a reload.
The app keeps the navy/teal palette. Its identity display uses blurred fictional text.

## Law firm intake

Intake to retainer: web inquiry → simulated acknowledgement → draft brief → party list and conflict check → staff review → engagement letter → simulated e-sign and payment → matter.
For the four fixed sample inquiries, `law/worker.js` (`POST /api/brief`) drafts the brief with Claude Haiku. The page sends only the sample key; the server holds the text.
Each sample brief is cached in KV. A daily call limit (`DAILY_CALL_LIMIT`) stops a runaway day. Facts are the inquiry's own words; names and dates must appear in the cited words, or they are dropped.
Known limit: the KV call counter is not atomic, so concurrent cold requests can both pass the limit. With the 4 samples cached after their first call, a cold start costs at most a few extra calls. Live AI stays on this basis.
Custom text never leaves the browser: it uses the local keyword rules only. The rules are also the fallback when the AI draft is unavailable.
Staff confirm the party list. Only the lawyer can clear a conflict match. Any change to the parties, category or letter resets approval.
Clio, the email, e-sign and payment steps are simulated. The workspace persists in local storage.
Tests: `cd law && node --test worker.test.mjs`. Local Worker: `wrangler dev` with `ANTHROPIC_API_KEY` in `law/.dev.vars`.
Before a deploy: create the KV namespace and put its id in `law/wrangler.jsonc`, and set the `ANTHROPIC_API_KEY` secret.

## Scope

Production-ready here means suitable for public fictional-data walkthroughs.
Each app keeps changes on that browser and device. Other visitors have separate data.
Browser storage can be cleared and is not a backup or a shared client system.
These apps do not accept real medical records or legal case files.
No client database, real email delivery, shared accounts, or legal decisions are connected.
Workspace details explain the storage and classifier behavior without a large demo banner.

## Local development

From this folder:

```bash
npm ci
npm run build:clinic
npm run build:realest
node scripts/preview.mjs
```

The preview serves clinic on port 4391, property on 4392, and law on 4393.
Law is buildless. Its deployed assets live in `law/dist/`.
After a law source edit, copy `index.html`, `client.html`, `law.js`, `client.js`, `core.js`, `contacts.js`, `demo.css`, `_headers`, and `404.html` into `law/dist/`.
Preserve `licenses.txt` during that copy.

Type check:

```bash
node_modules/.bin/tsc --project tsconfig.json
```

Browser check:

```bash
node scripts/check-browser.cjs
```

The browser check loads `playwright` from `node_modules`, or from the folder in `PLAYWRIGHT_PATH`.
It writes screenshots and its receipt to `check-output/`, or to the folder in `CHECK_OUT`.
Set `CHECK_LIVE=1` to exercise the public fictional-data browser workspaces.
The test creates no shared records. Its changes remain in its temporary browser context.

## Release

Three distinct static Cloudflare Workers use the existing account.
Each has its own config and custom domain. Assets include CSP, noindex, referrer, frame, and MIME protection headers.
The no-transform cache directive prevents automatic analytics injection on these three apps.
Do not deploy configuration files, source maps, client credentials, or original records.
A deployment requires the owner’s approval.

Code checks, local browser proof, public route proof, and real client acceptance remain separate.
No real client production outcome is claimed.
