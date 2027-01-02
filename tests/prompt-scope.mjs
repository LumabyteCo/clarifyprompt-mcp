#!/usr/bin/env node

// Prompt scope + hygiene battery (deterministic, no network/model).
//
// Locks the rules that keep a compiled prompt a finished, deliverable-ready
// instruction rather than a bloated spec or a fill-in-the-blank form:
//   A. placeholder detector: catches [Name], {{var}}, <date>; ignores XML
//      tags, markdown links, code indexes, regex classes, checkboxes
//   B. character budgets by mode/category, with long-prompt headroom; trim
//   C. complexity cues: "simple"/"basic"/"beginner" lower mode to concise,
//      production-hardening words keep production-code/technical
//   D. rendered system prompts: no-placeholder rule, scope discipline,
//      production-code/technical overlays no longer demand extras, media
//      strategies no longer ask for durations/shot timing
//   E. cleanup pass: placeholder repair + length tightening, validation
//      reporting, and metadata token/char estimates (fetch stub)
//
// Usage: node tests/prompt-scope.mjs   (run `npm run build` first)

import { fileURLToPath } from 'node:url';
import * as _path from 'node:path';
import * as path from 'node:path';
import * as os from 'node:os';

const REPO_ROOT = _path.resolve(_path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = `${REPO_ROOT}/dist`;

process.env.CLARIFYPROMPT_HOME ??= path.join(os.tmpdir(), 'clarify-scope-home');
process.env.CLARIFYPROMPT_DATA_DIR ??= path.join(os.tmpdir(), 'clarify-scope-data');
process.env.CLARIFYPROMPT_TRACE ??= 'off';
process.env.CLARIFYPROMPT_SUPPRESS_LEGACY_WARN ??= '1';

const C = { g: s => `\x1b[32m${s}\x1b[0m`, r: s => `\x1b[31m${s}\x1b[0m`, d: s => `\x1b[90m${s}\x1b[0m`, c: s => `\x1b[36m${s}\x1b[0m` };
let failures = 0;
function sep(t) { console.log(`\n${C.c('━━━ ' + t + ' ' + '━'.repeat(Math.max(0, 66 - t.length)))}`); }
function ok(n) { console.log(`  ${C.g('✔')} ${n}`); }
function bad(n, d) { failures++; console.log(`  ${C.r('✖')} ${n}`); if (d) console.log(C.d(`      ${d}`)); }
function check(cond, name, detail) { cond ? ok(name) : bad(name, detail); }
function kv(k, v) { console.log(`  ${C.d(k + ':')} ${v}`); }

// ── deterministic fetch stub (installed before any LLM call) ─────────────────
const llmCalls = [];
let nextOptimize = 'A short, clean compiled prompt.';
let nextCleanup = 'A cleaned compiled prompt.';
let nextAnalyzer = 'chat|quick-draft|high';

function stubResponse(content) {
  return {
    ok: true,
    status: 200,
    statusText: 'OK',
    headers: { 'content-type': 'application/json' },
    json: async () => ({
      id: 'mock',
      model: 'mock-model',
      choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
    }),
    text: async () => JSON.stringify({ choices: [{ message: { content } }] }),
  };
}
const stubFail = (status = 404) => ({
  ok: false,
  status,
  statusText: 'Not Found',
  headers: { 'content-type': 'application/json' },
  json: async () => ({}),
  text: async () => 'not found',
});

globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  if (u.includes('/api/show')) return stubFail(404);
  if (!u.includes('/chat/completions')) return stubFail(404);
  let body = {};
  try { body = JSON.parse(init.body || '{}'); } catch { /* ignore */ }
  const messages = Array.isArray(body.messages) ? body.messages : [];
  const system = messages.find((m) => m.role === 'system')?.content || '';
  const user = messages.filter((m) => m.role === 'user').map((m) => m.content || '').join('\n');
  llmCalls.push({ model: body.model, system, user });

  if (system.includes("ClarifyPrompt's analysis step")) return stubResponse(nextAnalyzer);
  if (system.includes('cleanup step') || system.includes('scope editor')) return stubResponse(nextCleanup);
  if (system.includes('prompt optimization expert')) return stubResponse(nextOptimize);
  if (system.includes('prompt-quality judge')) {
    return stubResponse(JSON.stringify({
      dimensions: [{ name: 'clarity', score: 9, rationale: 'ok', suggestions: [] }],
      overall: 9, summary: 'ok',
    }));
  }
  return stubResponse('OK');
};

const {
  findBracketPlaceholders,
  validateOptimizedPrompt,
  promptCharBudget,
  trimToCharBudget,
  CONCISE_CHAR_BUDGET,
  MEDIA_CHAR_BUDGET,
  DEFAULT_CHAR_BUDGET,
} = await import(`${DIST}/engine/optimization/validation.js`);
const {
  applyComplexityCue,
  applySummaryCue,
  SIMPLICITY_CUE_RE,
  HARDENING_CUE_RE,
} = await import(`${DIST}/engine/context/promptAnalyzer.js`);
const { getStrategy } = await import(`${DIST}/engine/optimization/strategies/index.js`);
const { composePrompt } = await import(`${DIST}/engine/composition/compose.js`);
const { getOptimizationEngine } = await import(`${DIST}/engine/optimization/engine.js`);

// ─────────────────────────────────────── A: placeholder detection
sep('A1. finds bracketed placeholders in compiled prompts');
{
  const cases = [
    'Dear [Landlord Name], the heating has been broken for 3 days.',
    'Sign off with [your name] and [date].',
    'Use {{client_name}} and {{project_title}} in the header.',
    'Write <date> at the top and keep it short.',
    'Insert <your name> at the end.',
    'Fill in [INSERT X HERE] before sending.',
    'Replace the [street address / unit number] field.',
    '[Company] and [Role] belong in the signature.',
  ];
  for (const c of cases) {
    const found = findBracketPlaceholders(c);
    check(found.length > 0, `detects placeholder: ${c.slice(0, 52)}`, `got ${JSON.stringify(found)}`);
  }
}

sep('A2. leaves structural tags, links, code and regex alone');
{
  const clean = [
    '<context>"I need a simple app."</context>\n<task>Build it.</task>',
    '<Context>Build a page.</Context>\n<Task>Keep it short.</Task>\n<Format>HTML</Format>',
    'See [the guide](https://example.com/docs) for reference.',
    'Read arr[0] and values[1, 2] from the config.',
    'Validate with the regex /[a-z0-9_-]+/ and /[A-Z]/ flags.',
    '- [ ] draft\n- [x] done',
    'Output JSON with an empty array [] and an object {}.',
  ];
  for (const c of clean) {
    const found = findBracketPlaceholders(c);
    check(found.length === 0, `no false positive: ${c.replace(/\n/g, ' ⏎ ').slice(0, 52)}`, `flagged ${JSON.stringify(found)}`);
  }
}

sep('A3. validateOptimizedPrompt reports placeholders and length budget');
{
  const clean = validateOptimizedPrompt('Write a polite email to the landlord.', { budgetChars: 100 });
  check(clean.ok === true && clean.issues.length === 0, 'clean prompt → ok:true, no issues');
  const badP = validateOptimizedPrompt('Dear [Landlord Name], please fix the heating.', { budgetChars: 100 });
  check(badP.ok === false && badP.issues.some((i) => i.code === 'bracket_placeholder'), 'placeholder → bracket_placeholder issue');
  check((badP.issues[0].matches ?? []).includes('[Landlord Name]'), 'issue lists the offending match');
  const badL = validateOptimizedPrompt('x'.repeat(120), { budgetChars: 100 });
  check(badL.ok === false && badL.issues[0].code === 'length_budget', 'over-budget prompt → length_budget issue');
}

// ─────────────────────────────────────── B: budgets
sep('B1. character budgets by mode/category + long-prompt headroom');
{
  kv('concise/media/default', `${CONCISE_CHAR_BUDGET}/${MEDIA_CHAR_BUDGET}/${DEFAULT_CHAR_BUDGET}`);
  check(promptCharBudget('concise', 'code', 30) === 500, 'concise code → 500');
  check(promptCharBudget('simple', 'chat', 20) === 500, 'simple chat → 500');
  check(promptCharBudget('detailed', 'image', 30) === 800, 'detailed image → 800');
  check(promptCharBudget('technical', 'video', 30) === 800, 'technical video → 800');
  check(promptCharBudget('detailed', 'chat', 30) === 1200, 'detailed chat → 1200');
  check(promptCharBudget('technical', 'code', 94) === 1200, 'technical code → 1200');
  check(promptCharBudget('concise', 'code', 2000) === 2250, 'long original prompt raises the cap (raw + 250)');
  check(promptCharBudget('detailed', 'chat', 5000) === 5250, 'long detailed prompt raises the cap');
}

sep('B2. trimToCharBudget cuts at a sentence boundary inside the budget');
{
  const text = 'First sentence is here. Second sentence is longer and adds detail. ' + 'Third sentence keeps going for a while. '.repeat(20);
  const out = trimToCharBudget(text, 120);
  check(out.length <= 120, 'trimmed length is within budget', `${out.length}`);
  check(/[.!?]$/.test(out), 'trimmed text ends on a sentence boundary', JSON.stringify(out.slice(-30)));
  check(trimToCharBudget('short', 100) === 'short', 'under-budget text is unchanged');
}

// ─────────────────────────────────────── C: complexity cues
sep('C1. simplicity cues lower mode; hardening words override');
{
  const cases = [
    ['build me a simple health app', 'production-code', 'quick-draft', 'concise', true],
    ['write a quick tool to sort my files', 'production-code', 'quick-draft', 'concise', true],
    ['a basic landing page for my bakery', 'technical-spec', 'quick-draft', 'concise', true],
    ['make me a 30 minute beginner home workout, no equipment, low impact', 'quick-draft', 'quick-draft', 'concise', true],
    ['write a script with minimal dependencies', 'production-code', 'quick-draft', 'concise', true],
    ['build a simple app with comprehensive tests and strict types', 'production-code', 'production-code', 'technical', false],
    ['write a production-ready API for billing', 'production-code', 'production-code', 'technical', false],
    ['refactor the auth middleware to support refresh tokens and add tests', 'production-code', 'production-code', 'technical', false],
    ['write a function to validate emails', 'production-code', 'production-code', 'technical', false],
    ['build a full system, not just a prototype', 'production-code', 'production-code', 'technical', false],
  ];
  for (const [prompt, intent, wantIntent, wantMode, wantCue] of cases) {
    const r = applyComplexityCue(prompt, intent);
    check(
      r.intent === wantIntent && r.recommendedMode === wantMode && r.simplicityCue === wantCue,
      `"${prompt.slice(0, 46)}" → ${wantIntent}/${wantMode}`,
      `got ${r.intent}/${r.recommendedMode} (cue=${r.simplicityCue})`,
    );
  }
  check(SIMPLICITY_CUE_RE.test('simple') && !SIMPLICITY_CUE_RE.test('simplify'), 'cue regex respects word boundaries');
  check(HARDENING_CUE_RE.test('production-ready') && HARDENING_CUE_RE.test('unit tests'), 'hardening regex catches production/tests');
}

sep('C2. a plain summary request is not data extraction');
{
  const becomesAnalysis = [
    'summarize this blog post',
    'Summarise the meeting notes below',
    'give me a short summary of this report',
    'can you summarize the thread?',
    'TL;DR this article',
    'write an executive summary of Q3',
    'summarize this blog post\n\n---\n\nOur JSON schema changed; extract the new fields.',
  ];
  for (const prompt of becomesAnalysis) {
    check(applySummaryCue(prompt, 'data-extract') === 'analysis', `"${prompt.split('\n')[0]}" → analysis`);
  }
  const staysExtraction = [
    'summarize the invoices as JSON',
    'summarize each row into CSV',
    'extract the dates from this summary',
    'add a summary field to the schema',
    'pull every price out of this page',
  ];
  for (const prompt of staysExtraction) {
    check(applySummaryCue(prompt, 'data-extract') === 'data-extract', `"${prompt}" stays data-extract`);
  }
  check(applySummaryCue('summarize this', 'quick-draft') === 'quick-draft', 'other intents are left alone');
}

// ─────────────────────────────────────── D: system prompt / overlays
sep('D1. base prompt carries no-placeholder + scope rules');
{
  const base = getStrategy('code').renderLastSystemPrompt({ category: 'code', mode: 'technical' });
  check(base.includes('NEVER use placeholders'), 'base prompt bans placeholders');
  check(/natural generic form/.test(base), 'base prompt tells how to handle missing facts');
  check(base.includes('STAY IN SCOPE'), 'base prompt has STAY IN SCOPE principle');
  check(base.includes('MAKE SUCCESS CHECKABLE'), 'MAKE SUCCESS CHECKABLE kept');
  check(base.includes('USE COMMON WORDS'), 'USE COMMON WORDS kept');
  check(base.includes('RESPECT TARGET LIMITS'), 'RESPECT TARGET LIMITS principle present');
  check(base.includes('Delivery scope:'), 'text category gets delivery scope');
  check(/minimal preamble/.test(base), 'delivery scope asks for minimal preamble');
  check(/no extra features/i.test(base), 'delivery scope forbids unrequested extras');
  check(!/\[INSERT X HERE\]/.test(base), 'base prompt no longer shows a literal bracketed placeholder example');
}

sep('D2. production-code / technical overlays no longer demand extras');
{
  const code = getStrategy('code');
  const tech = code.renderLastSystemPrompt({
    category: 'code', mode: 'technical',
    bundle: { analysis: { intent: 'production-code', category: 'code', recommendedMode: 'technical', confidence: 'high', source: 'llm' }, targetModel: { model: 'mock', family: 'Mock', strengths: [], weaknesses: [], capabilities: {} } },
  });
  check(/production-code — the result should work reliably/.test(tech), 'production-code overlay reworded');
  check(!/Prefer named types, explicit interfaces/.test(tech), 'production-code no longer forces named types/interfaces');
  check(!/error handling, edge cases, and tests\./.test(tech), 'production-code no longer auto-demands tests');
  check(/Add tests, types, or extra tooling only when/i.test(tech), 'production-code makes tests opt-in');
  check(!/Add edge cases and error handling considerations/.test(tech), 'technical mode drops exhaustive edge-case essay');
  check(!/expert-level depth/i.test(tech), 'technical mode drops expert-level depth demand');
  const brief = code.renderLastSystemPrompt({ category: 'code', mode: 'concise' });
  check(brief.includes('under 500 characters'), 'concise mode mentions the 500-char target');
}

sep('D3. media strategies drop timing mandates and forbid invented media details');
{
  const image = getStrategy('image').renderLastSystemPrompt({ category: 'image', mode: 'detailed' });
  const video = getStrategy('video').renderLastSystemPrompt({ category: 'video', mode: 'detailed' });
  const doc = getStrategy('document').renderLastSystemPrompt({ category: 'document', mode: 'detailed' });
  check(image.includes('Creative scope:'), 'image strategy carries creative scope');
  check(!/Add negative prompt elements/.test(image), 'image strategy drops negative-prompt mandate');
  check(/not state a resolution|Do not state output resolution/i.test(image), 'image strategy forbids resolution tiers in prompt');
  check(video.includes('Creative scope:'), 'video strategy carries creative scope');
  check(!/Include timing and duration guidance/.test(video), 'video strategy no longer mandates timing/duration');
  check(!/Define transitions between scenes/.test(video), 'video strategy no longer mandates transitions');
  check(/Do not state a duration/.test(video), 'video strategy forbids invented durations');
  check(/Do not invent names/i.test(doc), 'document strategy tells the compiler not to invent names/facts');
  check(!video.includes('Delivery scope:'), 'video category does not get text delivery scope');
}

sep('D4. platform packs carry current models + constraints (Nano Banana 3, Wan 3.0)');
{
  const { getPlatformById } = await import(`${DIST}/engine/config/categories.js`);
  const nb = getPlatformById('image', 'nano-banana');
  const wan = getPlatformById('video', 'wan');
  kv('nano-banana label', nb?.label);
  kv('wan label', wan?.label);
  check(/Nano Banana 3/.test(nb?.label ?? ''), 'nano-banana label is Nano Banana 3');
  check(/1K by default/i.test(nb?.instructions ?? ''), 'Nano Banana 3 default 1K noted');
  check(/image_size/.test(nb?.instructions ?? ''), 'Nano Banana 3 mentions image_size API setting');
  check(/do not write a resolution tier/i.test(nb?.instructions ?? ''), 'Nano Banana 3 says not to put resolution in prompt');
  check(/2027-03-15/.test(nb?.instructions ?? ''), 'Nano Banana 3 notes the old model shutdown');
  check((nb?.verifiedAt ?? '') >= '2026-12-21', 'nano-banana was verified on or after the Nano Banana 3 review');
  check(/Wan 3\.0/.test(wan?.label ?? ''), 'wan label is Wan 3.0');
  check(/default duration is 5 s/i.test(wan?.instructions ?? ''), 'Wan 3.0 notes 5 s default');
  check(/Do not write durations, timestamps/i.test(wan?.instructions ?? ''), 'Wan 3.0 forbids invented timing/shot lists');
  check(/720P/.test(wan?.instructions ?? '') && /1080P/.test(wan?.instructions ?? ''), 'Wan 3.0 resolution tiers documented');
  check(wan?.verifiedAt === '2026-12-21', 'wan verifiedAt updated');
}

// ─────────────────────────────────────── E: cleanup pass + engine wiring
sep('E1. clean short prompt → no cleanup call, metadata present');
{
  llmCalls.length = 0;
  nextOptimize = 'Write a short note of thanks.';
  const res = await getOptimizationEngine().optimize({
    prompt: 'say thanks', category: 'chat', mode: 'concise', modeExplicit: true,
    skipIntentResolution: true, model: 'mock-model',
  });
  const optCalls = llmCalls.filter((c) => c.system.includes('prompt optimization expert'));
  const cleanupCalls = llmCalls.filter((c) => c.system.includes('cleanup step') || c.system.includes('scope editor'));
  check(optCalls.length === 1, 'one optimization call');
  check(cleanupCalls.length === 0, 'no cleanup call for a clean, short prompt');
  check(res.optimizedPrompt === 'Write a short note of thanks.', 'prompt returned unchanged');
  check(res.validation === undefined, 'no validation issues on clean prompt');
  check(res.metadata.promptChars === res.optimizedPrompt.length, 'metadata.promptChars matches output length');
  check(res.metadata.estimatedPromptTokens === Math.ceil(res.optimizedPrompt.length / 4), 'metadata.estimatedPromptTokens approx chars/4');
  check(res.metadata.charBudget === 500, 'metadata.charBudget = 500 for concise');
  check(optCalls[0].user.includes('Length budget: the optimized prompt must be at most 500 characters.'), 'budget line reaches the compiler prompt');
}

sep('E2. placeholders trigger one cleanup pass → clean result, no validation error');
{
  llmCalls.length = 0;
  nextOptimize = 'Write an email to [Landlord Name] about the heating. Sign off with [Your Name] and [Date].';
  nextCleanup = 'Write a polite email to the landlord about the broken heating. Sign off as a tenant without inventing a name.';
  const res = await getOptimizationEngine().optimize({
    prompt: 'write an email to my landlord about the heating',
    category: 'document', mode: 'concise', modeExplicit: true,
    skipIntentResolution: true, model: 'mock-model',
  });
  const cleanupCalls = llmCalls.filter((c) => c.system.includes('cleanup step'));
  check(cleanupCalls.length === 1, 'cleanup step called once');
  check(cleanupCalls[0].user.includes('Original user request:'), 'cleanup step sees the original request');
  check(findBracketPlaceholders(res.optimizedPrompt).length === 0, 'returned prompt has no placeholders');
  check(res.validation === undefined, 'no validation error after repair');
}

sep('E3. placeholders surviving cleanup are reported as a validation error');
{
  llmCalls.length = 0;
  nextOptimize = 'Write an email to [Landlord Name] about the heating.';
  nextCleanup = 'Write an email to [Landlord Name] about the heating.';
  const res = await getOptimizationEngine().optimize({
    prompt: 'write an email to my landlord about the heating',
    category: 'document', mode: 'concise', modeExplicit: true,
    skipIntentResolution: true, model: 'mock-model',
  });
  check(findBracketPlaceholders(res.optimizedPrompt).length > 0, 'placeholder still present (model ignored cleanup)');
  check(res.validation?.ok === false, 'validation.ok === false');
  check(res.validation?.issues.some((i) => i.code === 'bracket_placeholder'), 'validation issue code is bracket_placeholder');
  check(llmCalls.filter((c) => c.system.includes('cleanup step')).length === 1, 'cleanup attempted once; unchanged output stops the retry loop');
}

sep('E4. over-budget prompt triggers scope tightening → within budget, clean');
{
  llmCalls.length = 0;
  nextOptimize = 'Build an app with authentication, dashboards, billing, analytics, tests, CI, deployment, and docs. '.repeat(12).trim();
  nextCleanup = 'Build a simple app that lets the user log in and see a dashboard.';
  const res = await getOptimizationEngine().optimize({
    prompt: 'build me a simple app',
    category: 'code', mode: 'concise', modeExplicit: true,
    skipIntentResolution: true, model: 'mock-model',
  });
  const tightenCalls = llmCalls.filter((c) => c.system.includes('scope editor'));
  check(tightenCalls.length === 1, 'scope editor called once');
  check(tightenCalls[0].system.includes('at most 500 characters'), 'scope editor told the budget');
  check(res.optimizedPrompt.length <= 500, 'final prompt within concise budget', `${res.optimizedPrompt.length}`);
  check(res.validation === undefined, 'no validation error after tightening');
}

sep('E5. hard guard: stubborn over-budget model output is trimmed within budget');
{
  llmCalls.length = 0;
  const long = 'This sentence is repeated to exceed the budget. '.repeat(30);
  nextOptimize = long;
  nextCleanup = long;
  const res = await getOptimizationEngine().optimize({
    prompt: 'write a long note',
    category: 'document', mode: 'concise', modeExplicit: true,
    skipIntentResolution: true, model: 'mock-model',
  });
  check(res.optimizedPrompt.length <= 500, 'trimmed final prompt within 500 chars', `${res.optimizedPrompt.length}`);
  check(res.validation === undefined, 'post-trim validation passes');
  check(res.metadata.promptChars === res.optimizedPrompt.length, 'metadata reflects trimmed length');
}

sep('E6. compose_prompt forwards validation + metadata from the core stage');
{
  llmCalls.length = 0;
  nextOptimize = 'Write an email to [Landlord Name] about the heating.';
  nextCleanup = 'Write an email to [Landlord Name] about the heating.';
  const res = await composePrompt({
    prompt: 'write an email to my landlord about the heating',
    preClarify: 'never', postCritique: false,
    category: 'document', mode: 'concise', modeExplicit: true,
    skipIntentResolution: true, optimizeModel: 'mock-model',
  });
  check(res.optimization?.validation?.ok === false, 'compose optimization has validation error');
  check(res.optimization?.metadata?.charBudget === 500, 'compose optimization metadata has charBudget');
  check(res.finalPrompt.length > 0, 'compose still returns finalPrompt');
}

console.log(`\n${failures === 0 ? C.g('✔ prompt-scope battery passed') : C.r(`✖ ${failures} check(s) failed`)}\n`);
process.exit(failures === 0 ? 0 : 1);
