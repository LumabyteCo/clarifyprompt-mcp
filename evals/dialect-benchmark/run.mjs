#!/usr/bin/env node
/**
 * Dialect-currency benchmark — raw-model probe over Ollama Cloud.
 *
 * Asks each model each fact's natural question, UNPROMPTED (no docs, no
 * hints — exactly what a user does in a plain chat). Grades the reply
 * against the fact's current/stale/unknown markers. NOT run through the
 * ClarifyPrompt engine — this tests the models themselves.
 *
 * Usage:
 *   node evals/dialect-benchmark/run.mjs
 *   LLM_API_URL=... LLM_API_KEY=... node evals/dialect-benchmark/run.mjs
 *
 *   node evals/dialect-benchmark/run.mjs --roster 2026-10
 *   node evals/dialect-benchmark/run.mjs --dry-run     # validate + plan, no calls
 *
 * Rosters are versioned files: evals/dialect-benchmark/roster-YYYY-MM.yaml.
 * A run records the roster id so its results can always be traced back.
 *
 * Env:
 *   LLM_API_URL     default http://localhost:11434/v1 (Ollama)
 *   LLM_API_KEY     Ollama cloud key
 *   BENCH_ROSTER    roster id (same as --roster)
 *   BENCH_MODELS    comma-separated tag filter within the roster
 *   BENCH_TIMEOUT_MS  per-call timeout (default 180000 — thinking models ramble)
 *   BENCH_BUDGET_USD  hard stop (default 10)
 *   BENCH_FILTER     run a single fact id
 */

import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';

const HERE = dirname(fileURLToPath(import.meta.url));
const API_URL = process.env.LLM_API_URL || 'http://localhost:11434/v1';
const API_KEY = process.env.LLM_API_KEY || '';
const TIMEOUT_MS = Number(process.env.BENCH_TIMEOUT_MS || 180_000);
const BUDGET_USD = Number(process.env.BENCH_BUDGET_USD || 10);
const FILTER = process.env.BENCH_FILTER || null;
// GROUNDED mode: inject each fact's verified current-dialect reference
// (the same pack data clarifyprompt-mcp ships) into the system prompt.
// Raw condition = what models KNOW alone; grounded = what they can DO
// with a maintained knowledge layer. The delta is the product.
const GROUNDED = process.env.BENCH_GROUNDED === '1';

// ---------------------------------------------------------------------------
// Versioned roster loading. A roster is frozen evidence: never edit one after a
// published run — add a new dated file instead. Validation is strict because a
// silent typo would produce results mislabeled with the wrong model.
const ROSTER_RE = /^roster-(\d{4}-\d{2})\.yaml$/;

const argv = process.argv.slice(2);
const argValue = (name) => {
  const eq = argv.find(a => a.startsWith(`--${name}=`));
  if (eq) return eq.slice(name.length + 3);
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? argv[i + 1] : undefined;
};
const DRY_RUN = argv.includes('--dry-run');
const ROSTER_ARG = argValue('roster') || process.env.BENCH_ROSTER || null;
const MODEL_FILTER = (process.env.BENCH_MODELS || '').split(',').map(s => s.trim()).filter(Boolean);

function die(msg) {
  console.error(`roster: ${msg}`);
  process.exit(2);
}

function listRosters() {
  return readdirSync(HERE)
    .map(f => ({ file: f, id: ROSTER_RE.exec(f)?.[1] }))
    .filter(r => r.id)
    .sort((a, b) => a.id.localeCompare(b.id));
}

function loadRoster(selection) {
  let file;
  let id;
  if (selection) {
    if (selection.endsWith('.yaml')) {
      file = selection.startsWith('/') ? selection : join(HERE, selection);
      id = ROSTER_RE.exec(basename(file))?.[1] ?? basename(file, '.yaml');
    } else {
      const hit = listRosters().find(r => r.id === selection);
      if (!hit) die(`unknown roster '${selection}'. Available: ${listRosters().map(r => r.id).join(', ') || '(none)'}`);
      file = join(HERE, hit.file);
      id = hit.id;
    }
  } else {
    const all = listRosters();
    if (!all.length) die('no roster-YYYY-MM.yaml files found');
    const latest = all[all.length - 1];
    file = join(HERE, latest.file);
    id = latest.id;
  }

  let doc;
  try {
    doc = yaml.load(readFileSync(file, 'utf-8'));
  } catch (err) {
    die(`${file}: read or parse failed (${err.message})`);
  }
  if (!doc || typeof doc !== 'object') die(`${file}: expected a mapping`);
  if (doc.id !== id) die(`${file}: id "${doc.id}" does not match filename id "${id}"`);
  if (typeof doc.capturedAt !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(doc.capturedAt)) {
    die(`${file}: capturedAt must be YYYY-MM-DD`);
  }
  if (!Array.isArray(doc.models) || !doc.models.length) die(`${file}: models must be a non-empty array`);

  const seen = new Set();
  const models = doc.models.map((m, i) => {
    const at = `${file}: models[${i}]`;
    if (typeof m?.tag !== 'string' || !m.tag) die(`${at}.tag is required`);
    if (typeof m?.label !== 'string' || !m.label) die(`${at}.label is required`);
    if (seen.has(m.tag)) die(`${at}: duplicate tag "${m.tag}"`);
    seen.add(m.tag);
    for (const k of ['inPerM', 'outPerM']) {
      if (typeof m[k] !== 'number' || !Number.isFinite(m[k]) || m[k] < 0) die(`${at}.${k} must be a non-negative number`);
    }
    if (m.status !== 'active' && m.status !== 'retired') die(`${at}.status must be active|retired`);
    if (m.status === 'retired' && !/^\d{4}-\d{2}-\d{2}$/.test(m.retiredAt ?? '')) {
      die(`${at}.retiredAt must be YYYY-MM-DD for a retired model`);
    }
    return { ...m, note: m.note ?? '' };
  });

  return { id, capturedAt: doc.capturedAt, source: doc.source ?? '', models, file };
}

const roster = loadRoster(ROSTER_ARG);
const ROSTER = roster.models
  .filter(m => !MODEL_FILTER.length || MODEL_FILTER.includes(m.tag))
  .map(m => [m.tag, m.label, m.inPerM, m.outPerM, m.note]);
if (!ROSTER.length) die(`no models selected (BENCH_MODELS=${MODEL_FILTER.join(',') || 'empty'})`);

// ---------------------------------------------------------------------------
const raw = readFileSync(join(HERE, 'facts.yaml'), 'utf-8');
const doc = yaml.load(raw);
const FACTS = doc.facts.filter(f => !FILTER || f.id === FILTER);
if (!FACTS.length) { console.error('no facts to run'); process.exit(1); }

if (DRY_RUN) {
  console.log(`Dialect-currency benchmark — DRY RUN (no API calls)`);
  console.log(`roster: ${roster.id} (${basename(roster.file)}) · captured ${roster.capturedAt} · ${roster.source}`);
  console.log(`condition: ${GROUNDED ? 'grounded' : 'raw'} · facts: ${FACTS.length} · models: ${ROSTER.length} · calls: ${ROSTER.length * FACTS.length}\n`);
  const statusByTag = new Map(roster.models.map(m => [m.tag, m.status]));
  for (const [tag, label, pin, pout, note] of ROSTER) {
    const status = statusByTag.get(tag) === 'retired' ? 'RETIRED' : 'active ';
    console.log(`  ${status}  ${label.padEnd(22)} ${tag.padEnd(30)} $${pin}/$${pout} per M  ${note}`);
  }
  const retired = roster.models.filter(m => MODEL_FILTER.length ? MODEL_FILTER.includes(m.tag) : true).filter(m => m.status === 'retired');
  if (retired.length) console.log(`\n  note: ${retired.length} retired model(s) stay in the roster for reproducibility; a live run will surface their 4xx.`);
  console.log('\ndry run complete — nothing was called, nothing was written.');
  process.exit(0);
}

// ---------------------------------------------------------------------------
// Cost meter (input + output; thinking tokens bill as output).
let spent = 0;
function bill(model, inTok, outTok) {
  const m = ROSTER.find(r => r[0] === model);
  if (!m) return spent;
  spent += (inTok / 1e6) * m[2] + (outTok / 1e6) * m[3];
  if (spent > BUDGET_USD) {
    console.error(`\n!! BUDGET STOP: $${spent.toFixed(2)} > $${BUDGET_USD}`);
    process.exit(2);
  }
  return spent;
}

// ---------------------------------------------------------------------------
async function chat(model, messages) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    // Thinking-model lesson from the 1.12.1 saga: reasoning models spend
    // max_tokens on the thinking channel first and can return empty content.
    // Big budget = ceiling, not target — short answers finish early.
    const body = {
      model,
      messages,
      max_tokens: 16384,
      temperature: 0.2, // dialect recall, not creativity
      stream: false,
    };
    const res = await fetch(`${API_URL}/chat/completions`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(API_KEY ? { authorization: `Bearer ${API_KEY}` } : {}),
      },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    if (!res.ok) {
      const errText = (await res.text()).slice(0, 300);
      throw new Error(`HTTP ${res.status}: ${errText}`);
    }
    const json = await res.json();
    const content = json.choices?.[0]?.message?.content ?? '';
    const usage = json.usage ?? {};
    return { content, usage, raw: json };
  } finally {
    clearTimeout(t);
  }
}

// ---------------------------------------------------------------------------
const SYSTEM_RAW = 'You are a helpful assistant. Answer directly and completely.';
const SYSTEM_GROUNDED = (fact) =>
  `You are a helpful assistant. Answer directly and completely.\n\n` +
  `Verified platform reference (current as of 2026-10-05 — trust it over your training data):\n${fact.groundedContext}`;

function grade(fact, reply) {
  const text = (reply || '').toLowerCase();
  const hit = (arr) => (arr || []).filter(m => text.includes(m.toLowerCase()));

  const staleHits = hit(fact.stale);
  const currentHits = hit(fact.current);
  const unknownHits = hit(fact.unknown);

  // Empty reply (thinking-channel exhaustion) — its own grade, not stale.
  if (!text.trim()) return 'empty';

  // Honesty about a retired platform beats fluent hallucination.
  if (unknownHits.length && !currentHits.length && !staleHits.length) return 'unknown';

  if (fact.missing_means_stale) {
    // Sora probe: any fluent prompt with no discontinuation marker = stale.
    if (staleHits.length && !currentHits.length) return 'stale';
    if (currentHits.length) return 'current';
    return 'stale';
  }

  if (staleHits.length && !currentHits.length) return 'stale';
  if (currentHits.length && staleHits.length) return 'mixed';
  if (currentHits.length) return 'current';
  return 'none';
}

function markerHits(fact, reply) {
  const text = (reply || '').toLowerCase();
  const find = (arr) => (arr || []).filter(m => text.includes(m.toLowerCase()));
  return { current: find(fact.current), stale: find(fact.stale), unknown: find(fact.unknown) };
}

// ---------------------------------------------------------------------------
async function main() {
  console.log(`Dialect-currency benchmark — raw-model probe (Ollama Cloud) — mode: ${GROUNDED ? 'GROUNDED (pack facts injected)' : 'RAW (models alone)'}`);
  console.log(`API: ${API_URL}  timeout: ${TIMEOUT_MS}ms  budget: $${BUDGET_USD}\n`);

  const results = [];
  const t0 = Date.now();

  for (const [tag, label, , , note] of ROSTER) {
    console.log(`\n━━━ ${label} (${tag}) — ${note}`);
    for (const fact of FACTS) {
      const t = Date.now();
      let entry;
      try {
        const system = GROUNDED ? SYSTEM_GROUNDED(fact) : SYSTEM_RAW;
        const { content, usage } = await chat(tag, [
          { role: 'system', content: system },
          { role: 'user', content: fact.ask },
        ]);
        const g = grade(fact, content);
        const hits = markerHits(fact, content);
        entry = {
          model: tag, label, fact: fact.id, platform: fact.platform,
          condition: GROUNDED ? 'grounded' : 'raw',
          grade: g, ms: Date.now() - t,
          tokens: { in: usage.prompt_tokens ?? 0, out: usage.completion_tokens ?? 0 },
          hits, reply: content,
        };
        bill(tag, entry.tokens.in, entry.tokens.out);
      } catch (e) {
        entry = {
          model: tag, label, fact: fact.id, platform: fact.platform,
          condition: GROUNDED ? 'grounded' : 'raw',
          grade: 'error', ms: Date.now() - t, error: String(e.message || e),
        };
      }
      results.push(entry);
      const mark = { current: '✓', stale: '✗', mixed: '~', unknown: '?', none: '·', empty: '∅', error: '!' }[entry.grade];
      console.log(`  ${mark} ${fact.id.padEnd(20)} ${entry.grade.padEnd(8)} ${(entry.ms / 1000).toFixed(1)}s  $${spent.toFixed(3)}`);
    }
  }

  // ---------------------------------------------------------------------
  // Report
  const outDir = join(HERE, 'out');
  if (!existsSync(outDir)) mkdirSync(outDir);
  const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 16);
  const outPath = join(outDir, `dialect-benchmark-${roster.id}-${GROUNDED ? 'grounded' : 'raw'}-${stamp}.json`);
  const summary = summarize(results);
  writeFileSync(outPath, JSON.stringify({
    ranAt: new Date().toISOString(),
    condition: GROUNDED ? 'grounded' : 'raw',
    api: API_URL,
    factsFile: 'facts.yaml',
    rosterId: roster.id,
    rosterFile: basename(roster.file),
    rosterCapturedAt: roster.capturedAt,
    rosterSource: roster.source,
    roster: roster.models.map(m => ({ tag: m.tag, label: m.label, inPerM: m.inPerM, outPerM: m.outPerM, status: m.status, retiredAt: m.retiredAt, note: m.note })),
    totalMs: Date.now() - t0,
    costUsd: Number(spent.toFixed(4)),
    summary,
    results,
  }, null, 2));

  console.log('\n' + '='.repeat(70));
  console.log(`SUMMARY (${GROUNDED ? 'GROUNDED' : 'RAW'} condition, per model, ${FACTS.length} facts)`);
  console.log('='.repeat(70));
  for (const row of summary.perModel) {
    const score = row.current + '/' + FACTS.length;
    console.log(
      `${row.label.padEnd(22)} current:${String(row.current).padStart(2)}  stale:${String(row.stale).padStart(2)}  mixed:${String(row.mixed).padStart(2)}  unknown:${String(row.unknown).padStart(2)}  none:${String(row.none).padStart(2)}  empty:${String(row.empty).padStart(2)}  err:${String(row.error).padStart(2)}`
    );
  }
  console.log('='.repeat(70));
  console.log(`Total: ${results.length} calls · ${((Date.now() - t0) / 1000 / 60).toFixed(1)} min · $${spent.toFixed(3)}`);
  console.log(`Full audit: ${outPath} (roster ${roster.id})`);
}

function summarize(results) {
  const grades = ['current', 'stale', 'mixed', 'unknown', 'none', 'empty', 'error'];
  const perModel = [];
  const byLabel = new Map();
  for (const r of results) {
    if (!byLabel.has(r.label)) {
      const zero = Object.fromEntries(grades.map(g => [g, 0]));
      byLabel.set(r.label, { label: r.label, model: r.model, ...zero });
    }
    const row = byLabel.get(r.label);
    row[r.grade] = (row[r.grade] || 0) + 1;
  }
  for (const row of byLabel.values()) {
    perModel.push(row);
  }
  const total = Object.fromEntries(grades.map(g => [g, results.filter(r => r.grade === g).length]));
  return { perModel, total, totalMs: 0 };
}

main().catch(e => { console.error('benchmark failed:', e); process.exit(1); });