#!/usr/bin/env node
/**
 * Currency review report (Phase 4 / P4-1) — report-only.
 *
 *   node scripts/currency-report.mjs                 # inventory, no network
 *   node scripts/currency-report.mjs --fetch         # + source-change detection
 *   node scripts/currency-report.mjs --fetch --update-snapshots   # human-run
 *   node scripts/currency-report.mjs --fetch --fail-on=review     # CI gate
 *
 * Writes evals/currency/report-YYYY-MM-DD.md and latest.json. It NEVER edits a
 * pack — a human reviews the report and changes facts + verifiedAt together.
 *
 * `--update-snapshots` captures new hashes for every successful fetch and
 * refuses to write if any source was unreachable. A site that blocks automated
 * visits would make that permanent, so it is skipped instead: its entry keeps
 * the old hash and the old capture date. It doesn't fail the gate either; its
 * `verifiedAt` still becomes review-due.
 *
 * Requires `npm run build` (imports dist so the report uses the same loader,
 * currency window, and packs as the server).
 */

import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(REPO_ROOT, 'dist');

const args = process.argv.slice(2);
const has = (flag) => args.includes(flag);
const valueOf = (name) => {
  const eq = args.find((a) => a.startsWith(`--${name}=`));
  if (eq) return eq.slice(name.length + 3);
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};

const FETCH = has('--fetch');
const UPDATE = has('--update-snapshots');
const FAIL_ON = valueOf('fail-on');
const OUT_DIR = path.resolve(REPO_ROOT, valueOf('out') ?? path.join('evals', 'currency'));

if (UPDATE && !FETCH) {
  console.error('--update-snapshots requires --fetch (there is nothing to capture otherwise).');
  process.exit(2);
}
if (FAIL_ON !== undefined && FAIL_ON !== 'review') {
  console.error(`--fail-on only accepts "review" (got "${FAIL_ON}").`);
  process.exit(2);
}

async function importDist(rel) {
  try {
    return await import(path.join(DIST, rel));
  } catch {
    console.error('dist/ is missing or stale — run `npm run build` first.');
    process.exit(2);
  }
}

const { CATEGORIES } = await importDist('engine/config/categories.js');
const { reviewDueDays } = await importDist('engine/config/currency.js');
const {
  buildInventory, checkVerificationUrls, mergeSnapshots, renderCurrencyReport,
} = await importDist('engine/config/currencyReport.js');
const { fetchPublicText } = await importDist('security/safeFetch.js');

const inventory = buildInventory(CATEGORIES, { reviewWindowDays: reviewDueDays() });

await fs.mkdir(OUT_DIR, { recursive: true });
const snapshotsPath = path.join(OUT_DIR, 'snapshots.json');

let snapshots = {};
try {
  snapshots = JSON.parse(await fs.readFile(snapshotsPath, 'utf-8'));
} catch {
  snapshots = {};
}

let checks = [];
if (FETCH) {
  // Hardened fetcher: public addresses only, redirect cap, size cap, timeout.
  checks = await checkVerificationUrls(inventory.items, snapshots, (url) => fetchPublicText(url));
}

const changed = checks.filter((c) => c.status === 'changed');
const unreachable = checks.filter((c) => c.status === 'unreachable');
const blocked = checks.filter((c) => c.status === 'blocked');

if (UPDATE) {
  if (unreachable.length) {
    console.error(`Refusing to update snapshots — ${unreachable.length} source(s) unreachable:`);
    for (const c of unreachable) console.error(`  ${c.category}/${c.id}: ${c.error}`);
    console.error('Fix access first; a stale hash must not be presented as a fresh capture.');
    process.exit(1);
  }
  const next = mergeSnapshots(snapshots, checks, new Date().toISOString());
  await fs.writeFile(snapshotsPath, `${JSON.stringify(next, null, 2)}\n`);
  console.log(`wrote ${path.relative(REPO_ROOT, snapshotsPath)} (${Object.keys(next).length} snapshots)`);
  for (const c of blocked) console.log(`  NOT CAPTURED  ${c.category}/${c.id}  ${c.error}`);
}

const markdown = renderCurrencyReport({ inventory, checks });
const day = inventory.generatedAt.slice(0, 10);
const reportPath = path.join(OUT_DIR, `report-${day}.md`);
await fs.writeFile(reportPath, markdown);
await fs.writeFile(path.join(OUT_DIR, 'latest.json'), `${JSON.stringify({ inventory, checks }, null, 2)}\n`);

console.log(`\n${inventory.totals.platforms} platforms · verified ${inventory.totals.verified} · review-due ${inventory.totals.reviewDue} · unverified ${inventory.totals.unverified}`);
if (FETCH) {
  console.log(`sources: ${checks.length} checked · changed ${changed.length} · unreachable ${unreachable.length} · blocked ${blocked.length}`);
  for (const c of changed) console.log(`  CHANGED  ${c.category}/${c.id}  ${c.url}`);
  for (const c of unreachable) console.log(`  UNREACHABLE  ${c.category}/${c.id}  ${c.error}`);
  for (const c of blocked) console.log(`  WARNING  ${c.category}/${c.id} blocks automated visits, check it by hand  ${c.error}`);
}
console.log(`wrote ${path.relative(REPO_ROOT, reportPath)}`);
console.log('report-only: no pack file was modified.');

if (FAIL_ON === 'review' && (inventory.totals.reviewDue > 0 || changed.length > 0 || unreachable.length > 0)) {
  console.error('\ncurrency gate: review items present.');
  process.exit(1);
}
