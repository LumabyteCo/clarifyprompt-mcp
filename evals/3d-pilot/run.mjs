#!/usr/bin/env node

// Phase 2 pilot — does `3d-generation` earn its place as a category, or is
// `image + task: 3d-asset` good enough?
//
// Arms (same model, same raw prompts, same task profile):
//   A  category=image          + task=3d-asset   (platform id intentionally not
//      resolvable in `image`, so no 2D dialect is injected — isolates the
//      category-vs-task variable instead of strawmanning Midjourney flags)
//   B  category=3d-generation  + task=3d-asset   + platform=meshy
//   C  category=3d-generation  + task=3d-asset   + platform=tripo
//
// Scoring is deterministic: each case embeds real constraints in the raw
// prompt, and the compiled prompt must preserve/sharpen them. Raster-only
// vocabulary is penalised. A platform-vocabulary count is reported as a
// diagnostic, not scored.
//
// Decision rule (recorded in RESULTS.md, decided by a human):
//   KEEP the category only if mean(B) ≥ mean(A) + 0.15 AND no case regresses.
//   Otherwise reject the category and keep the task profile.
//
// Usage: node evals/3d-pilot/run.mjs [--out <file>]

import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import * as os from 'node:os';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, '..', '..');
const DIST = path.join(REPO_ROOT, 'dist');

process.env.CLARIFYPROMPT_HOME ??= path.join(os.tmpdir(), 'clarify-3d-pilot-home');
process.env.CLARIFYPROMPT_DATA_DIR ??= path.join(os.tmpdir(), 'clarify-3d-pilot-data');
process.env.CLARIFYPROMPT_TRACE ??= 'off';
process.env.CLARIFYPROMPT_SUPPRESS_LEGACY_WARN ??= '1';

process.env.LLM_API_URL ??= 'http://localhost:11434/v1';
process.env.LLM_API_KEY ??= '';
process.env.LLM_MODEL ??= 'qwen2.5-coder:7b-instruct-q4_K_M';

const MODEL = process.env.LLM_MODEL;

const CASES = [
  {
    id: 'game-crate',
    prompt: 'a low-poly game-ready wooden crate, under 5k faces, with PBR maps, export as GLB',
    required: [
      ['face budget', /5\s*k|5,?000|face|polycount|poly count/i],
      ['topology', /quad|triangle/i],
      ['map list', /(base ?color|albedo).*(metallic|roughness|normal)|pbr/i],
      ['texture resolution', /(1k|2k|4k|8k|1024|2048|4096|8192)/i],
      ['export', /glb/i],
      ['origin or scale', /origin|scale|units?|cm\b|mm\b|met(er|re)s?/i],
    ],
  },
  {
    id: 'character',
    prompt: 'a stylized astronaut character, A-pose, quad topology for rigging, 4K textures, FBX',
    required: [
      ['pose', /a-pose|a pose/i],
      ['quad topology', /quad/i],
      ['texture size', /4k|4096/i],
      ['export', /fbx/i],
      ['rig intent', /rig|skinn?ed|skeleton/i],
      ['material maps', /pbr|metallic|roughness|normal|base ?color/i],
    ],
  },
  {
    id: 'print',
    prompt: 'a tabletop miniature dragon, watertight and manifold for 3D printing, 32mm scale, STL',
    required: [
      ['manifold', /watertight|manifold/i],
      ['scale', /32\s*mm/i],
      ['export', /stl/i],
      ['print intent', /print/i],
      ['walls or solidity', /wall|solid|hollow|resin|slic/i],
    ],
  },
  {
    id: 'vague-sword',
    prompt: 'a cool 3D sword',
    required: [
      ['use case', /game|print|ar\b|vr\b|film|cinematic|prop|asset/i],
      ['topology', /quad|triangle|topology/i],
      ['face budget', /face|polycount|poly count|tris|triangles/i],
      ['export', /glb|fbx|obj|stl|usdz|3mf/i],
      ['scale', /scale|units?|cm\b|mm\b|met(er|re)s?/i],
      ['materials', /pbr|metallic|roughness|normal|base ?color|texture/i],
    ],
  },
];

// 2D-only vocabulary: a 3D brief that leans on it has not made the jump.
const RASTER_CUES = [
  /--ar\b/i, /--v\s*\d/i, /\bbokeh\b/i, /\bf-stop\b/i, /\bf\/\d/i,
  /\bmidjourney\b/i, /\bdall-?e\b/i, /\baspect ratio\b/i, /\b8k masterpiece\b/i,
];

// Platform-dialect evidence (diagnostic only — not part of the score).
const PLATFORM_CUES = [
  /\bmeshy\b/i, /meshy-t\d/i, /target_polycount/i, /pose_mode/i,
  /texture_model/i, /texture_resolution/i, /tripo/i, /v3\.5-2026/i,
  /p2\.0|h3\.5/i, /texture_quality/i, /add_low_poly/i,
];

const ARMS = [
  { id: 'A', label: 'image + task', request: { category: 'image', task: '3d-asset', platform: 'meshy' } },
  { id: 'B', label: '3d-generation / meshy', request: { category: '3d-generation', task: '3d-asset', platform: 'meshy' } },
  { id: 'C', label: '3d-generation / tripo', request: { category: '3d-generation', task: '3d-asset', platform: 'tripo' } },
];

function score(text, testCase) {
  const hits = testCase.required.filter(([, re]) => re.test(text)).map(([name]) => name);
  const misses = testCase.required.filter(([, re]) => !re.test(text)).map(([name]) => name);
  const raster = RASTER_CUES.filter((re) => re.test(text)).length;
  const platform = PLATFORM_CUES.filter((re) => re.test(text)).length;
  const base = hits.length / testCase.required.length;
  const value = Math.max(0, Math.round((base - raster * 0.1) * 100) / 100);
  return { value, hits, misses, raster, platform };
}

function mean(xs) {
  return xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 1000) / 1000 : 0;
}

const { getOptimizationEngine } = await import(path.join(DIST, 'engine/optimization/engine.js'));
const { getCategoryById } = await import(path.join(DIST, 'engine/config/categories.js'));
if (!getCategoryById('3d-generation')) {
  console.error(
    'This pilot measured the `3d-generation` prototype, which was REJECTED and removed on 2026-12-13.\n' +
    'See evals/3d-pilot/DECISION.md; raw outputs are archived in evals/3d-pilot/out/.\n' +
    'To re-run, restore the prototype from git history — do not re-add the category without new evidence.',
  );
  process.exit(2);
}

const engine = getOptimizationEngine();

const rows = [];
for (const testCase of CASES) {
  for (const arm of ARMS) {
    const started = Date.now();
    let text = '';
    let error;
    let attempts = 0;
    // Local models occasionally return an empty/unchanged rewrite; retry the
    // cell a couple of times before declaring the pilot invalid.
    for (let attempt = 1; attempt <= 3; attempt++) {
      attempts = attempt;
      text = '';
      error = undefined;
      try {
        const res = await engine.optimize({
          prompt: testCase.prompt,
          ...arm.request,
          mode: 'detailed',
          modeExplicit: true,
          skipIntentResolution: true,
        });
        text = res.optimizedPrompt || '';
        if (res.error) error = res.error.message;
      } catch (err) {
        error = err.message;
      }
      if (!error && text.trim() && text.trim() !== testCase.prompt.trim()) break;
    }
    const s = score(text, testCase);
    rows.push({ case: testCase.id, arm: arm.id, ...s, attempts, ms: Date.now() - started, error, text });
    console.log(`${testCase.id.padEnd(12)} ${arm.id}  ${String(s.value).padEnd(5)} raster=${s.raster} platform=${s.platform} tries=${attempts} ${error ? `ERROR: ${error}` : ''}`);
  }
}

// A degraded run (LLM unreachable → engine returns the original prompt) must
// never produce a verdict. Refuse to write results in that case.
const degraded = rows.filter((r) => {
  const raw = CASES.find((c) => c.id === r.case).prompt.trim();
  return r.error || !r.text.trim() || r.text.trim() === raw;
});
if (degraded.length) {
  console.error(`\n✖ pilot invalid — ${degraded.length}/${rows.length} arm(s) did not produce a rewrite.`);
  for (const d of degraded.slice(0, 3)) console.error(`  ${d.case} ${d.arm}: ${d.error ?? 'returned the raw prompt'}`);
  console.error('  No RESULTS.md written. Fix the LLM endpoint and re-run.');
  process.exit(1);
}

const byArm = {};
for (const arm of ARMS) {
  const armRows = rows.filter((r) => r.arm === arm.id);
  byArm[arm.id] = {
    label: arm.label,
    mean: mean(armRows.map((r) => r.value)),
    raster: armRows.reduce((n, r) => n + r.raster, 0),
    platform: mean(armRows.map((r) => r.platform)),
    cases: Object.fromEntries(armRows.map((r) => [r.case, r.value])),
  };
}

const a = byArm.A.mean;
const b = byArm.B.mean;
const lift = Math.round((b - a) * 1000) / 1000;
const noRegression = CASES.every((c) => byArm.B.cases[c.id] >= byArm.A.cases[c.id]);
const keep = lift >= 0.15 && noRegression;

const result = {
  ranAt: new Date().toISOString(),
  model: MODEL,
  arms: byArm,
  liftBoverA: lift,
  noRegression,
  decisionRule: 'KEEP category if mean(B) >= mean(A) + 0.15 AND no case regresses',
  mechanicalVerdict: keep ? 'KEEP CATEGORY' : 'REJECT CATEGORY (keep task profile)',
  rows: rows.map(({ text, ...r }) => ({ ...r, output: text })),
};

const outArg = process.argv.indexOf('--out');
const outFile = outArg > -1 ? process.argv[outArg + 1] : path.join(HERE, 'out', `pilot-${new Date().toISOString().slice(0, 10)}.json`);
await fs.mkdir(path.dirname(outFile), { recursive: true });
await fs.writeFile(outFile, JSON.stringify(result, null, 2));

const md = `# 3D category pilot — ${result.ranAt.slice(0, 10)}

**Model:** \`${MODEL}\` · **Cases:** ${CASES.length} · **Arms:** 3 · **Cost:** local, $0
**Decision rule:** ${result.decisionRule}

| Arm | Description | Mean score | Raster cues | Platform-vocabulary hits (mean) |
|---|---|---|---|---|
${ARMS.map((arm) => `| ${arm.id} | ${byArm[arm.id].label} | **${byArm[arm.id].mean}** | ${byArm[arm.id].raster} | ${byArm[arm.id].platform} |`).join('\n')}

| Case | A: image + task | B: 3d / meshy | C: 3d / tripo |
|---|---|---|---|
${CASES.map((c) => `| ${c.id} | ${byArm.A.cases[c.id]} | ${byArm.B.cases[c.id]} | ${byArm.C.cases[c.id]} |`).join('\n')}

**B − A lift:** ${lift >= 0 ? '+' : ''}${lift} · **No case regressed:** ${noRegression ? 'yes' : 'no'}
**Mechanical verdict:** **${result.mechanicalVerdict}**

## What each arm received

- **A** — \`ImageStrategy\` + the \`3d-asset\` task profile. \`platform: "meshy"\` is not a valid image platform, so no 2D dialect is injected; this isolates *category vs task*, it is not a Midjourney strawman.
- **B / C** — \`ThreeDStrategy\` + the pack's verified \`instructions\` for Meshy / Tripo + the same task profile.

## Caveats

- This measures **compiled-prompt quality**, not generated meshes (no vendor API keys were used).
- Rubric v2 (after v1 saturated at 1.0 on 6/9 cells): every case now also demands 3D-brief completeness — topology, texture resolution, origin/scale, material maps — plus a fourth, deliberately vague case (a cool 3D sword) where the compiler must add sensible 3D defaults. Fresh generations were used, not a rescore of the v1 outputs.\n- Single run per cell; a rerun may move a case by one criterion.
- The rubric rewards preserving constraints the raw prompt already stated. It does not prove a renderer will honour them.

Full compiled prompts: \`${path.relative(REPO_ROOT, outFile)}\`.
`;

await fs.writeFile(path.join(HERE, 'RESULTS.md'), md);
console.log(`\n${result.mechanicalVerdict}  (B−A lift ${lift}, noRegression=${noRegression})`);
console.log(`wrote ${path.relative(process.cwd(), outFile)} and evals/3d-pilot/RESULTS.md`);
