#!/usr/bin/env node

// Smoke test for the 1.11.0 streamable-http transport (roadmap #6).
// Spawns the server with CLARIFYPROMPT_TRANSPORT=streamable-http and drives a
// real MCP session over HTTP: initialize → session id → tools/list → /health.
// Then the security wiring end to end: Host/Origin allowlist (DNS rebinding),
// the folder policy and pack-URL guard on real tool calls, bearer-token auth,
// and refusing to start on a non-loopback address without a token.
// No LLM needed (pure protocol). Deterministic; CI-safe.
//
// Usage: node tests/http-transport.mjs   (run `npm run build` first)

import { fileURLToPath } from 'node:url';
import * as _path from 'node:path';
const REPO_ROOT = _path.resolve(_path.dirname(fileURLToPath(import.meta.url)), '..');
import { spawn } from 'node:child_process';
import * as net from 'node:net';
import * as http from 'node:http';
import * as path from 'node:path';
import * as os from 'node:os';
import * as fs from 'node:fs/promises';

const PORT = 39517; // unlikely-to-collide test port
const BASE = `http://127.0.0.1:${PORT}`;
const MCP = `${BASE}/mcp`;
const DATA_DIR = path.join(os.tmpdir(), 'clarify-http-data');
await fs.rm(DATA_DIR, { recursive: true, force: true });
// The one folder tool-supplied paths may point into (CLARIFYPROMPT_ALLOWED_ROOTS).
const ROOT = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'clarify-http-root-')));
await fs.writeFile(path.join(ROOT, 'CLAUDE.md'), '# Project rules\nUse tabs.\n');
const TOKEN = 'f00d'.repeat(16); // 64 chars

let failures = 0;
const C = { g: s => `\x1b[32m${s}\x1b[0m`, r: s => `\x1b[31m${s}\x1b[0m`, d: s => `\x1b[90m${s}\x1b[0m`, c: s => `\x1b[36m${s}\x1b[0m` };
const sep = t => console.log(`\n${C.c('━━━ ' + t + ' ' + '━'.repeat(Math.max(0, 56 - t.length)))}`);
const ok = n => console.log(`  ${C.g('✔')} ${n}`);
const bad = (n, d) => { failures++; console.log(`  ${C.r('✖')} ${n}`); if (d) console.log(C.d(`      ${d}`)); };

// Extract the first JSON-RPC message from a response body that may be raw JSON
// or SSE (`event: message\ndata: {...}`).
function parseRpc(text) {
  const t = text.trim();
  if (t.startsWith('{')) return JSON.parse(t);
  for (const line of t.split('\n')) {
    const s = line.trim();
    if (s.startsWith('data:')) return JSON.parse(s.slice(5).trim());
  }
  throw new Error(`no JSON-RPC in response: ${t.slice(0, 120)}`);
}


// Raw request with full control over Host / Origin / Authorization (fetch won't set Host).
function rawRequest(port, { method = 'POST', path: p = '/mcp', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path: p, headers }, res => {
      let text = '';
      res.on('data', d => { text += d; });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text }));
    });
    req.on('error', reject);
    if (body !== undefined) req.write(typeof body === 'string' ? body : JSON.stringify(body));
    req.end();
  });
}

const INIT = { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'http-sec-test', version: '0' } } };
const JSON_HEADERS = { 'Content-Type': 'application/json', 'Accept': 'application/json, text/event-stream' };

// Open an MCP session (optionally with extra headers) and return a tools/call helper.
async function openSession(port, extra = {}) {
  const h = { ...JSON_HEADERS, Host: `127.0.0.1:${port}`, ...extra };
  const init = await rawRequest(port, { headers: h, body: INIT });
  const sid = init.headers['mcp-session-id'];
  if (init.status !== 200 || !sid) return { init, sid: undefined, call: async () => { throw new Error(`no session (status ${init.status})`); } };
  const sh = { ...h, 'mcp-session-id': sid };
  await rawRequest(port, { headers: sh, body: { jsonrpc: '2.0', method: 'notifications/initialized' } });
  let id = 10;
  const call = async (name, args) => {
    const r = await rawRequest(port, { headers: sh, body: { jsonrpc: '2.0', id: ++id, method: 'tools/call', params: { name, arguments: args } } });
    return parseRpc(r.text);
  };
  return { init, sid, call };
}

function spawnServer(env) {
  const proc = spawn(process.execPath, [`${REPO_ROOT}/dist/index.js`], {
    env: { ...process.env, LLM_API_URL: 'http://localhost:11434/v1', LLM_MODEL: 'dummy', CLARIFYPROMPT_TRACE: 'off', CLARIFYPROMPT_DATA_DIR: DATA_DIR, ...env },
  });
  let err = '';
  proc.stderr.on('data', d => { err += d; });
  const exited = new Promise(resolve => proc.on('exit', code => resolve(code)));
  const listening = new Promise((resolve, reject) => {
    const deadline = setTimeout(() => reject(new Error(`server did not start in 10s. stderr:\n${err}`)), 10_000);
    const iv = setInterval(() => { if (/listening on/.test(err)) { clearInterval(iv); clearTimeout(deadline); resolve(); } }, 100);
    exited.then(() => { clearInterval(iv); clearTimeout(deadline); reject(new Error(`server exited. stderr:\n${err}`)); });
  });
  listening.catch(() => {});
  return { proc, listening, exited, stderr: () => err };
}

const server = spawn(process.execPath, [`${REPO_ROOT}/dist/index.js`], {
  env: {
    ...process.env,
    CLARIFYPROMPT_TRANSPORT: 'streamable-http',
    CLARIFYPROMPT_HTTP_PORT: String(PORT),
    CLARIFYPROMPT_HTTP_HOST: '127.0.0.1',
    LLM_API_URL: 'http://localhost:11434/v1',
    LLM_MODEL: 'dummy',
    CLARIFYPROMPT_TRACE: 'off',
    CLARIFYPROMPT_DATA_DIR: DATA_DIR,
    CLARIFYPROMPT_ALLOWED_ROOTS: ROOT,
  },
});
let serverErr = '';
server.stderr.on('data', d => { serverErr += d; });

// Wait for the "listening" banner (or timeout).
await new Promise((resolve, reject) => {
  const deadline = setTimeout(() => reject(new Error(`server did not start in 10s. stderr:\n${serverErr}`)), 10_000);
  const iv = setInterval(() => { if (/listening on/.test(serverErr)) { clearInterval(iv); clearTimeout(deadline); resolve(); } }, 100);
});

const headers = { 'Content-Type': 'application/json', 'Accept': 'application/json, text/event-stream' };

try {
  sep('H1: /health liveness probe');
  {
    const r = await fetch(`${BASE}/health`);
    const body = await r.json();
    (r.status === 200 && body.status === 'ok' && body.transport === 'streamable-http') ? ok(`health OK (${JSON.stringify(body)})`) : bad('health', `${r.status} ${JSON.stringify(body)}`);
  }

  sep('H2: initialize → server returns a session id');
  let sessionId;
  {
    const r = await fetch(MCP, { method: 'POST', headers, body: JSON.stringify({
      jsonrpc: '2.0', id: 1, method: 'initialize',
      params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'http-test', version: '0' } },
    }) });
    sessionId = r.headers.get('mcp-session-id');
    const msg = parseRpc(await r.text());
    (r.ok && sessionId && msg.result?.serverInfo?.name === 'clarifyprompt') ? ok(`initialized, session=${sessionId?.slice(0, 8)}…, server=${msg.result.serverInfo.name} v${msg.result.serverInfo.version}`) : bad('initialize', `status=${r.status} session=${sessionId} ${JSON.stringify(msg).slice(0, 160)}`);
  }

  sep('H3: initialized notification + tools/list over the session');
  if (sessionId) {
    const sh = { ...headers, 'mcp-session-id': sessionId };
    await fetch(MCP, { method: 'POST', headers: sh, body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) });
    const r = await fetch(MCP, { method: 'POST', headers: sh, body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }) });
    const msg = parseRpc(await r.text());
    const tools = msg.result?.tools ?? [];
    tools.length === 23 ? ok(`tools/list returned all 23 tools over HTTP`) : bad('tools/list', `got ${tools.length} tools: ${tools.map(t => t.name).slice(0, 5).join(',')}…`);
    tools.find(t => t.name === 'compose_prompt') ? ok('compose_prompt present (full surface served over HTTP)') : bad('surface', 'compose_prompt missing');
  }

  sep('H4: unknown path → 404');
  {
    const r = await fetch(`${BASE}/nope`);
    r.status === 404 ? ok('unknown path returns 404') : bad('404', `got ${r.status}`);
  }

  sep('H5: second concurrent session gets its OWN id (no sharing)');
  {
    const r = await fetch(MCP, { method: 'POST', headers, body: JSON.stringify({
      jsonrpc: '2.0', id: 1, method: 'initialize',
      params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'http-test-2', version: '0' } },
    }) });
    const sid2 = r.headers.get('mcp-session-id');
    (sid2 && sid2 !== sessionId) ? ok(`distinct session id for a second client (${sid2?.slice(0, 8)}… ≠ ${sessionId?.slice(0, 8)}…)`) : bad('session isolation', `sid2=${sid2}`);
  }

  sep('H6: malformed request line does not crash the process');
  {
    const rawResp = await new Promise(resolve => {
      const sock = net.connect(PORT, '127.0.0.1', () => sock.write('GET // HTTP/1.1\r\nHost: x\r\n\r\n'));
      let buf = '';
      sock.on('data', d => { buf += d; });
      sock.on('close', () => resolve(buf));
      sock.on('error', () => resolve(buf));
      setTimeout(() => { sock.destroy(); resolve(buf); }, 1500);
    });
    /400|Bad/.test(rawResp) ? ok('malformed request line → 400, no crash') : bad('raw malformed request', rawResp.slice(0, 80) || '(no response)');
    const alive = await fetch(`${BASE}/health`).then(r => r.ok).catch(() => false);
    alive ? ok('server still serving /health afterward') : bad('server crashed on malformed request', 'health unreachable');
  }

  sep('H7: DNS rebinding — foreign Host is refused');
  {
    const r = await rawRequest(PORT, { headers: { ...JSON_HEADERS, Host: `attacker.example:${PORT}` }, body: INIT });
    (r.status === 403 && /not allowed/.test(r.text) && !r.headers['mcp-session-id']) ? ok('Host attacker.example → 403, no session created') : bad('foreign Host', `${r.status} ${r.text.slice(0, 160)}`);
    const r2 = await rawRequest(PORT, { headers: { ...JSON_HEADERS, Host: `localhost:${PORT}` }, body: INIT });
    (r2.status === 200 && r2.headers['mcp-session-id']) ? ok('Host localhost → allowed') : bad('localhost Host', `${r2.status} ${r2.text.slice(0, 160)}`);
  }

  sep('H8: Origin — foreign web pages refused, local clients allowed');
  {
    const r = await rawRequest(PORT, { headers: { ...JSON_HEADERS, Host: `127.0.0.1:${PORT}`, Origin: 'https://attacker.example' }, body: INIT });
    r.status === 403 ? ok('Origin https://attacker.example → 403') : bad('foreign Origin', `${r.status} ${r.text.slice(0, 160)}`);
    const r2 = await rawRequest(PORT, { headers: { ...JSON_HEADERS, Host: `127.0.0.1:${PORT}`, Origin: 'null' }, body: INIT });
    r2.status === 403 ? ok("Origin 'null' (sandboxed page) → 403") : bad('null Origin', `${r2.status}`);
    const r3 = await rawRequest(PORT, { headers: { ...JSON_HEADERS, Host: `127.0.0.1:${PORT}`, Origin: 'http://localhost:6274' }, body: INIT });
    r3.status === 200 ? ok('Origin http://localhost:6274 (local inspector) → allowed') : bad('local Origin', `${r3.status} ${r3.text.slice(0, 160)}`);
  }

  sep('H9: tools over HTTP — folder policy + pack-URL guard');
  {
    const { call } = await openSession(PORT);
    const isRefused = (res, re) => JSON.stringify(res).match(re) && (res.result?.isError === true || res.error);
    let res = await call('load_knowledge_pack', { source: '/etc/hosts' });
    isRefused(res, /outside the folders/) ? ok('load_knowledge_pack /etc/hosts → refused') : bad('pack path outside roots', JSON.stringify(res).slice(0, 200));
    res = await call('load_knowledge_pack', { source: `http://127.0.0.1:${PORT}/health`, source_type: 'url' });
    isRefused(res, /private or reserved/) ? ok('load_knowledge_pack http://127.0.0.1/… → refused (no SSRF to local services)') : bad('pack URL to loopback', JSON.stringify(res).slice(0, 200));
    res = await call('inspect_context', { prompt: 'x', cwd: os.homedir(), skip_intent_resolution: true });
    isRefused(res, /outside the folders/) ? ok('inspect_context cwd=$HOME → refused') : bad('cwd outside roots', JSON.stringify(res).slice(0, 200));
    res = await call('inspect_context', { prompt: 'x', cwd: ROOT, skip_intent_resolution: true });
    const project = res.result?.structuredContent?.project;
    (project?.hasClaudeMd === true && /Use tabs/.test(project?.rulesMarkdown ?? '')) ? ok('inspect_context cwd inside CLARIFYPROMPT_ALLOWED_ROOTS → rules read') : bad('cwd inside roots', JSON.stringify(res).slice(0, 200));
    res = await call('register_platform', { id: 'sec-test-a', category: 'chat', label: 'A', description: 'a', instructions_file: '/etc/hosts' });
    isRefused(res, /outside the folders/) ? ok('register_platform instructions_file=/etc/hosts → refused') : bad('instructions_file absolute', JSON.stringify(res).slice(0, 200));
    res = await call('register_platform', { id: 'sec-test-b', category: 'chat', label: 'B', description: 'b', instructions_file: '../../../../../../etc/hosts' });
    isRefused(res, /outside the folders/) ? ok("register_platform instructions_file='../…/etc/hosts' → refused") : bad('instructions_file traversal', JSON.stringify(res).slice(0, 200));
    res = await call('register_platform', { id: 'sec-test-c', category: 'chat', label: 'C', description: 'c', instructions_file: 'sec-test-c.md' });
    (res.result && !res.result.isError) ? ok('register_platform instructions_file in the instructions folder → accepted') : bad('instructions_file inside', JSON.stringify(res).slice(0, 200));
  }
} catch (err) {
  bad('http test crashed', `${err.message}\nserver stderr:\n${serverErr.slice(0, 300)}`);
} finally {
  server.kill();
}

// ── Bearer token ─────────────────────────────────────────────────────────────
const TPORT = PORT + 1;
const tokenServer = spawnServer({
  CLARIFYPROMPT_TRANSPORT: 'streamable-http', CLARIFYPROMPT_HTTP_PORT: String(TPORT), CLARIFYPROMPT_HTTP_HOST: '127.0.0.1',
  CLARIFYPROMPT_HTTP_TOKEN: TOKEN, CLARIFYPROMPT_ALLOWED_HOSTS: 'clarify.internal',
});
try {
  await tokenServer.listening;
  sep('K1: bearer token required (CLARIFYPROMPT_HTTP_TOKEN)');
  const health = await rawRequest(TPORT, { method: 'GET', path: '/health', headers: { Host: `127.0.0.1:${TPORT}` } });
  health.status === 200 ? ok('/health needs no token (probes)') : bad('health', `${health.status}`);
  const none = await rawRequest(TPORT, { headers: { ...JSON_HEADERS, Host: `127.0.0.1:${TPORT}` }, body: INIT });
  (none.status === 401 && /Bearer/.test(none.headers['www-authenticate'] ?? '')) ? ok('no token → 401 + WWW-Authenticate: Bearer') : bad('no token', `${none.status} ${none.text.slice(0, 120)}`);
  const wrong = await rawRequest(TPORT, { headers: { ...JSON_HEADERS, Host: `127.0.0.1:${TPORT}`, Authorization: `Bearer ${'0'.repeat(64)}` }, body: INIT });
  wrong.status === 401 ? ok('wrong token → 401') : bad('wrong token', `${wrong.status}`);
  const s1 = await openSession(TPORT, { Authorization: `Bearer ${TOKEN}` });
  s1.sid ? ok('right token → session') : bad('right token', `${s1.init.status} ${s1.init.text.slice(0, 120)}`);
  if (s1.sid) {
    const noTokOnSession = await rawRequest(TPORT, { headers: { ...JSON_HEADERS, Host: `127.0.0.1:${TPORT}`, 'mcp-session-id': s1.sid }, body: { jsonrpc: '2.0', id: 5, method: 'tools/list', params: {} } });
    noTokOnSession.status === 401 ? ok('a known session id alone is not enough (token checked on every request)') : bad('session without token', `${noTokOnSession.status}`);
  }
  const named = await openSession(TPORT, { Authorization: `Bearer ${TOKEN}`, Host: `clarify.internal:${TPORT}` });
  named.sid ? ok('Host from CLARIFYPROMPT_ALLOWED_HOSTS → accepted') : bad('allowed host', `${named.init.status} ${named.init.text.slice(0, 120)}`);
  const foreign = await rawRequest(TPORT, { headers: { ...JSON_HEADERS, Host: `attacker.example:${TPORT}`, Authorization: `Bearer ${TOKEN}` }, body: INIT });
  foreign.status === 403 ? ok('a valid token does not bypass the Host check') : bad('token + foreign host', `${foreign.status}`);
} catch (err) {
  bad('token server', err.message.slice(0, 300));
} finally {
  tokenServer.proc.kill();
}

// ── Refuses to start when unsafe ─────────────────────────────────────────────
sep('R1: refuses to start on unsafe configuration');
for (const [label, env, re] of [
  ['0.0.0.0 without CLARIFYPROMPT_HTTP_TOKEN', { CLARIFYPROMPT_HTTP_HOST: '0.0.0.0' }, /Refusing to listen on 0\.0\.0\.0 without CLARIFYPROMPT_HTTP_TOKEN/],
  ['a token shorter than 32 characters', { CLARIFYPROMPT_HTTP_TOKEN: 'short' }, /at least 32 characters/],
  ['a relative CLARIFYPROMPT_ALLOWED_ROOTS entry', { CLARIFYPROMPT_ALLOWED_ROOTS: 'relative/dir' }, /must be absolute/],
]) {
  const sv = spawnServer({ CLARIFYPROMPT_TRANSPORT: 'streamable-http', CLARIFYPROMPT_HTTP_PORT: String(PORT + 2), CLARIFYPROMPT_HTTP_HOST: '127.0.0.1', ...env });
  const code = await Promise.race([sv.exited, new Promise(r => setTimeout(() => r('timeout'), 10_000))]);
  if (code === 'timeout') sv.proc.kill();
  (code !== 0 && code !== 'timeout' && re.test(sv.stderr()) && !/listening on/.test(sv.stderr()))
    ? ok(`${label} → exits with a clear error, never listens`)
    : bad(label, `exit=${code} stderr=${sv.stderr().slice(0, 200)}`);
}
await fs.rm(ROOT, { recursive: true, force: true });

console.log('');
if (failures === 0) console.log(C.g('✔ streamable-http transport smoke test passed.'));
else { console.log(C.r(`✖ http transport: ${failures} failure(s).`)); process.exitCode = 1; }
