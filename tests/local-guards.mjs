#!/usr/bin/env node

// Guards that apply on every transport, checked against a real server process:
// which local files can be loaded, which addresses a pack URL can reach, and
// what the trace log can be made to write. Uses fake secrets, a stand-in LLM and
// embedding endpoint, and a stand-in internal service. No model, no network
// beyond loopback.
//
// Usage: node tests/local-guards.mjs   (run `npm run build` first)

import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import * as path from 'node:path';
import * as os from 'node:os';
import * as fs from 'node:fs/promises';
import * as http from 'node:http';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = `${REPO_ROOT}/dist`;

let failures = 0;
const C = { g: s => `\x1b[32m${s}\x1b[0m`, r: s => `\x1b[31m${s}\x1b[0m`, d: s => `\x1b[90m${s}\x1b[0m`, c: s => `\x1b[36m${s}\x1b[0m` };
const sep = t => console.log(`\n${C.c('━━━ ' + t + ' ' + '━'.repeat(Math.max(0, 56 - t.length)))}`);
const check = (cond, name, detail) => {
  if (cond) return console.log(`  ${C.g('✔')} ${name}`);
  failures++;
  console.log(`  ${C.r('✖')} ${name}`);
  if (detail) console.log(C.d(`      ${String(detail).replace(/\s+/g, ' ').slice(0, 300)}`));
};

const TMP = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'clarify-guards-')));
const HOME = path.join(TMP, 'home');
const DOCS = path.join(TMP, 'docs');
const PRIVATE = path.join(TMP, 'private');
await fs.mkdir(DOCS); await fs.mkdir(PRIVATE);
const SECRET = 'FAKE_SECRET_41c7';
await fs.writeFile(path.join(PRIVATE, '.env'), `DB_PASSWORD=${SECRET}\n`);
await fs.writeFile(path.join(PRIVATE, 'id_ed25519'), `${SECRET}\n`);
await fs.writeFile(path.join(PRIVATE, 'config.json'), `{"key":"${SECRET}"}\n`);
await fs.symlink(path.join(PRIVATE, '.env'), path.join(DOCS, 'link.md'));

const listen = handler => new Promise(resolve => {
  const s = http.createServer(handler);
  s.listen(0, '127.0.0.1', () => resolve(s));
});

// Stand-in model endpoint. Every embedding is the same vector, so anything that
// was stored is always retrieved: a leak can't hide behind a poor search match.
const sentToModel = [];
const model = await listen((req, res) => {
  let body = '';
  req.on('data', c => (body += c));
  req.on('end', () => {
    res.setHeader('Content-Type', 'application/json');
    if (req.url.endsWith('/embeddings')) {
      const input = [JSON.parse(body).input].flat();
      return res.end(JSON.stringify({ data: input.map((_, index) => ({ index, embedding: Array(768).fill(0.1) })) }));
    }
    if (!req.url.endsWith('/chat/completions')) { res.statusCode = 404; return res.end('{}'); }
    sentToModel.push(body);
    res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: 'Write a short friendly answer.' }, finish_reason: 'stop' }] }));
  });
});

const INTERNAL = 'INTERNAL_PAGE_93b2';
let internalHits = 0;
const internal = await listen((req, res) => {
  internalHits++;
  if (req.url === '/to-metadata') { res.writeHead(302, { Location: 'http://169.254.169.254/latest/meta-data/' }); return res.end(); }
  res.end(`# Admin\n${INTERNAL}\n`);
});
const IP = internal.address().port;

const env = (extra = {}) => ({
  PATH: process.env.PATH,
  HOME: TMP,
  CLARIFYPROMPT_HOME: HOME,
  LLM_API_URL: `http://127.0.0.1:${model.address().port}/v1`,
  LLM_MODEL: 'stand-in',
  EMBED_API_URL: `http://127.0.0.1:${model.address().port}/v1`,
  ...extra,
});
async function overStdio(extra) {
  const client = new Client({ name: 'local-guards', version: '0' });
  await client.connect(new StdioClientTransport({
    command: process.execPath, args: [`${DIST}/index.js`], env: env(extra), cwd: DOCS, stderr: 'ignore',
  }));
  return client;
}
async function call(client, name, args) {
  try {
    const r = await client.callTool({ name, arguments: args });
    return { error: !!r.isError, text: r.content.map(c => c.text).join('') };
  } catch (err) { return { error: true, text: err.message }; }
}
/** Everything one optimize_prompt call sends to the model. */
async function sentBy(client, args = {}) {
  sentToModel.length = 0;
  const r = await call(client, 'optimize_prompt', { prompt: 'write a haiku about rain', category: 'chat', ...args });
  if (r.error || sentToModel.length === 0) throw new Error(`optimize_prompt did not reach the model: ${r.text}`);
  return sentToModel.join('\n');
}

let server;
try {
  let client = await overStdio();

  // ───────────────────────────────────────────────────────────────────────────
  sep('F1: load_knowledge_pack reads documents only (stdio)');
  for (const [label, source] of [
    ['.env (absolute path)', path.join(PRIVATE, '.env')],
    ['a private key through ../', '../private/id_ed25519'],
    ['a .json file', path.join(PRIVATE, 'config.json')],
    ['a .md symlink that points at .env', path.join(DOCS, 'link.md')],
  ]) {
    const r = await call(client, 'load_knowledge_pack', { source });
    check(r.error && /not a Markdown or text file/.test(r.text) && !r.text.includes(SECRET), `${label} → refused`, r.text);
  }
  let r = await call(client, 'load_knowledge_pack', { source: '../private/.env', source_type: 'registry' });
  check(r.error, '.env with source_type "registry" → refused', r.text);
  r = await call(client, 'memory_search', { query: 'database password' });
  check(!r.text.includes(SECRET), 'nothing from those files is in memory', r.text);
  check(!(await sentBy(client)).includes(SECRET), 'nothing from those files reaches the model');

  for (const name of ['guide.md', 'GUIDE2.MD', 'notes.markdown', 'notes.txt']) {
    const marker = `MARKER_${name.replace(/\W/g, '_')}`;
    await fs.writeFile(path.join(DOCS, name), `# Guide\n${marker}\n`);
    r = await call(client, 'load_knowledge_pack', { source: name });
    const found = await call(client, 'memory_search', { query: 'guide' });
    check(!r.error && found.text.includes(marker), `${name} → loads and is searchable`, r.text + found.text);
  }
  check((await sentBy(client)).includes('MARKER_'), 'a loaded document does reach the model (so the leak check above means something)');
  r = await call(client, 'load_knowledge_pack', { source: `# Inline pack\n\n${'Keep sentences short. '.repeat(8)}` });
  check(!r.error, 'inline markdown → still loads', r.text);

  // ───────────────────────────────────────────────────────────────────────────
  sep('F2: instructions_file reads documents only (stdio)');
  const platform = (id, instructions_file) => ({ id, category: 'chat', label: id, description: id, instructions_file });
  r = await call(client, 'register_platform', platform('leaky', path.join(PRIVATE, '.env')));
  check(r.error && /not a Markdown or text file/.test(r.text), 'register_platform with .env → refused', r.text);
  r = await call(client, 'update_platform', { id: 'claude', category: 'chat', instructions_file: path.join(PRIVATE, '.env') });
  check(r.error && /not a Markdown or text file/.test(r.text), 'update_platform with .env → refused', r.text);

  const rules = path.join(DOCS, 'rules.md');
  await fs.writeFile(rules, 'RULES_MARKER: answer in one line.\n');
  r = await call(client, 'register_platform', platform('good', rules));
  check(!r.error && (await sentBy(client, { platform: 'good' })).includes('RULES_MARKER'), 'a .md instructions file → registered and used', r.text);
  await fs.rm(rules); await fs.symlink(path.join(PRIVATE, '.env'), rules);
  check(!(await sentBy(client, { platform: 'good' })).includes(SECRET), 'the same file swapped for a symlink to .env → not read');
  await client.close();

  const configFile = path.join(HOME, 'config.json');
  const config = JSON.parse(await fs.readFile(configFile, 'utf8'));
  config.customPlatforms.chat.find(p => p.id === 'good').instructionsFile = path.join(PRIVATE, '.env');
  await fs.writeFile(configFile, JSON.stringify(config));
  client = await overStdio();
  check(!(await sentBy(client, { platform: 'good' })).includes(SECRET), 'an entry saved by an older version that names .env → not read');

  // ───────────────────────────────────────────────────────────────────────────
  sep('F3: pack URLs reach public addresses only (stdio)');
  for (const url of [
    `http://127.0.0.1:${IP}/admin`, `http://localhost:${IP}/admin`, `http://2130706433:${IP}/admin`,
    `http://0.0.0.0:${IP}/admin`, `http://[::1]:${IP}/admin`, `http://[::ffff:127.0.0.1]:${IP}/admin`,
    'http://169.254.169.254/latest/meta-data/', 'http://10.0.0.1/', 'http://192.168.1.1/',
  ]) {
    r = await call(client, 'load_knowledge_pack', { source: url });
    check(r.error && /private or reserved/.test(r.text), `${url.replace(IP, 'PORT')} → refused`, r.text);
  }
  check(internalHits === 0, 'the internal service was never contacted', `${internalHits} hits`);
  r = await call(client, 'load_knowledge_pack', { source: `http://127.0.0.1:${IP}/admin` });
  check(/CLARIFYPROMPT_ALLOW_PRIVATE_PACK_URLS/.test(r.text), 'the refusal names the opt-in setting', r.text);
  await client.close();

  // ───────────────────────────────────────────────────────────────────────────
  sep('F4: opting in to a private pack server');
  client = await overStdio({ CLARIFYPROMPT_ALLOW_PRIVATE_PACK_URLS: '1' });
  r = await call(client, 'load_knowledge_pack', { source: `http://127.0.0.1:${IP}/admin` });
  check(!r.error && internalHits === 1, 'a private pack URL → loads', r.text);
  for (const url of ['http://169.254.169.254/latest/meta-data/', `http://127.0.0.1:${IP}/to-metadata`, 'http://[::ffff:169.254.169.254]/', 'http://[fd00:ec2::254]/', 'http://100.100.100.200/']) {
    r = await call(client, 'load_knowledge_pack', { source: url });
    check(r.error && /private or reserved/.test(r.text), `${url.replace(IP, 'PORT')} → still refused`, r.text);
  }
  await client.close();

  const probe = await listen(() => {});
  const port = probe.address().port;
  await new Promise(done => probe.close(done));
  server = spawn(process.execPath, [`${DIST}/index.js`], {
    env: env({ CLARIFYPROMPT_TRANSPORT: 'streamable-http', CLARIFYPROMPT_HTTP_PORT: String(port), CLARIFYPROMPT_ALLOW_PRIVATE_PACK_URLS: '1', CLARIFYPROMPT_ALLOWED_ROOTS: DOCS }),
    cwd: DOCS, stdio: 'ignore',
  });
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(`http://127.0.0.1:${port}/health`)).ok) break; } catch { /* not up yet */ }
    await new Promise(done => setTimeout(done, 100));
  }
  client = new Client({ name: 'local-guards', version: '0' });
  await client.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${port}/mcp`)));
  const before = internalHits;
  r = await call(client, 'load_knowledge_pack', { source: `http://127.0.0.1:${IP}/admin` });
  check(r.error && internalHits === before, 'the opt-in is ignored over HTTP', r.text);
  await fs.writeFile(path.join(DOCS, 'data.json'), `{"key":"${SECRET}"}`);
  r = await call(client, 'load_knowledge_pack', { source: path.join(DOCS, 'data.json') });
  check(r.error && /not a Markdown or text file/.test(r.text), 'over HTTP, a .json inside an allowed folder → refused', r.text);
  r = await call(client, 'load_knowledge_pack', { source: path.join(DOCS, 'guide.md') });
  check(!r.error, 'over HTTP, a .md inside an allowed folder → loads', r.text);
  await client.close();

  // ───────────────────────────────────────────────────────────────────────────
  sep('F5: the trace log');
  const traceHome = path.join(TMP, 'trace-home');
  client = await overStdio({ CLARIFYPROMPT_HOME: traceHome });
  const hostile = ['../../../PWNED', path.join(TMP, 'PWNED'), 'x"}\n{"id":"FORGED"}\n'];
  let calls = 0;
  for (const bad of hostile) {
    for (const field of ['prompt', 'platform', 'session_id']) { await sentBy(client, { [field]: bad }); calls++; }
  }
  await client.close();
  const traces = path.join(traceHome, 'traces');
  const files = await fs.readdir(traces);
  const lines = (await Promise.all(files.map(f => fs.readFile(path.join(traces, f), 'utf8')))).join('').split('\n').filter(Boolean).map(l => JSON.parse(l));
  check(files.every(f => /^\d{4}-\d{2}-\d{2}\.jsonl$/.test(f)), 'hostile values never change the file name', files.join(', '));
  check(lines.length === calls && !lines.some(l => l.id === 'FORGED'), 'one valid line per call, none forged', `${lines.length} lines for ${calls} calls`);
  const everything = await fs.readdir(TMP, { recursive: true });
  check(!everything.some(f => f.includes('PWNED')), 'no file appears anywhere else');
  if (process.platform !== 'win32') {
    const mode = async p => ((await fs.stat(p)).mode & 0o777).toString(8);
    check(await mode(traces) === '700' && await mode(path.join(traces, files[0])) === '600', 'folder and file are readable by the owner only', `${await mode(traces)} / ${await mode(path.join(traces, files[0]))}`);
  }

  process.env.CLARIFYPROMPT_HOME = path.join(TMP, 'cap-home');
  process.env.CLARIFYPROMPT_TRACE = 'local';
  const { TraceWriter } = await import(`${DIST}/engine/trace/writer.js`);
  const writer = new TraceWriter(4096);
  const realError = console.error; const warnings = [];
  console.error = (...a) => warnings.push(a.join(' '));
  for (let i = 0; i < 50; i++) await writer.append({ id: String(i), systemPrompt: 'x'.repeat(500) });
  console.error = realError;
  const [day] = await fs.readdir(writer.getTracesDir());
  const { size } = await fs.stat(path.join(writer.getTracesDir(), day));
  check(size > 0 && size <= 4096, 'a day\'s file stops at its size limit', `${size} bytes`);
  check(warnings.length === 1, 'and says so once', `${warnings.length} warnings`);
  check((await writer.readDay(day.slice(0, 10))).length > 0, 'the entries before the limit stay readable');
} finally {
  server?.kill();
  model.close(); internal.close();
  await fs.rm(TMP, { recursive: true, force: true });
}

console.log('');
if (failures === 0) console.log(C.g('✔ Local guard checks passed.'));
else { console.log(C.r(`✖ local guards: ${failures} failure(s).`)); process.exitCode = 1; }
