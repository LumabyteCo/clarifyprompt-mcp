#!/usr/bin/env node

// Phase 5 — prompt habits battery.
//
// Deterministic + CI-safe: LLM calls are served by a fetch stub that inspects
// the request (no network, no model required) and records what was sent. Covers:
//   A. judge-independence family resolver + same-family warning
//   B. verifiability critique dimension + custom criteria override + rewrite rule
//   C. concrete-check core principle + stretch flag (no-op default, compact survival)
//   D. assumptions-first profile + extended agent-instructions
//   E. context-pressure warning from synthetic curation (+ engine wiring)
//   F. attack_premise standalone tool + pinned benchmark grounding
//   G. MCP wire surface (tools/list, task-profile count, attack_premise call)
//
// Usage: node tests/prompt-habits.mjs   (run `npm run build` first)

import { fileURLToPath } from 'node:url';
import * as _path from 'node:path';
import * as path from 'node:path';
import * as os from 'node:os';
import * as fs from 'node:fs/promises';
import * as http from 'node:http';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';

const REPO_ROOT = _path.resolve(_path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = `${REPO_ROOT}/dist`;

process.env.CLARIFYPROMPT_HOME ??= path.join(os.tmpdir(), 'clarify-habits-home');
process.env.CLARIFYPROMPT_DATA_DIR ??= path.join(os.tmpdir(), 'clarify-habits-data');
process.env.CLARIFYPROMPT_TRACE ??= 'off';

const C = { g: s => `\x1b[32m${s}\x1b[0m`, r: s => `\x1b[31m${s}\x1b[0m`, d: s => `\x1b[90m${s}\x1b[0m`, c: s => `\x1b[36m${s}\x1b[0m`, y: s => `\x1b[33m${s}\x1b[0m` };
let failures = 0;
function sep(t) { console.log(`\n${C.c('━━━ ' + t + ' ' + '━'.repeat(Math.max(0, 66 - t.length)))}`); }
function ok(n) { console.log(`  ${C.g('✔')} ${n}`); }
function bad(n, d) { failures++; console.log(`  ${C.r('✖')} ${n}`); if (d) console.log(C.d(`      ${d}`)); }
function check(cond, name, detail) { cond ? ok(name) : bad(name, detail); }
function kv(k, v) { console.log(`  ${C.d(k + ':')} ${v}`); }

// ── deterministic LLM fetch stub ─────────────────────────────────────────────
const realFetch = globalThis.fetch;
const llmCalls = [];
let stubJudgeOverall = 8.8;
let stubJudgeScores = {};

function stubHeaders() { return { 'content-type': 'application/json' }; }
function stubOk(content) {
  return {
    ok: true,
    status: 200,
    statusText: 'OK',
    headers: stubHeaders(),
    json: async () => ({
      id: 'mock',
      model: 'mock-model',
      choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
    }),
    text: async () => JSON.stringify({ choices: [{ message: { content } }] }),
  };
}
function stubFail(status = 404) {
  return { ok: false, status, statusText: 'Not Found', headers: stubHeaders(), json: async () => ({}), text: async () => 'not found' };
}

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

  if (system.includes("ClarifyPrompt's analysis step")) return stubOk('chat|quick-draft|high');
  if (system.includes('prompt-quality judge')) {
    const names = [...user.matchAll(/^\d+\.\s+([A-Za-z0-9_]+)\s+—/gm)].map((m) => m[1]);
    const dims = (names.length ? names : ['clarity']).map((name) => ({
      name,
      score: stubJudgeScores[name] ?? 9,
      rationale: 'mock rationale',
      suggestions: [],
    }));
    return stubOk(JSON.stringify({ dimensions: dims, overall: stubJudgeOverall, summary: 'mock verdict' }));
  }
  if (system.includes('prompt-rewrite step')) {
    return stubOk(JSON.stringify({
      improved: 'REWRITTEN PROMPT with a concrete pass/fail acceptance check',
      improvements: ['Added a concrete acceptance check'],
    }));
  }
  if (system.includes('premise-attack reviewer')) {
    const citesBenchmark = user.includes('SEO content checklist');
    return stubOk(JSON.stringify({
      restatedProblem: 'Rank first for best CRM in one week with one long article.',
      assumptions: [citesBenchmark ? 'Assumes the SEO content checklist does not require primary sources.' : 'Assumes one article is enough.'],
      fatalFlawCandidates: ['A fixed one-week ranking promise violates the benchmark.'],
      statedApproachCanProduceGoal: false,
      recommendedReframing: 'Reframe as a research-backed comparison page with observable acceptance checks.',
    }));
  }
  if (system.includes('prompt optimization expert')) return stubOk('OPTIMIZED PROMPT');
  if (system.includes('clarification step')) return stubOk(JSON.stringify({ questions: [] }));
  return stubOk('OK');
};

const {
  resolveModelFamily, sameModelFamily,
} = await import(`${DIST}/engine/modelFamily.js`);
const {
  judgeSameFamilyWarning, contextPressureWarning, CONTEXT_PRESSURE_MAX_REJECTED,
} = await import(`${DIST}/engine/warnings.js`);
const {
  DEFAULT_CRITERIA, critiquePrompt,
} = await import(`${DIST}/engine/critique/critique.js`);
const { composePrompt } = await import(`${DIST}/engine/composition/compose.js`);
const { attackPremise } = await import(`${DIST}/engine/premise/attack.js`);
const {
  TASK_PROFILE_IDS, TASK_PROFILES, getTaskProfile, renderTaskSection, listTaskProfiles,
} = await import(`${DIST}/engine/optimization/tasks.js`);
const { getStrategy } = await import(`${DIST}/engine/optimization/strategies/index.js`);
const { getOptimizationEngine } = await import(`${DIST}/engine/optimization/engine.js`);

// ─────────────────────────────────────── A: judge independence + warnings
sep('A1. model-family resolver normalizes ids; unknown ids do not guess');
{
  const cases = [
    ['claude-sonnet-5', 'claude'],
    ['anthropic/claude-3.5-sonnet', 'claude'],
    ['CLAUDE-Opus-5', 'claude'],
    ['gpt-4o-mini', 'gpt'],
    ['openai/gpt-5', 'gpt'],
    ['gpt-oss:20b-cloud', 'gpt'],
    ['o3-mini', 'gpt'],
    ['gemini-2.0-flash', 'gemini'],
    ['gemma4:31b-cloud', 'gemma'],
    ['glm-5.2:cloud', 'glm'],
    ['deepseek-r1', 'deepseek'],
    ['kimi-k2.7-code:cloud', 'kimi'],
    ['qwen2.5-coder:7b-instruct', 'qwen'],
    ['llama3.2:3b', 'llama'],
    ['mistral-large-latest', 'mistral'],
    ['totally-unknown-model', undefined],
    ['', undefined],
  ];
  for (const [id, want] of cases) {
    check(resolveModelFamily(id) === want, `${id || '(empty)'} → ${want ?? 'undefined'}`, `got ${resolveModelFamily(id)}`);
  }
  check(sameModelFamily('claude-sonnet-5', 'claude-haiku-4'), 'same family across versions → true');
  check(sameModelFamily('gpt-4o', 'o3-mini') === true, 'gpt and o-series share gpt family');
  check(sameModelFamily('claude-sonnet-5', 'gpt-4o') === false, 'different families → false');
  check(sameModelFamily('unknown-a', 'unknown-b') === false, 'unknown ids never warn');
}

sep('A2. judge_same_family warning is deterministic, pure, never switches models');
{
  const same = judgeSameFamilyWarning('gpt-4o-mini', 'gpt-4o-mini');
  check(same?.code === 'judge_same_family', 'same model → judge_same_family warning');
  check(/same model/i.test(same?.message ?? ''), 'exact same model message names self-review');
  check(/different family/i.test(same?.suggestion ?? ''), 'suggestion points to a different family');
  const siblings = judgeSameFamilyWarning('claude-sonnet-5', 'claude-haiku-4');
  check(siblings?.code === 'judge_same_family' && /claude/.test(siblings.message), 'sibling models warn with family name');
  check(judgeSameFamilyWarning('claude-sonnet-5', 'gpt-4o-mini') === undefined, 'cross-family → no warning');
  check(judgeSameFamilyWarning('mystery-a', 'mystery-a') === undefined, 'unknown family → no warning');
}

sep('A3. context_pressure warning from a synthetic curation result');
{
  const mk = (over = {}) => ({
    budget: { total: 1000, reservedForPrompt: 0, availableForGrounding: 1000 },
    used: 400,
    rejected: [],
    ...over,
  });
  check(contextPressureWarning(mk()) === undefined, 'low usage + no rejections → no warning');
  const manyRejected = contextPressureWarning(mk({
    rejected: Array.from({ length: CONTEXT_PRESSURE_MAX_REJECTED + 1 }, (_, i) => ({ source: `s${i}`, tokens: 10, utility: 0.2, reason: 'budget-exhausted' })),
  }));
  check(manyRejected?.code === 'context_pressure', 'rejected count above threshold → context_pressure');
  check(/budget-exhausted/.test(manyRejected?.message ?? ''), 'warning names rejection reasons');
  const nearBudget = contextPressureWarning(mk({ used: 900 }));
  check(nearBudget?.code === 'context_pressure' && /90%/.test(nearBudget.message), '90% budget used → context_pressure');
  const zero = contextPressureWarning({ budget: { total: 0, reservedForPrompt: 0, availableForGrounding: 0 }, used: 0, rejected: [] });
  check(zero === undefined, 'empty budget + nothing used → no warning');
  const overflow = contextPressureWarning({ budget: { total: 0, reservedForPrompt: 0, availableForGrounding: 0 }, used: 5, rejected: [] });
  check(overflow?.code === 'context_pressure', 'pinned overflow (used > 0, available 0) → warning');
}

// ─────────────────────────────────────── B: critique verifiability
sep('B1. critique defaults include verifiability; custom criteria override untouched');
{
  check(DEFAULT_CRITERIA.length === 7, '7 default criteria');
  check(DEFAULT_CRITERIA.some((c) => c.name === 'verifiability'), 'verifiability is a default dimension');
  const v = DEFAULT_CRITERIA.find((c) => c.name === 'verifiability');
  check(/pass\/fail|binary|observable/i.test(v?.description ?? ''), 'verifiability description asks for observable checks');

  llmCalls.length = 0;
  stubJudgeOverall = 8.8;
  stubJudgeScores = {};
  const res = await critiquePrompt({ prompt: 'make it good', model: 'mock-judge', skipRewrite: true, category: 'chat' });
  const judgeCall = llmCalls.find((c) => c.system.includes('prompt-quality judge'));
  check(res.dimensions.length === 7, 'result has 7 dimensions');
  check(res.dimensions.some((d) => d.name === 'verifiability'), 'result includes verifiability');
  check(!!judgeCall && /verifiability/.test(judgeCall.user), 'judge prompt lists verifiability');

  llmCalls.length = 0;
  const custom = await critiquePrompt({
    prompt: 'score me', model: 'mock-judge', skipRewrite: true, category: 'chat',
    criteria: [{ name: 'accuracy', description: 'Is it correct?' }],
  });
  const customJudge = llmCalls.find((c) => c.system.includes('prompt-quality judge'));
  check(custom.dimensions.length === 1 && custom.dimensions[0].name === 'accuracy', 'custom criteria override the defaults');
  check(!!customJudge && !/verifiability/.test(customJudge.user) && /accuracy/.test(customJudge.user), 'custom judge prompt has only custom criteria');
}

sep('B2. rewrite guidance turns vague verifiability scores into concrete checks');
{
  llmCalls.length = 0;
  stubJudgeOverall = 4;
  stubJudgeScores = {
    clarity: 4, specificity: 4, intent_alignment: 4, format_fitness: 4,
    length_appropriateness: 4, plain_language: 4, verifiability: 2,
  };
  const res = await critiquePrompt({
    prompt: 'Make it pop. Keep it sharp, avoid clichés.',
    model: 'mock-judge', category: 'chat', reviseThreshold: 7,
  });
  const rewriteCall = llmCalls.find((c) => c.system.includes('prompt-rewrite step'));
  check(res.verdict !== 'accept', 'low score → non-accept verdict');
  check(!!res.improvedPrompt, 'rewrite returned');
  check(!!rewriteCall && /pass\/fail checks|acceptance criteria/i.test(rewriteCall.system), 'rewrite system prompt demands concrete checks');
  check(!!rewriteCall && /verifiability \(2\/10\)/.test(rewriteCall.user), 'rewrite sees the weak verifiability score');
  stubJudgeOverall = 8.8;
  stubJudgeScores = {};
}

// ─────────────────────────────────────── C: base principle + stretch
sep('C1. base system prompt carries MAKE SUCCESS CHECKABLE');
{
  const base = getStrategy('chat').renderLastSystemPrompt({ category: 'chat', mode: 'detailed' });
  check(base.includes('MAKE SUCCESS CHECKABLE'), 'base prompt has the concrete-check principle');
  check(/Turn vague quality wishes into concrete checks/.test(base), 'principle says convert vague wishes into checks');
}

sep('C2. stretch flag is default-off (byte-identical) and appends after shaping');
{
  const strategy = getStrategy('document');
  const compactBundle = {
    targetModel: {
      model: 'qwen2.5-coder:7b', family: 'Qwen', strengths: [], weaknesses: [],
      capabilities: { parameterBillions: 7, localDeployment: true },
    },
    analysis: { intent: 'data-extract', category: 'document', recommendedMode: 'structured', confidence: 'high', source: 'llm' },
  };
  const off = strategy.renderLastSystemPrompt({ category: 'document', mode: 'detailed', bundle: compactBundle });
  const falseFlag = strategy.renderLastSystemPrompt({ category: 'document', mode: 'detailed', stretch: false, bundle: compactBundle });
  check(off === falseFlag, 'stretch omitted vs false → byte-identical system prompt');
  check(!off.includes('Stretch ambition'), 'default path has no stretch overlay');

  const on = strategy.renderLastSystemPrompt({ category: 'document', mode: 'detailed', stretch: true, bundle: compactBundle });
  check(on.includes('Stretch ambition'), 'stretch=true appends overlay');
  check(on.includes('10×') && on.includes('not 10%'), 'overlay asks for 10× not 10%');
  check(!on.includes('Document Prompt Optimization Principles'), 'compact shaping still trims category section');
  check(on.indexOf('Stretch ambition') > on.indexOf('Core Principles:'), 'overlay appended after base prompt');

  const withTask = strategy.renderLastSystemPrompt({
    category: 'document', mode: 'detailed', task: 'assumptions-first', stretch: true, bundle: compactBundle,
  });
  check(withTask.includes('Task Profile: ASSUMPTIONS FIRST'), 'task profile still survives with stretch');
  check(withTask.includes('Stretch ambition'), 'stretch survives compact shaping');
  check(withTask.indexOf('Stretch ambition') > withTask.indexOf('Task Profile:'), 'stretch appended after task profile');
}

sep('C3. assumptions-first profile + extended agent-instructions');
{
  check(TASK_PROFILE_IDS.length === 8, 'eight profiles registered');
  check(TASK_PROFILE_IDS.includes('assumptions-first'), 'assumptions-first registered');
  check(listTaskProfiles().length === 8, 'listTaskProfiles returns 8');
  const af = getTaskProfile('assumptions-first');
  check(af?.categories.join(',') === 'chat,code,document', 'assumptions-first usable from chat/code/document');
  check(/restate/i.test(af?.instruction ?? ''), 'assumptions-first says restate the goal');
  check(/top three assumptions/i.test(af?.instruction ?? ''), 'assumptions-first asks for top three assumptions');
  check(/prove it false/i.test(af?.instruction ?? ''), 'assumptions-first asks what would falsify each');
  check(renderTaskSection('assumptions-first').includes('Task Profile: ASSUMPTIONS FIRST'), 'renders task block');

  const agent = TASK_PROFILES['agent-instructions'].instruction;
  check(/two-way door/i.test(agent) && /one-way door/i.test(agent), 'agent-instructions names two-way/one-way doors');
  check(/explicit human approval/i.test(agent), 'agent-instructions requires approval on one-way doors');
  check(/trust rung/i.test(agent), 'agent-instructions states trust rungs');
  check(/objective check/i.test(agent), 'agent-instructions requires an objective check per automated step');
  check(/never invent tools/i.test(agent), 'existing agent-instructions rules retained');
}

// ─────────────────────────────────────── D: compose/engine wiring
sep('D1. compose_prompt emits judge_same_family only for same-family judges');
{
  stubJudgeOverall = 8.8;
  stubJudgeScores = {};
  llmCalls.length = 0;
  const same = await composePrompt({
    prompt: 'write a function that returns the current ISO timestamp',
    preClarify: 'never', postCritique: true, autoRevise: false,
    category: 'chat', mode: 'detailed', modeExplicit: true,
    skipIntentResolution: true,
    optimizeModel: 'qwen2.5-coder:7b-instruct-q4_K_M',
    critiqueModel: 'qwen2.5-coder:7b-instruct-q4_K_M',
  });
  check(same.warnings?.some((w) => w.code === 'judge_same_family') === true, 'same family → warnings includes judge_same_family');
  check(same.optimization?.metadata.model === 'qwen2.5-coder:7b-instruct-q4_K_M', 'optimize model honored');
  check(same.critique?.judgeModel === 'qwen2.5-coder:7b-instruct-q4_K_M', 'critique model honored');

  const rival = await composePrompt({
    prompt: 'write a function that returns the current ISO timestamp',
    preClarify: 'never', postCritique: true, autoRevise: false,
    category: 'chat', mode: 'detailed', modeExplicit: true,
    skipIntentResolution: true,
    optimizeModel: 'qwen2.5-coder:7b-instruct-q4_K_M',
    critiqueModel: 'gpt-4o-mini',
  });
  check(!(rival.warnings ?? []).some((w) => w.code === 'judge_same_family'), 'rival family → no judge_same_family warning');

  const noCritique = await composePrompt({
    prompt: 'write a function that returns the current ISO timestamp',
    preClarify: 'never', postCritique: false,
    category: 'chat', mode: 'detailed', modeExplicit: true,
    skipIntentResolution: true,
    optimizeModel: 'qwen2.5-coder:7b-instruct-q4_K_M',
  });
  check(!(noCritique.warnings ?? []).some((w) => w.code === 'judge_same_family'), 'no critique → no judge warning');
}

sep('D2. stretch + task flow through compose into the optimize system prompt');
{
  llmCalls.length = 0;
  const res = await composePrompt({
    prompt: 'Write a landing page for our small CRM tool.',
    preClarify: 'never', postCritique: false,
    category: 'chat', mode: 'detailed', modeExplicit: true,
    skipIntentResolution: true, stretch: true, task: 'assumptions-first',
    optimizeModel: 'mock-model',
  });
  const optCall = llmCalls.find((c) => c.system.includes('prompt optimization expert'));
  check(res.optimization?.stretch === true, 'result echoes stretch=true');
  check(res.optimization?.task === 'assumptions-first', 'result echoes task profile');
  check(!!optCall && optCall.system.includes('Stretch ambition') && optCall.system.includes('10×'), 'optimize system prompt carries stretch overlay');
  check(!!optCall && optCall.system.includes('Task Profile: ASSUMPTIONS FIRST'), 'optimize system prompt carries task profile');

  llmCalls.length = 0;
  const plain = await composePrompt({
    prompt: 'Write a landing page for our small CRM tool.',
    preClarify: 'never', postCritique: false,
    category: 'chat', mode: 'detailed', modeExplicit: true,
    skipIntentResolution: true, optimizeModel: 'mock-model',
  });
  const plainCall = llmCalls.find((c) => c.system.includes('prompt optimization expert'));
  check(plain.optimization?.stretch === undefined, 'default result omits stretch');
  check(!!plainCall && !plainCall.system.includes('Stretch ambition'), 'default system prompt has no stretch overlay');
}

sep('D3. context_pressure attaches to engine + compose results from curation log');
{
  const strategy = getStrategy('chat');
  const originalOptimize = strategy.optimize.bind(strategy);
  const synthetic = {
    block: '', selected: [], sourceIds: [],
    budget: { total: 1000, reservedForPrompt: 0, availableForGrounding: 1000 },
    used: 950,
    rejected: [
      { source: 'a', tokens: 10, utility: 0.1, reason: 'budget-exhausted' },
      { source: 'b', tokens: 10, utility: 0.1, reason: 'budget-exhausted' },
      { source: 'c', tokens: 10, utility: 0.1, reason: 'budget-exhausted' },
    ],
  };
  strategy.optimize = async function () {
    this.lastCuration = synthetic;
    return 'OPTIMIZED PROMPT';
  };
  try {
    const engineRes = await getOptimizationEngine().optimize({
      prompt: 'write a short note', category: 'chat', mode: 'detailed', modeExplicit: true,
      skipIntentResolution: true, model: 'mock-model',
    });
    check(engineRes.warnings?.some((w) => w.code === 'context_pressure') === true, 'engine result carries context_pressure warning');
    check(/95%/.test(engineRes.warnings?.find((w) => w.code === 'context_pressure')?.message ?? ''), 'warning reports 95% budget use');

    const composed = await composePrompt({
      prompt: 'write a short note', preClarify: 'never', postCritique: false,
      category: 'chat', mode: 'detailed', modeExplicit: true,
      skipIntentResolution: true, optimizeModel: 'mock-model',
    });
    check(composed.warnings?.some((w) => w.code === 'context_pressure') === true, 'compose result carries engine context_pressure warning');
  } finally {
    strategy.optimize = originalOptimize;
    strategy.lastCuration = undefined;
  }
}

// ─────────────────────────────────────── E: attack_premise
sep('E1. attack_premise returns structured premise assessment');
{
  llmCalls.length = 0;
  const res = await attackPremise({
    prompt: 'We need to rank #1 on Google for "best CRM" in one week by publishing one 8,000-word article.',
    model: 'mock-model',
  });
  check(typeof res.premise.restatedProblem === 'string' && res.premise.restatedProblem.length > 0, 'restatedProblem present');
  check(Array.isArray(res.premise.assumptions) && res.premise.assumptions.length >= 1, 'assumptions array present');
  check(Array.isArray(res.premise.fatalFlawCandidates) && res.premise.fatalFlawCandidates.length >= 1, 'fatalFlawCandidates present');
  check(res.premise.statedApproachCanProduceGoal === false, 'statedApproachCanProduceGoal parsed boolean');
  check(typeof res.premise.recommendedReframing === 'string' && res.premise.recommendedReframing.length > 0, 'recommendedReframing present');
  check(res.benchmarkUsed.length === 0, 'no benchmark → benchmarkUsed empty');
  const call = llmCalls.find((c) => c.system.includes('premise-attack reviewer'));
  check(!!call && /from first principles/i.test(call.user), 'no-benchmark prompt says attack from first principles');
  check(!!call && /STRICT JSON/.test(call.system), 'premise attack asks for strict JSON');
}

sep('E2. benchmark sources reuse pinned-source sanitization + grounding');
{
  llmCalls.length = 0;
  const res = await attackPremise({
    prompt: 'We need to rank #1 for best CRM in a week.',
    model: 'mock-model',
    benchmark: [
      { label: 'SEO content checklist', body: '1. Do not promise rankings on a fixed timeline.\n2. Answer the question in the first 80 words.', kind: 'checklist' },
      { label: 'Empty', body: '   ' },
    ],
  });
  const call = llmCalls.find((c) => c.system.includes('premise-attack reviewer'));
  check(res.benchmarkUsed.length === 1 && res.benchmarkUsed[0].label === 'SEO content checklist', 'benchmarkUsed records pinned source + kind');
  check(res.benchmarkUsed[0].kind === 'checklist', 'benchmark kind preserved');
  check(res.benchmarkDropped.length === 1 && /empty/i.test(res.benchmarkDropped[0].reason), 'empty benchmark dropped with reason');
  check(!!call && call.user.includes('Grounding Context') && call.user.includes('SEO content checklist'), 'benchmark reaches the model through Grounding Context');
  check(!!call && /cite every benchmark/i.test(call.system), 'system prompt requires citing benchmark label');
  check(res.premise.assumptions.some((a) => /SEO content checklist/.test(a)), 'model cites the benchmark label in its assumptions');
  check(res.premise.benchmarkReferences?.includes('SEO content checklist') === true, 'premise structurally records benchmarkReferences');

  // single-object benchmark is accepted too
  const single = await attackPremise({
    prompt: 'Test premise', model: 'mock-model',
    benchmark: { label: 'Checklist', body: 'Check one thing.' },
  });
  check(single.benchmarkUsed.length === 1 && single.benchmarkUsed[0].label === 'Checklist', 'single benchmark object accepted');

  let threw = false;
  try { await attackPremise({ prompt: '   ', model: 'mock-model' }); } catch (err) { threw = /non-empty prompt/i.test(err.message); }
  check(threw, 'empty prompt throws clear error');
}

// ─────────────────────────────────────── F: MCP wire
sep('F1. wire — tools/list, task profiles, attack_premise + compose warnings over MCP');
{
  // Local mock OpenAI-compatible endpoint for the spawned server.
  const mockServer = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (d) => { raw += d; });
    req.on('end', () => {
      if (req.url?.endsWith('/api/show')) { res.writeHead(404); res.end(); return; }
      let body = {};
      try { body = JSON.parse(raw || '{}'); } catch { /* ignore */ }
      const messages = Array.isArray(body.messages) ? body.messages : [];
      const system = messages.find((m) => m.role === 'system')?.content || '';
      const user = messages.filter((m) => m.role === 'user').map((m) => m.content || '').join('\n');
      let content = 'OK';
      if (system.includes("ClarifyPrompt's analysis step")) content = 'chat|quick-draft|high';
      else if (system.includes('prompt-quality judge')) {
        const names = [...user.matchAll(/^\d+\.\s+([A-Za-z0-9_]+)\s+—/gm)].map((m) => m[1]);
        content = JSON.stringify({
          dimensions: (names.length ? names : ['clarity']).map((name) => ({ name, score: 9, rationale: 'mock', suggestions: [] })),
          overall: 8.8, summary: 'mock',
        });
      } else if (system.includes('premise-attack reviewer')) {
        content = JSON.stringify({
          restatedProblem: 'Restated.', assumptions: ['Assumes SEO content checklist applies.'],
          fatalFlawCandidates: ['Flaw.'], statedApproachCanProduceGoal: false, recommendedReframing: 'Reframe.',
        });
      } else if (system.includes('prompt optimization expert')) content = 'OPTIMIZED PROMPT';
      else if (system.includes('clarification step')) content = JSON.stringify({ questions: [] });
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({
        id: 'mock', model: body.model || 'mock-model',
        choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
      }));
    });
  });
  await new Promise((resolve) => mockServer.listen(0, '127.0.0.1', resolve));
  const port = mockServer.address().port;
  const DATA_DIR = path.join(os.tmpdir(), 'clarify-habits-wire-data');
  await fs.rm(DATA_DIR, { recursive: true, force: true });

  const server = spawn(process.execPath, [`${DIST}/index.js`], {
    env: {
      ...process.env,
      LLM_API_URL: `http://127.0.0.1:${port}/v1`,
      LLM_API_KEY: '',
      LLM_MODEL: 'qwen2.5-coder:7b-instruct-q4_K_M',
      CLARIFYPROMPT_TRACE: 'off',
      CLARIFYPROMPT_DATA_DIR: DATA_DIR,
    },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  let nextId = 1;
  const pending = new Map();
  let buf = '';
  server.stdout.on('data', (chunk) => {
    buf += chunk;
    let idx;
    while ((idx = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, idx).trim();
      buf = buf.slice(idx + 1);
      if (!line) continue;
      try {
        const msg = JSON.parse(line);
        if (msg.id && pending.has(msg.id)) {
          const { resolve, reject } = pending.get(msg.id);
          pending.delete(msg.id);
          msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result);
        }
      } catch { /* skip */ }
    }
  });
  server.stderr.on('data', (d) => process.stderr.write(`[server stderr] ${d}`));
  function rpc(method, params) {
    const id = nextId++;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      server.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
      setTimeout(() => { if (pending.has(id)) { pending.delete(id); reject(new Error(`timeout: ${method}`)); } }, 30_000);
    });
  }
  try {
    await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'habits-test', version: '0' } });
    await rpc('notifications/initialized', {}).catch(() => {});

    const tools = await rpc('tools/list', {});
    const byName = new Map((tools.tools || []).map((t) => [t.name, t]));
    kv('tool count', tools.tools?.length);
    check(byName.has('attack_premise'), 'attack_premise registered');
    check(!!byName.get('optimize_prompt')?.inputSchema?.properties?.stretch, 'optimize_prompt advertises stretch');
    check(!!byName.get('ground_prompt')?.inputSchema?.properties?.stretch, 'ground_prompt advertises stretch');
    check(!!byName.get('compose_prompt')?.inputSchema?.properties?.stretch, 'compose_prompt advertises stretch');
    check(!!byName.get('attack_premise')?.inputSchema?.properties?.benchmark, 'attack_premise advertises benchmark');

    const listed = await rpc('tools/call', { name: 'list_options', arguments: { kind: 'tasks' } });
    const tasks = JSON.parse(listed.content[0].text);
    check(tasks.length === 8, 'list_options returns 8 task profiles');
    check(tasks.some((t) => t.id === 'assumptions-first'), 'task profiles include assumptions-first');

    const premiseRes = await rpc('tools/call', {
      name: 'attack_premise',
      arguments: {
        prompt: 'Rank #1 in a week with one article.',
        benchmark: { label: 'SEO content checklist', body: 'Do not promise rankings.' },
      },
    });
    const premise = premiseRes.structuredContent ?? JSON.parse(premiseRes.content[0].text);
    check(premiseRes.isError !== true, 'attack_premise call succeeds');
    check(premise.premise?.statedApproachCanProduceGoal === false, 'attack_premise structured output has premise');
    check(premise.benchmarkUsed?.length === 1, 'attack_premise reports benchmarkUsed');
    check(JSON.stringify(premise).includes('SEO content checklist'), 'attack_premise response references benchmark label');

    const composeRes = await rpc('tools/call', {
      name: 'compose_prompt',
      arguments: {
        prompt: 'write a function that returns the current ISO timestamp',
        pre_clarify: 'never', post_critique: true, auto_revise: false,
        skip_intent_resolution: true,
        optimize_model: 'qwen2.5-coder:7b-instruct-q4_K_M',
        critique_model: 'qwen2.5-coder:7b-instruct-q4_K_M',
        stretch: true,
      },
    });
    const composed = composeRes.structuredContent ?? JSON.parse(composeRes.content[0].text);
    check(composed.warnings?.some((w) => w.code === 'judge_same_family') === true, 'compose_prompt returns judge_same_family warning over wire');
    check(composed.optimization?.stretch === true, 'compose_prompt echoes stretch over wire');
    check(composed.critique?.dimensions?.some((d) => d.name === 'verifiability'), 'compose_prompt critique includes verifiability over wire');

    // A2A JSON body carries stretch + warnings through compose.
    const a2aPort = 39631;
    const a2a = spawn(process.execPath, [`${DIST}/index.js`], {
      env: {
        ...process.env,
        CLARIFYPROMPT_TRANSPORT: 'a2a',
        CLARIFYPROMPT_HTTP_PORT: String(a2aPort),
        CLARIFYPROMPT_HTTP_HOST: '127.0.0.1',
        LLM_API_URL: `http://127.0.0.1:${port}/v1`,
        LLM_API_KEY: '',
        LLM_MODEL: 'qwen2.5-coder:7b-instruct-q4_K_M',
        CLARIFYPROMPT_TRACE: 'off',
        CLARIFYPROMPT_DATA_DIR: `${DATA_DIR}-a2a`,
      },
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    let a2aErr = '';
    a2a.stderr.on('data', (d) => { a2aErr += d; });
    try {
      await new Promise((resolve, reject) => {
        const deadline = setTimeout(() => reject(new Error(`A2A server did not start: ${a2aErr.slice(0, 200)}`)), 10_000);
        const iv = setInterval(() => {
          if (/A2A agent .* listening/.test(a2aErr)) { clearInterval(iv); clearTimeout(deadline); resolve(); }
        }, 50);
      });
      const r = await realFetch(`http://127.0.0.1:${a2aPort}/a2a`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jsonrpc: '2.0', id: 1, method: 'message/send',
          params: { message: {
            kind: 'message', messageId: randomUUID(), role: 'user',
            parts: [{ kind: 'text', text: JSON.stringify({
              prompt: 'write a function that returns the current ISO timestamp',
              stretch: true, post_critique: true, skip_intent_resolution: true,
            }) }],
          } },
        }),
      });
      const j = await r.json();
      const dataPart = (j.result?.artifacts || [])[0]?.parts?.find((p) => p.kind === 'data')?.data;
      check(j.result?.status?.state === 'completed', 'A2A message/send completes');
      check(dataPart?.optimization?.stretch === true, 'A2A body passes stretch through compose');
      check(dataPart?.warnings?.some((w) => w.code === 'judge_same_family') === true, 'A2A compose result carries judge_same_family warning');
    } finally {
      a2a.kill('SIGTERM');
      await new Promise((r) => setTimeout(r, 150));
      if (!a2a.killed) a2a.kill('SIGKILL');
    }
  } finally {
    server.kill('SIGTERM');
    await new Promise((r) => setTimeout(r, 150));
    if (!server.killed) server.kill('SIGKILL');
    await new Promise((resolve) => mockServer.close(resolve));
  }
}

globalThis.fetch = realFetch;

console.log(`\n${failures === 0 ? C.g('✔ prompt-habits battery passed') : C.r(`✖ ${failures} check(s) failed`)}\n`);
process.exit(failures === 0 ? 0 : 1);
