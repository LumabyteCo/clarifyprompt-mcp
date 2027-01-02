#!/usr/bin/env node
// Tool surface: what tools/list advertises, and that the replaced tool names
// still answer exactly like the merged ones. Deterministic — the only network
// peer is a local stand-in for the embeddings endpoint. No LLM.

import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';

const LISTED = [
  'optimize_prompt', 'ground_prompt', 'compose_prompt', 'clarify_with_user',
  'critique_prompt', 'attack_premise', 'save_outcome',
  'list_options', 'register_platform', 'update_platform', 'unregister_platform',
  'inspect_context', 'get_trace',
  'memory_search', 'memory_remember', 'memory_forget',
  'load_knowledge_pack', 'list_packs', 'unload_pack',
];
const HIDDEN = [
  'list_categories', 'list_platforms', 'list_modes', 'list_tasks',
  'list_traces', 'explain_last_curation', 'memory_list_facts',
];

let failures = 0;
function check(cond, label, detail = '') {
  if (cond) console.log(`  ✓ ${label}`);
  else { failures++; console.log(`  ✗ ${label} ${detail}`); }
}
const sep = (t) => console.log(`\n━━━ ${t}`);

// --- fixtures ------------------------------------------------------------------

const HOME = await fs.mkdtemp(path.join(os.tmpdir(), 'clarify-surface-'));
const DAY = new Date().toISOString().slice(0, 10);
const trace = (id, prompt) => ({
  schemaVersion: 1, id, ts: `${DAY}T10:00:00.000Z`, sessionId: 's1',
  category: 'chat', mode: 'concise',
  input: { originalPrompt: prompt, autoDetectedCategory: true },
  bundleSummary: { intent: 'quick-draft', hasProjectRules: false, frameworks: [], languages: [], sessionOptimizationCount: 0 },
  systemPrompt: 'system', output: { optimizedPrompt: 'out' },
  model: 'm', strategy: 'chat', latencyMs: 5,
  curation: {
    budget: { total: 1000, reservedForPrompt: 100, availableForGrounding: 900 },
    used: 40,
    selected: [{ source: 'pinned', label: 'Pinned', tokens: 40, utility: 0.9, pinned: true }],
    rejected: [{ source: 'memory', tokens: 500, utility: 0.1, reason: 'over budget' }],
  },
});
await fs.mkdir(path.join(HOME, 'traces'), { recursive: true });
await fs.writeFile(
  path.join(HOME, 'traces', `${DAY}.jsonl`),
  [trace('opt-1', 'first'), trace('opt-2', 'second')].map((t) => JSON.stringify(t)).join('\n') + '\n',
);

const embeddings = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (d) => { raw += d; });
  req.on('end', () => {
    const inputs = [JSON.parse(raw || '{}').input ?? []].flat();
    const vector = Array.from({ length: 768 }, (_, i) => (i === 0 ? 1 : 0));
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ data: inputs.map(() => ({ embedding: vector })) }));
  });
});
await new Promise((resolve) => embeddings.listen(0, '127.0.0.1', resolve));
const URL_ = `http://127.0.0.1:${embeddings.address().port}/v1`;

// --- server --------------------------------------------------------------------

const server = spawn('node', ['dist/index.js'], {
  env: {
    ...process.env,
    CLARIFYPROMPT_HOME: HOME,
    CLARIFYPROMPT_TRACE: 'local',
    CLARIFYPROMPT_TRANSPORT: 'stdio',
    LLM_API_URL: URL_,
    EMBED_API_URL: URL_,
    EMBED_DIMENSION: '768',
  },
  stdio: ['pipe', 'pipe', 'pipe'],
});

let nextId = 1;
let buffer = '';
const pending = new Map();
server.stdout.on('data', (chunk) => {
  buffer += chunk;
  let nl;
  while ((nl = buffer.indexOf('\n')) >= 0) {
    const line = buffer.slice(0, nl);
    buffer = buffer.slice(nl + 1);
    try {
      const msg = JSON.parse(line);
      pending.get(msg.id)?.(msg);
      pending.delete(msg.id);
    } catch { /* not a protocol line */ }
  }
});

function rpc(method, params) {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timeout: ${method}`)), 30_000);
    pending.set(id, (msg) => {
      clearTimeout(timer);
      msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result);
    });
    server.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
  });
}
const call = (name, args = {}) => rpc('tools/call', { name, arguments: args });
const body = (res) => JSON.parse(res.content[0].text);

/** An old name and its replacement must return identical results. */
async function same(label, oldCall, newCall) {
  const [a, b] = [await call(...oldCall), await call(...newCall)];
  check(!a.isError && !b.isError && isDeepStrictEqual(a, b), label,
    `\n      old: ${a.content[0].text.slice(0, 200)}\n      new: ${b.content[0].text.slice(0, 200)}`);
  return b;
}

async function rejects(label, name, args, pattern) {
  const res = await call(name, args);
  check(res.isError === true && pattern.test(res.content[0].text), label, res.content[0].text.slice(0, 200));
}

try {
  await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'surface', version: '0' } });
  server.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');

  sep('S1. tools/list');
  const { tools } = await rpc('tools/list', {});
  const names = tools.map((t) => t.name);
  check(names.length === LISTED.length, `${LISTED.length} tools listed`, `got ${names.length}: ${names.join(', ')}`);
  check(LISTED.every((n) => names.includes(n)), 'every expected tool is listed', LISTED.filter((n) => !names.includes(n)).join(', '));
  check(HIDDEN.every((n) => !names.includes(n)), 'replaced names are not listed', HIDDEN.filter((n) => names.includes(n)).join(', '));
  for (const name of ['list_options', 'get_trace', 'memory_search']) {
    const tool = tools.find((t) => t.name === name);
    check(tool?.annotations?.readOnlyHint === true && tool.annotations.destructiveHint === false, `${name} is marked read-only`);
  }

  sep('S2. option catalog');
  const cats = await same('list_categories = list_options()', ['list_categories'], ['list_options']);
  check(body(cats).length === 7, 'seven categories');
  await same('kind "categories" is the default', ['list_categories'], ['list_options', { kind: 'categories' }]);
  await same('list_platforms = list_options(category)', ['list_platforms', { category: 'image' }], ['list_options', { category: 'image' }]);
  await same('kind "platforms"', ['list_platforms', { category: 'chat' }], ['list_options', { kind: 'platforms', category: 'chat' }]);
  await same('list_modes', ['list_modes'], ['list_options', { kind: 'modes' }]);
  const tasks = await same('list_tasks', ['list_tasks'], ['list_options', { kind: 'tasks' }]);
  check(body(tasks).length === 8, 'eight task profiles');
  await rejects('platforms without a category is refused', 'list_options', { kind: 'platforms' }, /`category` is required/);

  sep('S3. trace log');
  const listed = await same('list_traces = get_trace()', ['list_traces'], ['get_trace']);
  check(body(listed).count === 2, 'both seeded traces listed');
  await same('list_traces with limit', ['list_traces', { day: DAY, limit: 1 }], ['get_trace', { day: DAY, limit: 1 }]);
  const full = await call('get_trace', { id: 'opt-1' });
  check(!full.isError && body(full).systemPrompt === 'system', 'get_trace(id) returns the full record');
  const latest = await same('explain_last_curation = view "curation"', ['explain_last_curation'], ['get_trace', { view: 'curation' }]);
  check(body(latest).optimizationId === 'opt-2' && body(latest).explanation.includes('over budget'), 'explains the newest trace');
  await same('curation for one id', ['explain_last_curation', { optimization_id: 'opt-1' }], ['get_trace', { id: 'opt-1', view: 'curation' }]);
  await rejects('view "full" without id is refused', 'get_trace', { view: 'full' }, /`id` is required/);
  await rejects('id with view "list" is refused', 'get_trace', { id: 'opt-1', view: 'list' }, /can't be combined/);
  await rejects('a path as day is still refused', 'get_trace', { day: '../../etc' }, /YYYY-MM-DD/);

  sep('S4. memory reads');
  await call('memory_remember', { subject: 'user', predicate: 'prefers', object: 'tabs' });
  await call('memory_remember', { subject: 'user', predicate: 'avoids', object: 'semicolons' });
  const facts = await same('memory_list_facts = memory_search()', ['memory_list_facts'], ['memory_search']);
  check(body(facts).count === 2, 'both facts listed');
  await same('predicate filter', ['memory_list_facts', { predicate: 'prefers' }], ['memory_search', { predicate: 'prefers' }]);
  await same('scope filter', ['memory_list_facts', { scope: 'project:x' }], ['memory_search', { scope: 'project:x' }]);
  const hits = await call('memory_search', { query: 'indentation', limit: 1 });
  check(!hits.isError && body(hits).count === 1 && body(hits).results.length === 1, 'memory_search(query) runs a semantic search', hits.content[0].text.slice(0, 200));
  const elsewhere = await call('memory_search', { query: 'indentation', scope: 'project:x' });
  check(!elsewhere.isError && body(elsewhere).count === 0, 'a search can be limited to one scope', elsewhere.content[0].text.slice(0, 200));
  await rejects('query with predicate is refused', 'memory_search', { query: 'x', predicate: 'prefers' }, /only applies when listing/);
  await rejects('kinds without query is refused', 'memory_search', { kinds: ['fact'] }, /only applies to a search/);
} catch (err) {
  failures++;
  console.log(`  ✗ ${err.message}`);
} finally {
  server.kill();
  embeddings.close();
  await fs.rm(HOME, { recursive: true, force: true });
}

console.log(failures ? `\n${failures} check(s) failed` : '\nAll tool-surface checks passed');
process.exit(failures ? 1 : 0);
