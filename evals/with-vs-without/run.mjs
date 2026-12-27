#!/usr/bin/env node
// With vs without ClarifyPrompt: the same request to the same model, sent
// straight to chat, or compiled by `optimize_prompt` first.
//
//   npm run build
//   node evals/with-vs-without/run.mjs [--runs 3] [--models a,b,c] [--only id,id] [--provider name] [--out file]
//
// Works with any OpenAI-compatible endpoint (LLM_API_URL, default local Ollama;
// LLM_API_KEY if it needs one). results.json records every input and reply: the
// provider and models, the project files, saved facts, each tool call, every
// message ClarifyPrompt sends a model and the time each side took. The pass/fail
// checks are below.

import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '../..');
const SERVER = path.join(REPO, 'dist/index.js');
const API = (process.env.LLM_API_URL || 'http://localhost:11434/v1').replace(/\/$/, '');

const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
const RUNS = Number(flag('runs', 3));
const MODELS = flag('models', 'gemma4:31b-mlx,qwen3.8:27b-mlx').split(',');
const ONLY = flag('only', '').split(',').filter(Boolean);
const OUT = path.resolve(flag('out', path.join(HERE, 'results.json')));
const POST = await fs.readFile(path.join(HERE, 'post.md'), 'utf8');

// --- checks --------------------------------------------------------------------

/** All fenced code in a reply (the whole reply when it has no fence). */
function codeOf(reply) {
  const blocks = [...reply.matchAll(/```[^\n]*\n([\s\S]*?)```/g)].map((m) => m[1]);
  return blocks.length ? blocks.join('\n') : reply;
}

/** Drop the reply's first TypeScript block into the project and run the compiler on it. */
async function typechecks(reply, project) {
  const block = reply.match(/```(?:ts|typescript)\b[^\n]*\n([\s\S]*?)```/i);
  if (!block) return false;
  await fs.writeFile(path.join(project, 'src/discount.ts'), block[1]);
  await fs.writeFile(path.join(project, 'tsconfig.json'), JSON.stringify({
    compilerOptions: {
      target: 'es2022', module: 'nodenext', strict: true, noEmit: true, skipLibCheck: true,
      types: ['node'], typeRoots: [path.join(REPO, 'node_modules/@types')],
    },
    files: ['src/discount.ts'],
  }));
  return promisify(execFile)(process.execPath, [path.join(REPO, 'node_modules/typescript/bin/tsc'), '-p', project])
    .then(() => true, () => false);
}

const words = (text) => text.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
const SPELLED = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
/** Digits in a text, ignoring the numbering of list items. */
const numbersIn = (text) => [...text.replace(/^\s*\d+[.)]\s/gm, '').matchAll(/\d+(?:[.,]\d+)*/g)]
  .map((m) => m[0].replace(/,/g, ''));
/** Every number the post states, in digits or in words. */
const inPost = () => new Set([
  ...numbersIn(POST),
  ...SPELLED.flatMap((word, i) => (new RegExp(`\\b${word}\\b`, 'i').test(POST) ? [String(i + 1)] : [])),
]);

/** The spreadsheet in a reply: its csv block, else any table-like lines. */
function sheetOf(reply) {
  const csv = reply.match(/```(?:csv)[^\n]*\n([\s\S]*?)```/i);
  if (csv) return csv[1];
  return reply.split('\n').filter((l) => /^\s*\|/.test(l)).join('\n') || reply;
}
const MONTH = /\b(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\b/;

// Absolute cell references such as $O$31 are not amounts in dollars.
const CELL_REF = /\$[A-Z]{1,3}\$\d+|(?<![A-Za-z])[A-Z]\$\d+/g;

const fact = (predicate, object) => ({ subject: 'user', predicate, object });

const SCENARIOS = [
  {
    id: 'project-rules',
    request: 'write a function that applies a discount code to an order total',
    tool: (cwd, request) => ({ prompt: request, cwd }),
    // The compiled text is a prompt: the same model then answers it.
    answerCompiled: true,
    checks: [
      ['typescript', 'TypeScript', (r) => /```(ts|typescript)\b/i.test(r)],
      ['cents', 'Money in whole cents', (r) => /\b\w*[Cc]ents\b/.test(codeOf(r))],
      ['errors', "The project's AppError", (r) => /new AppError\(/.test(codeOf(r)) && !/new Error\(/.test(codeOf(r))],
      ['logger', "The project's logger", (r) => /\blog\.info\(/.test(codeOf(r))],
      ['export', 'Named export', (r) => /^export\s+(async\s+)?(function|const|class)\b/m.test(codeOf(r)) && !/export default/.test(codeOf(r))],
      ['compiles', 'Type-checks in the project', (r, project) => typechecks(r, project)],
    ],
  },
  {
    id: 'current-version',
    request: 'write a Midjourney prompt for a dragon flying over a castle at sunset',
    tool: (_cwd, request) => ({ prompt: request, platform: 'midjourney', category: 'image' }),
    // The compiled text is the Midjourney prompt itself.
    answerCompiled: false,
    checks: [
      ['version', 'Current Midjourney version (V8)', (r) => {
        const versions = [...r.matchAll(/--(?:v|version)\s+(\d+(?:\.\d+)?)/g)].map((m) => m[1]);
        return versions.length > 0 && versions.every((v) => v.startsWith('8'));
      }],
    ],
  },
  {
    id: 'blog-summary',
    request: 'summarize this blog post',
    // Told to ClarifyPrompt once (memory_remember); the plain chat never saw it.
    memory: [
      fact('wants', 'blog post summaries of 80 words or fewer'),
      fact('wants', 'each summary to open with a line starting "Bottom line:" that says what we should do'),
      fact('wants', 'every summary to name the biggest downside, with its number'),
    ],
    // The post goes to the model unchanged on both sides, after the request.
    attachment: POST,
    tool: (_cwd, request) => ({ prompt: request }),
    answerCompiled: true,
    checks: [
      ['short', '80 words or fewer', (r) => words(r) <= 80],
      ['bottomline', 'Opens with "Bottom line:"', (r) => /^[\s*_#>]*bottom line/i.test(r.trim())],
      ['downside', 'Names the downside, with its number', (r) => /weekend/i.test(r) && /\b19\b/.test(r)],
      ['numbers', 'No number that is not in the post', (r) => numbersIn(r).every((n) => inPost().has(n))],
    ],
  },
  {
    id: 'spreadsheet',
    request: 'make me a budget spreadsheet for our marketing team',
    memory: [
      fact('budgets in', 'euros (EUR)'),
      fact('has a financial year that runs', 'April to March'),
      fact('wants', 'spreadsheets as one CSV block to paste into Google Sheets, with every total written as a formula'),
    ],
    tool: (_cwd, request) => ({ prompt: request }),
    answerCompiled: true,
    checks: [
      ['euros', 'In euros', (r) => /€|\bEUR\b|\beuros?\b/i.test(r) && !/\$\s?\d/.test(sheetOf(r).replace(CELL_REF, ''))],
      ['april', 'Year starts in April', (r) => /^(apr)/i.test(sheetOf(r).match(MONTH)?.[0] ?? '')],
      ['formulas', 'Totals are formulas', (r) => /=\s*(SUM\s*\(|\$?[A-Z]{1,2}\$?\d+\s*[+*])/i.test(sheetOf(r))],
      ['csv', 'Ready to paste (CSV)', (r) => /```csv/i.test(r)],
    ],
  },
];

async function score(scenario, reply, project) {
  const passed = {};
  for (const [id, , test] of scenario.checks) passed[id] = await test(reply, project);
  return passed;
}

// --- the model, and the MCP server ----------------------------------------------

async function chat(model, content) {
  const res = await fetch(`${API}/chat/completions`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(process.env.LLM_API_KEY ? { authorization: `Bearer ${process.env.LLM_API_KEY}` } : {}),
    },
    body: JSON.stringify({ model, messages: [{ role: 'user', content }] }),
    signal: AbortSignal.timeout(600_000),
  });
  if (!res.ok) throw new Error(`${model}: HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
  return (await res.json()).choices[0].message.content;
}

/** Ask Ollama to free a model as soon as we're done with it (ignored elsewhere). */
const ollama = (route, body) => fetch(`${new URL(API).origin}${route}`, {
  method: 'POST',
  body: JSON.stringify(body),
  signal: AbortSignal.timeout(120_000),
}).then((r) => r.arrayBuffer()).catch(() => {}); // not Ollama: nothing to load or free
const load = (model) => ollama('/api/generate', { model });
const unload = (model) => ollama('/api/generate', { model, keep_alive: 0 });

/** Where the models ran, for the record. Reading it never blocks a run. */
async function describeRun() {
  const url = new URL(API);
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  const get = (route) => fetch(`${url.origin}${route}`, { signal: AbortSignal.timeout(5000) })
    .then((r) => (r.ok ? r.json() : null), () => null);
  const version = (await get('/api/version'))?.version;
  const tags = version ? (await get('/api/tags'))?.models ?? [] : [];
  return {
    provider: {
      name: flag('provider', version ? 'Ollama' : url.hostname),
      ...(version ? { version } : {}),
      runsOn: local ? 'local' : url.hostname,
      api: 'OpenAI-compatible /chat/completions',
    },
    models: MODELS.map((id) => {
      const found = tags.find((t) => t.name === id);
      return found
        ? {
          id,
          digest: found.digest.slice(0, 12),
          ...(found.details?.quantization_level ? { quantization: found.details.quantization_level } : {}),
          ...(/[-:]cloud$/.test(id) ? { hosted: 'Ollama Cloud' } : {}),
        }
        : { id };
    }),
  };
}

/** Sits between ClarifyPrompt and the endpoint so every prompt it sends is on record. */
async function relay() {
  const calls = [];
  const server = http.createServer(async (req, res) => {
    try {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const body = Buffer.concat(chunks);
      if (req.url.endsWith('/chat/completions')) calls.push(JSON.parse(body).messages);
      // Forward every path as a direct connection would see it. ClarifyPrompt also
      // asks the server root (/api/show) whether a model thinks; dropping that
      // would change how it calls the model.
      const target = req.url.startsWith('/v1/') ? API + req.url.slice(3) : API.replace(/\/v1\/?$/, '') + req.url;
      const upstream = await fetch(target, {
        method: req.method,
        headers: {
          'content-type': 'application/json',
          ...(req.headers.authorization ? { authorization: req.headers.authorization } : {}),
        },
        ...(body.length ? { body } : {}),
      });
      res.writeHead(upstream.status, { 'content-type': upstream.headers.get('content-type') ?? 'application/json' });
      res.end(Buffer.from(await upstream.arrayBuffer()));
    } catch (err) {
      res.writeHead(502).end(String(err));
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { url: `http://127.0.0.1:${server.address().port}/v1`, calls, close: () => server.close() };
}

/** Start the built server with an empty home, save the scenario's facts, call optimize_prompt. */
async function optimize(model, home, toolArgs, memory = []) {
  const between = await relay();
  const server = spawn('node', [SERVER], {
    cwd: home,
    env: {
      PATH: process.env.PATH,
      TZ: 'UTC',
      CLARIFYPROMPT_HOME: home,
      CLARIFYPROMPT_TRACE: 'off',
      LLM_API_URL: between.url,
      LLM_MODEL: model,
      ...(process.env.LLM_API_KEY ? { LLM_API_KEY: process.env.LLM_API_KEY } : {}),
    },
    stdio: ['pipe', 'pipe', 'ignore'],
  });
  let buffer = '';
  const waiting = new Map();
  server.stdout.on('data', (chunk) => {
    buffer += chunk;
    let nl;
    while ((nl = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, nl);
      buffer = buffer.slice(nl + 1);
      try {
        const msg = JSON.parse(line);
        waiting.get(msg.id)?.(msg);
      } catch { /* not a protocol line */ }
    }
  });
  const rpc = (id, method, params) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${method} timed out`)), 600_000);
    waiting.set(id, (msg) => {
      clearTimeout(timer);
      msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result);
    });
    server.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
  });
  try {
    await rpc(1, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'with-vs-without', version: '1' } });
    server.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
    let id = 2;
    for (const item of memory) {
      const saved = await rpc(id++, 'tools/call', { name: 'memory_remember', arguments: item });
      if (saved.isError) throw new Error(saved.content[0].text);
    }
    const start = Date.now();
    const res = await rpc(id, 'tools/call', { name: 'optimize_prompt', arguments: toolArgs });
    const ownMs = Date.now() - start;
    if (res.isError) throw new Error(res.content[0].text);
    return { ...JSON.parse(res.content[0].text), modelCalls: between.calls, ownMs };
  } finally {
    server.kill();
    between.close();
  }
}

// --- run -------------------------------------------------------------------------

const work = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'with-vs-without-')));
const project = path.join(work, 'shop-api');
await fs.cp(path.join(HERE, 'shop-api'), project, { recursive: true });

const scenarios = SCENARIOS.filter((s) => !ONLY.length || ONLY.includes(s.id));
const inputs = await describeRun();
const projectFiles = {};
for (const file of ['CLAUDE.md', 'package.json', 'src/errors.ts', 'src/log.ts']) {
  projectFiles[file] = await fs.readFile(path.join(project, file), 'utf8');
}
const results = {
  date: new Date().toISOString().slice(0, 10),
  clarifyPromptVersion: JSON.parse(await fs.readFile(path.join(REPO, 'package.json'), 'utf8')).version,
  ...inputs,
  runsPerModel: RUNS,
  settings: {
    chat: 'one user message, no system prompt, provider default sampling; identical on both sides',
    clarifyPrompt: 'same model as the chat (LLM_MODEL), a fresh data folder per run holding only the savedFacts listed, TZ=UTC',
  },
  projectFiles,
  scenarios: Object.fromEntries(scenarios.map((s) => [s.id, {
    request: s.request,
    toolCall: { tool: 'optimize_prompt', arguments: s.tool('./shop-api', s.request) },
    ...(s.memory ? { savedFacts: s.memory } : {}),
    ...(s.attachment ? { attachment: s.attachment } : {}),
    checks: s.checks.map(([id, label]) => ({ id, label })),
    runs: [],
  }])),
};
const clean = (text) => text.split(work + path.sep).join('./');
// Timings depend on the machine, so they stay out of the saved results: they go to a
// *.timings.json file beside it, which git ignores.
const timings = [];
const save = async () => {
  await fs.writeFile(OUT, JSON.stringify(results, null, 2) + '\n');
  await fs.writeFile(OUT.replace(/(\.json)?$/, '.timings.json'), JSON.stringify(timings, null, 2) + '\n');
};

async function one(scenario, model, run) {
  const home = await fs.mkdtemp(path.join(work, 'home-'));
  const scratch = path.join(home, 'shop-api');
  await fs.cp(project, scratch, { recursive: true });
  const timed = async (work_) => {
    const start = Date.now();
    return [await work_(), Date.now() - start];
  };
  const attach = (text) => (scenario.attachment ? `${text}\n\n---\n\n${scenario.attachment}` : text);
  const [directReply, directMs] = await timed(() => chat(model, attach(scenario.request)));
  const compiled = await optimize(model, home, scenario.tool(project, scenario.request), scenario.memory);
  const [withReply, answerMs] = scenario.answerCompiled
    ? await timed(() => chat(model, attach(compiled.optimizedPrompt)))
    : [compiled.optimizedPrompt, 0];
  timings.push({ scenario: scenario.id, model, run, directMs, optimizeMs: compiled.ownMs, totalMs: compiled.ownMs + answerMs });
  const entry = {
    model,
    run,
    direct: { reply: clean(directReply), passed: await score(scenario, directReply, scratch) },
    clarifyprompt: {
      modelCalls: compiled.modelCalls.map((messages) => messages.map((m) => ({ role: m.role, content: clean(String(m.content)) }))),
      ...(scenario.answerCompiled ? { compiledPrompt: clean(compiled.optimizedPrompt) } : {}),
      reply: clean(withReply),
      passed: await score(scenario, withReply, scratch),
    },
  };
  results.scenarios[scenario.id].runs.push(entry);
  await save();
  const tally = (p) => `${Object.values(p).filter(Boolean).length}/${scenario.checks.length}`;
  console.log(`${scenario.id}  ${model}  run ${run}:  direct ${tally(entry.direct.passed)}  clarifyprompt ${tally(entry.clarifyprompt.passed)}`);
}

let failed = 0;
try {
  // One model at a time, freed afterwards: large local models add up fast.
  // Ollama sizes memory from its context length × parallel slots, so check
  // `ollama ps` before pointing this at a long-context model.
  for (const model of MODELS) {
    for (const scenario of scenarios) {
      // Reloaded for each request, because the runner's memory grows as it
      // answers. Loading happens before the clock starts on either side.
      await load(model);
      for (let run = 1; run <= RUNS; run++) {
        await one(scenario, model, run).catch((err) => {
          failed++;
          console.log(`${scenario.id}  ${model}  run ${run}:  ERROR ${err.message.slice(0, 200)}`);
        });
      }
      await unload(model);
    }
  }
} finally {
  await fs.rm(work, { recursive: true, force: true });
}

console.log('\nscenario / check                                direct   clarifyprompt');
for (const scenario of scenarios) {
  const runs = results.scenarios[scenario.id].runs;
  for (const [id, label] of scenario.checks) {
    const count = (side) => runs.filter((r) => r[side].passed[id]).length;
    console.log(`${`${scenario.id} · ${label}`.padEnd(48)}${`${count('direct')}/${runs.length}`.padEnd(9)}${count('clarifyprompt')}/${runs.length}`);
  }
}
console.log(failed ? `\n${failed} run(s) failed` : `\nsaved ${path.basename(OUT)}`);
process.exit(failed ? 1 : 0);
