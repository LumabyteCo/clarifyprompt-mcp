#!/usr/bin/env node

// Currency review automation (Phase 4 / P4-1) — deterministic battery.
//
// Locks the properties that make report-only automation safe:
//   1. inventory classification matches the runtime currency policy
//   2. source-change detection distinguishes unchanged / changed / new /
//      blocked / unreachable, dedupes shared URLs, and never throws
//   3. a snapshot update skips failed fetches (no fake "fresh capture")
//   4. the report renders every actionable section, including the policy
//   5. the CLI writes reports OUTSIDE the packs and never modifies a pack file
//   6. the review gate is opt-in and honoured
//
// No network, no LLM. Run `npm run build` first.
//
// Usage: node tests/currency-report.mjs

import { fileURLToPath } from 'node:url';
import * as _path from 'node:path';
import * as path from 'node:path';
import * as os from 'node:os';
import * as fs from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';

const REPO_ROOT = _path.resolve(_path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = `${REPO_ROOT}/dist`;

const C = { g: s => `\x1b[32m${s}\x1b[0m`, r: s => `\x1b[31m${s}\x1b[0m`, d: s => `\x1b[90m${s}\x1b[0m`, c: s => `\x1b[36m${s}\x1b[0m` };
let failures = 0;
function sep(t) { console.log(`\n${C.c('━━━ ' + t + ' ' + '━'.repeat(Math.max(0, 66 - t.length)))}`); }
function ok(n) { console.log(`  ${C.g('✔')} ${n}`); }
function bad(n, d) { failures++; console.log(`  ${C.r('✖')} ${n}`); if (d) console.log(C.d(`      ${d}`)); }
function kv(k, v) { console.log(`  ${C.d(k + ':')} ${v}`); }
function check(cond, name, detail) { cond ? ok(name) : bad(name, detail); }

const {
  buildInventory, normalizeForHash, hashText, snapshotKey,
  checkVerificationUrls, mergeSnapshots, renderCurrencyReport,
} = await import(`${DIST}/engine/config/currencyReport.js`);

const NOW = Date.parse('2026-12-13T00:00:00Z');

const CATEGORIES = [
  {
    id: 'image', label: 'Image', description: '', defaultMode: 'detailed', hasPlatforms: true,
    platforms: [
      { id: 'fresh', label: 'Fresh', description: '', verifiedAt: '2026-12-01', sourceUrl: 'https://docs.example.com/a' },
      { id: 'old', label: 'Old', description: '', verifiedAt: '2025-01-01', source: 'old.example.com' },
      { id: 'none', label: 'None', description: '' },
    ],
  },
  {
    id: 'chat', label: 'Chat', description: '', defaultMode: 'detailed', hasPlatforms: true,
    platforms: [
      { id: 'shared', label: 'Shared', description: '', verifiedAt: '2026-11-01', sourceUrl: 'https://docs.example.com/a' },
    ],
  },
];

// --- A: inventory ------------------------------------------------------------

sep('A1. inventory classification matches the runtime policy');
{
  const inv = buildInventory(CATEGORIES, { now: NOW, reviewWindowDays: 180 });
  kv('totals', JSON.stringify(inv.totals));
  check(inv.totals.platforms === 4, 'counts every platform');
  check(inv.totals.verified === 2, 'fresh + shared are verified');
  check(inv.totals.reviewDue === 1, 'old entry is review-due');
  check(inv.totals.unverified === 1, 'no date → unverified');
  check(inv.totals.withSourceUrl === 2, 'counts fetchable URLs');

  const old = inv.items.find(i => i.id === 'old');
  check(old.reviewDue === true && old.ageDays > 180, 'age drives review-due');
  const none = inv.items.find(i => i.id === 'none');
  check(none.verifiedAt === undefined, 'unverified keeps no invented date');
  check(none.reviewDue === false, 'unverified is not review-due');
  check(inv.missingSourceUrl.length === 2, 'lists entries without a fetchable URL');

  const ids = inv.items.map(i => `${i.category}/${i.id}`);
  const sorted = [...ids].sort((a, b) => a.localeCompare(b));
  check(JSON.stringify(ids) === JSON.stringify(sorted), 'stable category/id ordering');
  check(inv.byCategory.image.platforms === 3 && inv.byCategory.image.unverified === 1, 'per-category buckets');
}

sep('A2. review window is honoured');
{
  const wide = buildInventory(CATEGORIES, { now: NOW, reviewWindowDays: 10_000 });
  check(wide.totals.reviewDue === 0, 'a wide window clears review-due');
  const narrow = buildInventory(CATEGORIES, { now: NOW, reviewWindowDays: 1 });
  check(narrow.totals.reviewDue === 3, 'a narrow window flags every dated entry');
}

// --- B: hashing / snapshots / checks ----------------------------------------

sep('B1. normalization ignores markup noise but sees content');
{
  const a = '<html><script>var x=1</script><style>.a{}</style><h1>Hello</h1><p>World</p></html>';
  const b = '<div>hello</div>\n\n<p>world</p><script>other()</script>';
  const c = '<h1>Hello</h1><p>Mars</p>';
  check(normalizeForHash(a) === normalizeForHash(b), 'markup/script/style churn normalizes away');
  check(hashText(a) === hashText(b), 'equivalent pages hash identically');
  check(hashText(a) !== hashText(c), 'content change changes the hash');
  check(!normalizeForHash(a).includes('<'), 'no tags survive');
}

sep('B2. URL checks classify without throwing');
{
  const inv = buildInventory(CATEGORIES, { now: NOW, reviewWindowDays: 180 });
  const snapshots = {
    [snapshotKey({ category: 'image', id: 'fresh' })]: { url: 'https://docs.example.com/a', sha256: hashText('<p>same</p>'), capturedAt: '2026-12-01' },
    [snapshotKey({ category: 'chat', id: 'shared' })]: { url: 'https://docs.example.com/a', sha256: 'deadbeef', capturedAt: '2026-12-01' },
  };

  let calls = 0;
  const fetchText = async (url) => {
    calls++;
    if (url.includes('broken')) throw new Error('offline');
    return '<p>same</p>';
  };

  const checks = await checkVerificationUrls(inv.items, snapshots, fetchText);
  kv('fetches', calls);
  check(calls === 1, 'shared URL fetched once, not once per platform');
  check(checks.length === 2, 'only entries with sourceUrl are checked');

  const fresh = checks.find(c => c.id === 'fresh');
  const shared = checks.find(c => c.id === 'shared');
  check(fresh.status === 'unchanged', 'matching hash → unchanged');
  check(shared.status === 'changed', 'different hash → changed');

  const missing = await checkVerificationUrls(
    [{ category: 'x', id: 'y', label: 'Y', status: 'verified', reviewDue: false, sourceUrl: 'https://broken.example' }],
    {}, async () => { throw new Error('offline'); },
  );
  check(missing[0].status === 'unreachable', 'fetch failure → unreachable (no throw)');
  check(/offline/.test(missing[0].error), 'failure reason preserved');

  const failing = (status) => checkVerificationUrls(
    [{ category: 'x', id: 'y', label: 'Y', status: 'verified', reviewDue: false, sourceUrl: 'https://refuses.example' }],
    {}, async () => { throw Object.assign(new Error(`HTTP ${status}`), { status }); },
  );
  for (const status of [401, 403, 429, 451]) {
    check((await failing(status))[0].status === 'blocked', `HTTP ${status} → blocked`);
  }
  for (const status of [404, 410, 500, 503]) {
    check((await failing(status))[0].status === 'unreachable', `HTTP ${status} → unreachable`);
  }

  const brandNew = await checkVerificationUrls(
    [{ category: 'x', id: 'z', label: 'Z', status: 'verified', reviewDue: false, sourceUrl: 'https://new.example' }],
    {}, async () => '<p>new</p>',
  );
  check(brandNew[0].status === 'new', 'no snapshot → new');
}

sep('B3. snapshot merge never invents a capture');
{
  const checks = [
    { category: 'a', id: 'ok', label: 'A', url: 'https://a', status: 'changed', currentSha: 'aaa' },
    { category: 'a', id: 'down', label: 'B', url: 'https://b', status: 'unreachable', error: 'offline' },
  ];
  const next = mergeSnapshots({}, checks, '2026-12-13T00:00:00Z');
  check(next['a/ok']?.sha256 === 'aaa', 'successful check captured');
  check(next['a/down'] === undefined, 'unreachable check is not captured');

  const kept = { 'a/wall': { url: 'https://c', sha256: 'old', capturedAt: '2026-01-01T00:00:00Z' } };
  const merged = mergeSnapshots(kept, [
    ...checks.slice(0, 1),
    { category: 'a', id: 'wall', label: 'C', url: 'https://c', status: 'blocked', previousSha: 'old', error: 'HTTP 403' },
  ], '2026-12-13T00:00:00Z');
  check(JSON.stringify(merged['a/wall']) === JSON.stringify(kept['a/wall']), 'blocked source keeps its old hash and old date');
}

// --- C: report ---------------------------------------------------------------

sep('C1. report renders actionable sections and the policy');
{
  const inv = buildInventory(CATEGORIES, { now: NOW, reviewWindowDays: 180 });
  const checks = [
    { category: 'image', id: 'fresh', label: 'Fresh', url: 'https://docs.example.com/a', status: 'changed', previousSha: '111111111111', currentSha: '222222222222' },
    { category: 'image', id: 'wall', label: 'Wall', url: 'https://docs.example.com/w', status: 'blocked', error: 'HTTP 403' },
  ];
  const md = renderCurrencyReport({ inventory: inv, checks });
  for (const heading of ['## Review due', '## Source changed since last capture', '## Source unreachable', '## Source blocks automated visits (1)', '## Unverified', '## No verification URL', '## Per category', '## Policy']) {
    check(md.includes(heading), `section present: ${heading}`);
  }
  check(md.includes('report-only'), 'states that it is report-only');
  check(md.includes('No pack file was modified'), 'states packs are untouched');
  check(md.includes('not** that the fact is wrong'), 'review-due semantics stated');
  check(md.includes('222222222222'), 'new hash shown');
  check(md.includes('image/fresh'), 'per-platform row shown');
  check(/Source unreachable \(0\)/.test(md) && md.includes('image/wall'), 'blocked source is listed, not counted as unreachable');
}

// --- D: CLI — report-only + gate --------------------------------------------

sep('D1. CLI writes outside packs and never touches them');
{
  const packsDir = path.join(REPO_ROOT, 'packs');
  const listPacks = async () => {
    const out = [];
    for (const dir of [packsDir, path.join(packsDir, 'platforms')]) {
      for (const f of (await fs.readdir(dir)).filter(f => f.endsWith('.yaml') || f.endsWith('.md'))) {
        const p = path.join(dir, f);
        out.push(`${path.relative(REPO_ROOT, p)}:${createHash('sha256').update(await fs.readFile(p)).digest('hex')}`);
      }
    }
    return out.sort().join('\n');
  };

  const before = await listPacks();
  const outDir = await fs.mkdtemp(path.join(os.tmpdir(), 'currency-out-'));
  const run = spawnSync(process.execPath, ['scripts/currency-report.mjs', '--out', outDir], { cwd: REPO_ROOT, encoding: 'utf-8' });
  kv('exit', run.status);
  check(run.status === 0, 'inventory run exits 0', (run.stderr || '').slice(0, 200));

  const files = await fs.readdir(outDir);
  check(files.some(f => /^report-\d{4}-\d{2}-\d{2}\.md$/.test(f)), 'dated report written');
  check(files.includes('latest.json'), 'latest.json written');
  const md = await fs.readFile(path.join(outDir, files.find(f => f.startsWith('report-'))), 'utf-8');
  check(md.toLowerCase().includes('no pack file was modified'), 'report carries the report-only statement');

  const after = await listPacks();
  check(before === after, 'every pack file byte-identical after the run');

  const latest = JSON.parse(await fs.readFile(path.join(outDir, 'latest.json'), 'utf-8'));
  check(latest.inventory.totals.platforms >= 60, 'inventory covers the real pack set');
  await fs.rm(outDir, { recursive: true, force: true });
}

sep('D2. the review gate is opt-in and honoured');
{
  const outDir = await fs.mkdtemp(path.join(os.tmpdir(), 'currency-gate-'));
  const base = { cwd: REPO_ROOT, encoding: 'utf-8' };

  const pass = spawnSync(process.execPath, ['scripts/currency-report.mjs', '--out', outDir, '--fail-on=review'], base);
  check(pass.status === 0, 'gate passes when nothing is due');

  // A 1-day window makes every dated entry review-due, deterministically.
  const due = spawnSync(process.execPath, ['scripts/currency-report.mjs', '--out', outDir, '--fail-on=review'], {
    ...base, env: { ...process.env, CLARIFYPROMPT_REVIEW_DUE_DAYS: '1' },
  });
  kv('exit with due items', due.status);
  check(due.status === 1, 'gate fails when review items exist');
  check(/review items present/.test(due.stderr), 'gate explains why');

  const badFlag = spawnSync(process.execPath, ['scripts/currency-report.mjs', '--out', outDir, '--fail-on=whatever'], base);
  check(badFlag.status === 2, 'unknown --fail-on value is rejected');

  const noFetch = spawnSync(process.execPath, ['scripts/currency-report.mjs', '--out', outDir, '--update-snapshots'], base);
  check(noFetch.status === 2, '--update-snapshots without --fetch is rejected');

  await fs.rm(outDir, { recursive: true, force: true });
}

console.log(`\n${failures === 0 ? C.g('✔ currency review battery passed') : C.r(`✖ ${failures} check(s) failed`)}\n`);
process.exit(failures === 0 ? 0 : 1);
