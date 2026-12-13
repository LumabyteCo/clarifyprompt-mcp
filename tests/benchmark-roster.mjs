#!/usr/bin/env node

// Versioned dialect-benchmark roster (Phase 4 / P4-3) — deterministic battery.
//
// Locks the properties that make a paid, informative benchmark trustworthy:
//   1. the frozen 2026-10 roster is intact (13 models, one retired control)
//   2. `--dry-run` validates and plans without calling anything or writing files
//   3. a roster is selected by id, `--roster=` form, or explicit path
//   4. bad rosters fail loudly with actionable errors (never run half-validated)
//   5. results are traceable to a roster id (filename + metadata)
//   6. the benchmark cannot block a release: manual-only workflow, no CI coupling
//
// No network, no LLM. Usage: node tests/benchmark-roster.mjs

import { fileURLToPath } from 'node:url';
import * as _path from 'node:path';
import * as path from 'node:path';
import * as os from 'node:os';
import * as fs from 'node:fs/promises';
import * as fss from 'node:fs';
import { spawnSync } from 'node:child_process';
import yaml from 'js-yaml';

const REPO_ROOT = _path.resolve(_path.dirname(fileURLToPath(import.meta.url)), '..');
const BENCH_DIR = path.join(REPO_ROOT, 'evals', 'dialect-benchmark');
const RUN = path.join(BENCH_DIR, 'run.mjs');
const OUT_DIR = path.join(BENCH_DIR, 'out');

const C = { g: s => `\x1b[32m${s}\x1b[0m`, r: s => `\x1b[31m${s}\x1b[0m`, d: s => `\x1b[90m${s}\x1b[0m`, c: s => `\x1b[36m${s}\x1b[0m` };
let failures = 0;
function sep(t) { console.log(`\n${C.c('━━━ ' + t + ' ' + '━'.repeat(Math.max(0, 66 - t.length)))}`); }
function ok(n) { console.log(`  ${C.g('✔')} ${n}`); }
function bad(n, d) { failures++; console.log(`  ${C.r('✖')} ${n}`); if (d) console.log(C.d(`      ${d}`)); }
function kv(k, v) { console.log(`  ${C.d(k + ':')} ${v}`); }
function check(cond, name, detail) { cond ? ok(name) : bad(name, detail); }

function run(args, env = {}) {
  return spawnSync(process.execPath, [RUN, ...args], {
    cwd: REPO_ROOT,
    encoding: 'utf-8',
    env: { ...process.env, ...env },
    timeout: 30_000,
  });
}

// --- A: the frozen roster ----------------------------------------------------

sep('A1. roster 2026-10 is intact and self-describing');
{
  const file = path.join(BENCH_DIR, 'roster-2026-10.yaml');
  const doc = yaml.load(await fs.readFile(file, 'utf-8'));
  kv('id / capturedAt', `${doc.id} / ${doc.capturedAt}`);
  check(doc.id === '2026-10', 'roster id matches its filename');
  check(doc.capturedAt === '2026-10-05', 'capturedAt is the documented date');
  check(typeof doc.source === 'string' && doc.source.length > 0, 'source recorded');
  check(Array.isArray(doc.models) && doc.models.length === 13, '13 models preserved');

  const tags = doc.models.map(m => m.tag);
  check(new Set(tags).size === tags.length, 'no duplicate model tags');
  check(doc.models.every(m => typeof m.inPerM === 'number' && typeof m.outPerM === 'number'), 'prices are numeric');
  check(doc.models.every(m => m.status === 'active' || m.status === 'retired'), 'status is active|retired');
  const retired = doc.models.filter(m => m.status === 'retired');
  check(retired.length === 1, 'exactly one retired control');
  check(retired[0].tag === 'qwen3.5:397b-cloud' && retired[0].retiredAt === '2026-09-25',
    'retired control keeps tag + retirement date');
  check(doc.models.filter(m => m.status === 'active').length === 12, '12 answering models');

  // The newer capture must be as strict as the frozen one.
  const dec = yaml.load(await fs.readFile(path.join(BENCH_DIR, 'roster-2026-12.yaml'), 'utf-8'));
  kv('2026-12', `${dec.id} / ${dec.capturedAt} / ${dec.models.length} models`);
  check(dec.id === '2026-12' && dec.capturedAt === '2026-12-13', '2026-12 roster is self-describing');
  check(dec.models.length === 12, '2026-12 carries 12 models');
  check(dec.models.every(m => m.status === 'active'), '2026-12 has no retired entries');
  check(new Set(dec.models.map(m => m.tag)).size === dec.models.length, '2026-12 tags are unique');
  check(dec.models.every(m => typeof m.inPerM === 'number' && typeof m.outPerM === 'number'), '2026-12 prices numeric');
}

// --- B: planner --------------------------------------------------------------

sep('B1. dry run validates and writes nothing');
{
  const before = fss.existsSync(OUT_DIR) ? fss.readdirSync(OUT_DIR).length : 0;
  const r = run(['--dry-run']);
  kv('exit', r.status);
  check(r.status === 0, 'dry run exits 0', (r.stderr || '').slice(0, 200));
  const out = r.stdout;
  check(/roster: 2026-12/.test(out), 'defaults to the latest roster (2026-12)');
  check(/models: 12/.test(out), 'plans all 12 models');
  check(/facts: 11/.test(out), 'loads 11 facts');
  check(/calls: 132/.test(out), 'computes the call matrix');
  check(/nothing was called, nothing was written/.test(out), 'states that nothing ran');
  const after = fss.existsSync(OUT_DIR) ? fss.readdirSync(OUT_DIR).length : 0;
  check(before === after, 'out/ file count unchanged');
}

sep('B2. roster selection by id and by flag form');
{
  for (const args of [['--dry-run', '--roster', '2026-10'], ['--dry-run', '--roster=2026-10']]) {
    const r = run(args);
    check(r.status === 0 && /roster: 2026-10/.test(r.stdout), `selects 2026-10 via ${args.slice(1).join(' ')}`, (r.stderr || '').slice(0, 160));
  }
  const oct = run(['--dry-run', '--roster', '2026-10']);
  check(/models: 13/.test(oct.stdout) && /RETIRED/.test(oct.stdout) && /calls: 143/.test(oct.stdout),
    '2026-10 still plans 13 models including the retired control', (oct.stderr || '').slice(0, 160));
  const unknown = run(['--dry-run', '--roster', '1999-01']);
  kv('unknown roster exit', unknown.status);
  check(unknown.status === 2, 'unknown roster exits 2');
  check(/unknown roster '1999-01'/.test(unknown.stderr), 'names the bad roster');
  check(/2026-10/.test(unknown.stderr), 'lists available rosters');
}

sep('B3. model subset stays inside the chosen roster');
{
  const r = run(['--dry-run'], { BENCH_MODELS: 'glm-5.4,kimi-k3' });
  check(r.status === 0 && /models: 2/.test(r.stdout), 'BENCH_MODELS narrows the run', (r.stderr || '').slice(0, 160));
  const none = run(['--dry-run'], { BENCH_MODELS: 'not-a-model:cloud' });
  check(none.status === 2 && /no models selected/.test(none.stderr), 'empty selection fails loudly');
}

// --- C: bad rosters never run ------------------------------------------------

sep('C1. schema validation refuses broken rosters');
{
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'roster-test-'));
  const write = async (name, doc) => {
    const p = path.join(dir, name);
    await fs.writeFile(p, typeof doc === 'string' ? doc : yaml.dump(doc));
    return p;
  };
  const base = {
    id: '2026-12', capturedAt: '2026-12-13', source: 'test',
    models: [{ tag: 'fake:cloud', label: 'Fake', inPerM: 0.1, outPerM: 0.2, status: 'active', note: 'fixture' }],
  };

  const good = await write('roster-2026-12.yaml', base);
  const goodRun = run(['--dry-run', '--roster', good]);
  kv('valid temp roster exit', goodRun.status);
  check(goodRun.status === 0 && /roster: 2026-12/.test(goodRun.stdout), 'explicit path loads a valid roster', (goodRun.stderr || '').slice(0, 160));

  const cases = [
    ['missing tag', { ...base, models: [{ ...base.models[0], tag: undefined }] }, /tag is required/],
    ['duplicate tag', { ...base, models: [base.models[0], { ...base.models[0], label: 'Again' }] }, /duplicate tag/],
    ['bad status', { ...base, models: [{ ...base.models[0], status: 'deprecated' }] }, /status must be active\|retired/],
    ['retired without date', { ...base, models: [{ ...base.models[0], status: 'retired' }] }, /retiredAt must be YYYY-MM-DD/],
    ['bad capturedAt', { ...base, capturedAt: 'yesterday' }, /capturedAt must be YYYY-MM-DD/],
    ['id/filename mismatch', { ...base, id: '2026-11' }, /does not match filename/],
    ['negative price', { ...base, models: [{ ...base.models[0], inPerM: -1 }] }, /inPerM must be a non-negative number/],
  ];

  for (const [name, doc, re] of cases) {
    const p = await write(`roster-2026-12.yaml`, doc);
    const r = run(['--dry-run', '--roster', p]);
    check(r.status === 2 && re.test(r.stderr), `refuses: ${name}`, (r.stderr || '').slice(0, 160));
  }

  const brokenYaml = await write('roster-2026-12.yaml', 'id: [unclosed');
  const brokenRun = run(['--dry-run', '--roster', brokenYaml]);
  check(brokenRun.status === 2 && /read or parse failed/.test(brokenRun.stderr), 'refuses invalid YAML');

  await fs.rm(dir, { recursive: true, force: true });
}

// --- D: traceability + no release coupling ----------------------------------

sep('D1. results are traceable to a roster');
{
  const src = await fs.readFile(RUN, 'utf-8');
  check(/dialect-benchmark-\$\{roster\.id\}-\$\{GROUNDED/.test(src), 'output filename carries the roster id');
  for (const field of ['rosterId', 'rosterFile', 'rosterCapturedAt', 'rosterSource']) {
    check(src.includes(`${field}:`), `result metadata records ${field}`);
  }
  check(/status: m\.status/.test(src), 'per-model status recorded in results');
}

sep('D2. informative only — no release coupling');
{
  const ci = await fs.readFile(path.join(REPO_ROOT, '.github', 'workflows', 'ci.yml'), 'utf-8');
  const evalsWf = await fs.readFile(path.join(REPO_ROOT, '.github', 'workflows', 'evals.yml'), 'utf-8');
  check(!/dialect-benchmark|bench:dialect/.test(ci), 'CI workflow does not run the benchmark');
  check(!/dialect-benchmark|bench:dialect/.test(evalsWf), 'eval workflow does not run the benchmark');

  const benchWf = await fs.readFile(path.join(REPO_ROOT, '.github', 'workflows', 'dialect-benchmark.yml'), 'utf-8');
  const parsed = yaml.load(benchWf);
  check(!!parsed.jobs?.run, 'manual workflow parses');
  check(parsed.on?.workflow_dispatch !== undefined, 'triggered by workflow_dispatch only');
  check(parsed.on?.schedule === undefined, 'never scheduled');
  check(!/npm publish|publish job|needs:.*publish/.test(benchWf), 'cannot block publishing');
}

console.log(`\n${failures === 0 ? C.g('✔ benchmark roster battery passed') : C.r(`✖ ${failures} check(s) failed`)}\n`);
process.exit(failures === 0 ? 0 : 1);
