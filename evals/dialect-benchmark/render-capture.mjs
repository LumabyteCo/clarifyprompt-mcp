#!/usr/bin/env node
/**
 * Render a benchmark capture into RESULTS-<roster>.md.
 *
 *   node evals/dialect-benchmark/render-capture.mjs --roster 2026-12
 *
 * Reads the newest raw + grounded result JSONs for that roster, verifies their
 * totals against the per-result rows, and writes RESULTS-<roster>.md. Fails if
 * either condition is missing — a half-capture must not be published as one.
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HERE, 'out');

const argv = process.argv.slice(2);
const argVal = (n) => {
  const eq = argv.find(a => a.startsWith(`--${n}=`));
  if (eq) return eq.slice(n.length + 3);
  const i = argv.indexOf(`--${n}`);
  return i >= 0 ? argv[i + 1] : undefined;
};
const ROSTER = argVal('roster');
if (!ROSTER) { console.error('usage: render-capture.mjs --roster YYYY-MM'); process.exit(2); }

const GRADES = ['current', 'stale', 'mixed', 'unknown', 'none', 'empty', 'error'];

function latest(condition) {
  const files = fs.readdirSync(OUT)
    .filter(f => f.startsWith(`dialect-benchmark-${ROSTER}-${condition}-`) && f.endsWith('.json'))
    .sort();
  return files.length ? path.join(OUT, files[files.length - 1]) : null;
}

function load(file, condition) {
  if (!file) { console.error(`missing ${condition} capture for roster ${ROSTER}`); process.exit(3); }
  const j = JSON.parse(fs.readFileSync(file, 'utf-8'));
  if (j.rosterId !== ROSTER) { console.error(`${file}: rosterId ${j.rosterId} != ${ROSTER}`); process.exit(3); }
  const counts = Object.fromEntries(GRADES.map(g => [g, 0]));
  for (const r of j.results) counts[r.grade] = (counts[r.grade] || 0) + 1;
  for (const g of GRADES) {
    if (counts[g] !== j.summary.total[g]) {
      console.error(`${file}: ${g} total ${j.summary.total[g]} != rows ${counts[g]}`);
      process.exit(3);
    }
  }
  return { file: path.basename(file), json: j, counts };
}

const raw = load(latest('raw'), 'raw');
const grounded = load(latest('grounded'), 'grounded');

function perModel(cap) {
  const m = new Map();
  for (const r of cap.json.results) {
    const row = m.get(r.label) ?? Object.fromEntries(GRADES.map(g => [g, 0]));
    row[r.grade]++;
    m.set(r.label, row);
  }
  return m;
}

function perFact(cap) {
  const m = new Map();
  for (const r of cap.json.results) {
    const row = m.get(r.fact) ?? Object.fromEntries(GRADES.map(g => [g, 0]));
    row[r.grade]++;
    m.set(r.fact, row);
  }
  return m;
}

const rawModels = perModel(raw);
const grModels = perModel(grounded);
const rawFacts = perFact(raw);
const grFacts = perFact(grounded);

const totalCost = (raw.json.costUsd || 0) + (grounded.json.costUsd || 0);
const models = [...rawModels.keys()];
const facts = [...rawFacts.keys()];

const md = `# Dialect-currency benchmark — ${ROSTER}

**Ran:** ${raw.json.ranAt.slice(0, 10)} · **Roster:** \`${ROSTER}\` (${models.length} models) · **Facts:** ${facts.length} · **Calls:** ${raw.json.results.length + grounded.json.results.length} · **Cost:** $${totalCost.toFixed(3)}

Same models, same asks, two conditions:

- **RAW** — the model alone, no help.
- **GROUNDED** — the same asks with the verified platform facts injected (the pack data ClarifyPrompt ships).

Audits: [\`${raw.file}\`](./out/${raw.file}) · [\`${grounded.file}\`](./out/${grounded.file}) · Roster: [\`roster-${ROSTER}.yaml\`](./roster-${ROSTER}.yaml)

## Headline

| Grade | RAW | GROUNDED |
|---|---|---|
| current | ${raw.counts.current} | ${grounded.counts.current} |
| **stale** | **${raw.counts.stale}** | **${grounded.counts.stale}** |
| mixed | ${raw.counts.mixed} | ${grounded.counts.mixed} |
| none | ${raw.counts.none} | ${grounded.counts.none} |
| unknown | ${raw.counts.unknown} | ${grounded.counts.unknown} |
| empty / error | ${raw.counts.empty + raw.counts.error} | ${grounded.counts.empty + grounded.counts.error} |

## Per model

| Model | RAW (c/s/m/n) | GROUNDED (c/s/m/n) |
|---|---|---|
${models.map(m => {
  const r = rawModels.get(m) ?? Object.fromEntries(GRADES.map(g => [g, 0]));
  const g = grModels.get(m) ?? Object.fromEntries(GRADES.map(g => [g, 0]));
  return `| ${m} | ${r.current} / ${r.stale} / ${r.mixed} / ${r.none} | ${g.current} / ${g.stale} / ${g.mixed} / ${g.none} |`;
}).join('\n')}

## Per fact

| Fact | RAW stale | GROUNDED stale | RAW none | GROUNDED none |
|---|---|---|---|---|
${facts.map(f => {
  const r = rawFacts.get(f), g = grFacts.get(f);
  return `| ${f} | ${r.stale} | ${g.stale} | ${r.none} | ${g.none} |`;
}).join('\n')}

## What to read

- \`stale\` is the failure this project exists to fix: confident, fluent, outdated platform facts.
- \`none\` is generic advice with no version evidence — not a win, but not wrong.
- \`unknown\` is an explicit hedge. Zero hedges is itself a finding.
- A model that errors is an availability finding, not a quality result.

## Caveats

- Compiled **answers**, not generated assets: this grades platform knowledge, not output quality.
- One generation per fact; temperature follows the harness. A rerun may move a cell by one grade.
- Roster models and prices were captured on ${raw.json.rosterCapturedAt ?? 'the roster date'}; models rotate independently of vendor docs.

## Reproduce

\`\`\`bash
npm run bench:plan -- --roster ${ROSTER}
npm run bench:dialect -- --roster ${ROSTER}
BENCH_GROUNDED=1 npm run bench:dialect -- --roster ${ROSTER}
node evals/dialect-benchmark/render-capture.mjs --roster ${ROSTER}
\`\`\`
`;

const outFile = path.join(HERE, `RESULTS-${ROSTER}.md`);
fs.writeFileSync(outFile, md);
console.log(`wrote ${path.relative(process.cwd(), outFile)} · RAW ${raw.counts.current}c/${raw.counts.stale}s · GROUNDED ${grounded.counts.current}c/${grounded.counts.stale}s · $${totalCost.toFixed(3)}`);
