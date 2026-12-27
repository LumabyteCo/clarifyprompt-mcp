#!/usr/bin/env node

// Phase 1 — task profiles.
//
// Locks the contract that made these profiles necessary:
//   1. six explicit profiles, discoverable via list_options
//   2. the profile block renders exactly once and only when requested
//   3. it SURVIVES compact shaping (7–8B local models), where the category and
//      platform sections are intentionally trimmed
//   4. an unknown id fails soft with the available list — never silently ignored
//   5. the profile reaches the engine (result.task) and the A2A path accepts it
//
// Part A/B are deterministic (no model). Part C is live and SKIPs cleanly when
// no LLM endpoint is configured.
//
// Usage: node tests/task-profiles.mjs   (run `npm run build` first)

import { fileURLToPath } from 'node:url';
import * as _path from 'node:path';
import * as path from 'node:path';
import * as os from 'node:os';
import * as fs from 'node:fs/promises';
import { spawn } from 'node:child_process';

const REPO_ROOT = _path.resolve(_path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = `${REPO_ROOT}/dist`;

process.env.CLARIFYPROMPT_HOME ??= path.join(os.tmpdir(), 'clarify-tasks-home');
process.env.CLARIFYPROMPT_DATA_DIR ??= path.join(os.tmpdir(), 'clarify-tasks-data');
process.env.CLARIFYPROMPT_SUPPRESS_LEGACY_WARN ??= '1';

const C = { g: s => `\x1b[32m${s}\x1b[0m`, r: s => `\x1b[31m${s}\x1b[0m`, d: s => `\x1b[90m${s}\x1b[0m`, c: s => `\x1b[36m${s}\x1b[0m`, y: s => `\x1b[33m${s}\x1b[0m` };
let failures = 0;
function sep(t) { console.log(`\n${C.c('━━━ ' + t + ' ' + '━'.repeat(Math.max(0, 66 - t.length)))}`); }
function ok(n) { console.log(`  ${C.g('✔')} ${n}`); }
function bad(n, d) { failures++; console.log(`  ${C.r('✖')} ${n}`); if (d) console.log(C.d(`      ${d}`)); }
function kv(k, v) { console.log(`  ${C.d(k + ':')} ${v}`); }
function check(cond, name, detail) { cond ? ok(name) : bad(name, detail); }

const {
  TASK_PROFILE_IDS, TASK_PROFILES, isTaskProfileId, getTaskProfile,
  renderTaskSection, listTaskProfiles,
} = await import(`${DIST}/engine/optimization/tasks.js`);
const { getStrategy } = await import(`${DIST}/engine/optimization/strategies/index.js`);

// --- Part A: registry + rendering -------------------------------------------

sep('A1. registry shape');
{
  kv('profiles', TASK_PROFILE_IDS.join(', '));
  check(TASK_PROFILE_IDS.length === 8, 'eight profiles registered (seven prior + assumptions-first)');
  check(new Set(TASK_PROFILE_IDS).size === TASK_PROFILE_IDS.length, 'ids are unique');

  const listed = listTaskProfiles();
  check(listed.length === TASK_PROFILE_IDS.length, 'listTaskProfiles returns every profile');
  const broken = listed.filter(p => !p.label || !p.description || !p.categories?.length);
  check(broken.length === 0, 'every profile has label, description, categories', JSON.stringify(broken));
  check(listed.every(p => TASK_PROFILE_IDS.includes(p.id)), 'discovery ids match the registry');

  check(isTaskProfileId('ocr-extraction'), 'isTaskProfileId accepts a known id');
  check(!isTaskProfileId('ocr'), 'isTaskProfileId rejects a partial id');
  check(getTaskProfile('nope') === undefined, 'getTaskProfile returns undefined for unknown');
}

sep('A2. renderTaskSection is explicit-only');
{
  check(renderTaskSection(undefined) === '', 'no task → empty string (byte-identical path)');
  check(renderTaskSection('nonsense') === '', 'unknown task → empty string (never throws)');

  const block = renderTaskSection('ocr-extraction');
  check(block.includes('Task Profile: OCR / DOCUMENT EXTRACTION'), 'renders the profile header');
  check(block.includes('Never reconstruct'), 'renders the profile rules');
  check(block.startsWith('\n'), 'block is newline-separated for prompt composition');
}

sep('A3. profiles are self-contained instruction blocks');
{
  const empty = TASK_PROFILE_IDS.filter(id => (TASK_PROFILES[id].instruction ?? '').trim().split('\n').length < 5);
  check(empty.length === 0, 'every profile has a multi-line instruction block', empty.join(', '));
  const mismatched = TASK_PROFILE_IDS.filter(id => TASK_PROFILES[id].id !== id);
  check(mismatched.length === 0, 'registry keys match profile ids', mismatched.join(', '));
}

// --- Part B: survives compact shaping ---------------------------------------

sep('B1. task profile survives compact shaping');
{
  const strategy = getStrategy('document');
  const compactBundle = {
    targetModel: {
      model: 'qwen2.5-coder:7b',
      family: 'Qwen',
      strengths: [],
      weaknesses: [],
      capabilities: { parameterBillions: 7, localDeployment: true },
    },
    analysis: {
      intent: 'data-extract',
      category: 'document',
      recommendedMode: 'structured',
      confidence: 'high',
      source: 'llm',
    },
  };

  const withTask = strategy.renderLastSystemPrompt({
    category: 'document', mode: 'detailed', task: 'ocr-extraction', bundle: compactBundle,
  });
  const without = strategy.renderLastSystemPrompt({
    category: 'document', mode: 'detailed', bundle: compactBundle,
  });

  kv('prompt chars (with/without task)', `${withTask.length}/${without.length}`);
  check(!withTask.includes('Document Prompt Optimization Principles'),
    'compact shaping really did trim the category section');
  check(withTask.includes('Task Profile: OCR / DOCUMENT EXTRACTION'),
    'task block survived compact shaping');
  check(withTask.includes('data-extract'), 'intent overlay still lands after the task block');
  check(!without.includes('Task Profile:'), 'no task → no task block');
  check(withTask.length - without.length > 300, 'task block is substantive, not a stub');
  check(withTask.indexOf('Task Profile:') > withTask.indexOf('Core Principles:'),
    'task block is appended after the base prompt');
}

sep('B2. task profile renders on every strategy');
{
  const cases = [
    ['image', 'vector-illustration', 'VECTOR ILLUSTRATION'],
    ['document', 'transcription', 'TRANSCRIPTION'],
    ['chat', 'grounded-answer', 'GROUNDED ANSWER'],
    ['chat', 'retrieval-query-rewrite', 'RETRIEVAL QUERY REWRITE'],
    ['code', 'agent-instructions', 'AGENT INSTRUCTIONS'],
    ['document', 'assumptions-first', 'ASSUMPTIONS FIRST'],
  ];
  for (const [category, task, marker] of cases) {
    const prompt = getStrategy(category).renderLastSystemPrompt({ category, mode: 'detailed', task });
    check(prompt.includes(marker), `${category} + ${task} → ${marker}`);
  }
}

// --- Part C: wire + live -----------------------------------------------------

sep('C1. wire — list_options tasks, schema, unknown-id error (no model)');
{
  const SERVER = `${DIST}/index.js`;
  const DATA_DIR = path.join(os.tmpdir(), 'clarify-tasks-wire-data');
  await fs.rm(DATA_DIR, { recursive: true, force: true });

  const server = spawn(process.execPath, [SERVER], {
    env: {
      ...process.env,
      LLM_API_URL: process.env.LLM_API_URL ?? 'http://localhost:11434/v1',
      LLM_API_KEY: process.env.LLM_API_KEY ?? '',
      LLM_MODEL: process.env.LLM_MODEL ?? 'qwen2.5-coder:7b-instruct-q4_K_M',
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
      setTimeout(() => { if (pending.has(id)) { pending.delete(id); reject(new Error(`timeout: ${method}`)); } }, 90_000);
    });
  }

  try {
    await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'tasks-test', version: '0' } });
    await rpc('notifications/initialized', {}).catch(() => {});

    const tools = await rpc('tools/list', {});
    const names = (tools.tools || []).map(t => t.name);
    check(names.includes('list_options'), 'list_options is registered');
    const optimize = (tools.tools || []).find(t => t.name === 'optimize_prompt');
    check(!!optimize?.inputSchema?.properties?.task, 'optimize_prompt advertises `task`');
    const compose = (tools.tools || []).find(t => t.name === 'compose_prompt');
    check(!!compose?.inputSchema?.properties?.task, 'compose_prompt advertises `task`');
    const ground = (tools.tools || []).find(t => t.name === 'ground_prompt');
    check(!!ground?.inputSchema?.properties?.task, 'ground_prompt advertises `task`');

    const listed = await rpc('tools/call', { name: 'list_options', arguments: { kind: 'tasks' } });
    const tasks = JSON.parse(listed.content[0].text);
    kv('task count', tasks.length);
    check(tasks.length === 8, 'list_options returns eight task profiles');
    check(tasks.every(t => t.id && t.label && t.categories?.length), 'task entries are complete');

    const rejected = await rpc('tools/call', {
      name: 'optimize_prompt',
      arguments: { prompt: 'x', task: 'not-a-task' },
    });
    kv('isError', rejected.isError);
    const body = JSON.parse(rejected.content[0].text);
    check(rejected.isError === true, 'unknown task returns isError');
    check(/Unknown task profile/.test(body.error ?? ''), 'error names the problem');
    check(Array.isArray(body.available_tasks) && body.available_tasks.length === 8,
      'error lists the available ids');

    // ── Live: the profile reaches the engine and the result ──
    const cfg = { url: process.env.LLM_API_URL ?? 'http://localhost:11434/v1' };
    let live = false;
    try {
      const probe = await fetch(`${cfg.url}/models`, { signal: AbortSignal.timeout(2000) });
      live = probe.ok;
    } catch { live = false; }

    if (!live) {
      console.log(`  ${C.y('⊘')} live compose skipped — no LLM endpoint at ${cfg.url}`);
    } else {
      const res = await rpc('tools/call', {
        name: 'compose_prompt',
        arguments: {
          prompt: 'extract vendor, invoice number, and total from this invoice scan',
          category: 'document',
          task: 'ocr-extraction',
          pre_clarify: 'never',
          skip_intent_resolution: true,
        },
      });
      const sc = res.structuredContent ?? JSON.parse(res.content[0].text);
      kv('optimization.task', sc.optimization?.task);
      check(sc.optimization?.task === 'ocr-extraction', 'engine echoes the applied task');
      check(typeof sc.finalPrompt === 'string' && sc.finalPrompt.trim().length > 40,
        'compose still returns a compiled prompt');
      check(!sc.optimization?.error, 'no strategy error', JSON.stringify(sc.optimization?.error));
    }
  } finally {
    server.kill('SIGTERM');
    await new Promise(r => setTimeout(r, 150));
    if (!server.killed) server.kill('SIGKILL');
  }
}

console.log(`\n${failures === 0 ? C.g('✔ task-profile battery passed') : C.r(`✖ ${failures} check(s) failed`)}\n`);
process.exit(failures === 0 ? 0 : 1);
