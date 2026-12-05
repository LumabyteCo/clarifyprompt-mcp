#!/usr/bin/env node

// Security checks for the HTTP transports' building blocks (no LLM, no network
// beyond loopback): the Host/Origin + bearer-token guard, the HTTP-mode folder
// policy for tool-supplied paths, the public-address-only pack fetcher, and the
// trace `day` validation. The end-to-end wiring is covered in
// tests/http-transport.mjs and tests/a2a-transport.mjs.
//
// Usage: node tests/http-security.mjs   (run `npm run build` first)

import { fileURLToPath } from 'node:url';
import * as path from 'node:path';
import * as os from 'node:os';
import * as fs from 'node:fs/promises';
import * as http from 'node:http';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = `${REPO_ROOT}/dist`;

let failures = 0;
const C = { g: s => `\x1b[32m${s}\x1b[0m`, r: s => `\x1b[31m${s}\x1b[0m`, d: s => `\x1b[90m${s}\x1b[0m`, c: s => `\x1b[36m${s}\x1b[0m` };
const sep = t => console.log(`\n${C.c('━━━ ' + t + ' ' + '━'.repeat(Math.max(0, 56 - t.length)))}`);
const ok = n => console.log(`  ${C.g('✔')} ${n}`);
const bad = (n, d) => { failures++; console.log(`  ${C.r('✖')} ${n}`); if (d) console.log(C.d(`      ${d}`)); };
const check = (cond, name, detail) => (cond ? ok(name) : bad(name, detail));

async function rejects(fn, pattern) {
  try { await fn(); return { rejected: false, message: '(resolved)' }; }
  catch (err) { return { rejected: pattern.test(err.message), message: err.message }; }
}
async function resolves(fn) {
  try { await fn(); return { resolved: true, message: '' }; }
  catch (err) { return { resolved: false, message: err.message }; }
}

// Isolated data home + local tracing, set before any engine module caches paths.
const TMP = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'clarify-sec-')));
process.env.CLARIFYPROMPT_HOME = path.join(TMP, 'home');
process.env.CLARIFYPROMPT_TRACE = 'local';
process.env.LLM_API_URL ||= 'http://localhost:11434/v1';
process.env.LLM_MODEL ||= 'dummy';

const guard = await import(`${DIST}/security/httpGuard.js`);
const policy = await import(`${DIST}/security/policy.js`);
const safeFetch = await import(`${DIST}/security/safeFetch.js`);

const TOKEN = 'a'.repeat(64);
const fakeReq = (headers) => ({ headers });

// ─────────────────────────────────────────────────────────────────────────────
sep('G1: guard config — refuses unsafe setups at startup');
{
  let r = await rejects(() => guard.resolveHttpGuardConfig({}, '0.0.0.0'), /CLARIFYPROMPT_HTTP_TOKEN/);
  check(r.rejected, '0.0.0.0 without a token refuses to start', r.message);
  r = await rejects(() => guard.resolveHttpGuardConfig({}, '192.168.1.20'), /CLARIFYPROMPT_HTTP_TOKEN/);
  check(r.rejected, 'a LAN address without a token refuses to start', r.message);
  r = await rejects(() => guard.resolveHttpGuardConfig({ CLARIFYPROMPT_HTTP_TOKEN: 'short' }, '127.0.0.1'), /at least 32/);
  check(r.rejected, 'a token under 32 characters is refused', r.message);
  r = await rejects(() => guard.resolveHttpGuardConfig({ CLARIFYPROMPT_ALLOWED_HOSTS: 'ok.example, bad host/x' }, '127.0.0.1'), /invalid entry/);
  check(r.rejected, 'an invalid CLARIFYPROMPT_ALLOWED_HOSTS entry is refused', r.message);
  r = await rejects(() => guard.resolveHttpGuardConfig({ CLARIFYPROMPT_ALLOWED_HOSTS: '0.0.0.0' }, '127.0.0.1'), /invalid entry/);
  check(r.rejected, 'a wildcard address in CLARIFYPROMPT_ALLOWED_HOSTS is refused', r.message);

  for (const host of ['127.0.0.1', 'localhost', '::1', '127.0.0.53']) {
    let threw = false;
    try { guard.resolveHttpGuardConfig({}, host); } catch { threw = true; }
    check(!threw, `loopback bind '${host}' may run without a token`);
  }
  let threw = false;
  try { guard.resolveHttpGuardConfig({ CLARIFYPROMPT_HTTP_TOKEN: TOKEN }, '0.0.0.0'); } catch { threw = true; }
  check(!threw, '0.0.0.0 with a long token starts');

  const cfg = guard.resolveHttpGuardConfig({ CLARIFYPROMPT_HTTP_TOKEN: TOKEN, CLARIFYPROMPT_ALLOWED_HOSTS: 'Clarify.Internal:3000, [fd00::5]' }, '0.0.0.0');
  const names = [...cfg.allowedHostnames];
  check(!names.includes('0.0.0.0'), 'the wildcard bind address is not an allowed Host', names.join(','));
  check(names.includes('clarify.internal') && names.includes('[fd00::5]'), 'extra hosts are normalized (case, port, IPv6 brackets)', names.join(','));
}

// ─────────────────────────────────────────────────────────────────────────────
sep('G2: guard — Host / Origin allowlist (DNS rebinding)');
{
  const cfg = guard.resolveHttpGuardConfig({}, '127.0.0.1');
  const verdict = (h) => guard.checkRequest(fakeReq(h), cfg);
  check(verdict({ host: '127.0.0.1:3000' }) === null, 'Host 127.0.0.1:3000 passes');
  check(verdict({ host: 'localhost:3000' }) === null, 'Host localhost:3000 passes');
  check(verdict({ host: '[::1]:3000' }) === null, 'Host [::1]:3000 passes');
  check(verdict({ host: 'LOCALHOST:3000' }) === null, 'Host matching is case-insensitive');
  check(verdict({ host: 'attacker.example:3000' })?.status === 403, 'rebinding Host attacker.example:3000 → 403');
  check(verdict({ host: '127.0.0.1.nip.io:3000' })?.status === 403, 'look-alike Host 127.0.0.1.nip.io → 403');
  check(verdict({})?.status === 403, 'missing Host → 403');
  check(verdict({ host: 'user@localhost:3000' })?.status === 403, 'Host with userinfo → 403');
  check(verdict({ host: '127.0.0.1:3000', origin: 'http://attacker.example:3000' })?.status === 403, 'foreign Origin → 403');
  check(verdict({ host: '127.0.0.1:3000', origin: 'null' })?.status === 403, "opaque Origin 'null' → 403");
  check(verdict({ host: '127.0.0.1:3000', origin: 'file://' })?.status === 403, 'file:// Origin → 403');
  check(verdict({ host: '127.0.0.1:3000', origin: 'http://localhost:6274' }) === null, 'local browser client Origin (e.g. MCP Inspector) passes');
}

// ─────────────────────────────────────────────────────────────────────────────
sep('G3: guard — bearer token');
{
  const cfg = guard.resolveHttpGuardConfig({ CLARIFYPROMPT_HTTP_TOKEN: TOKEN }, '127.0.0.1');
  const host = '127.0.0.1:3000';
  const noAuth = guard.checkRequest(fakeReq({ host }), cfg);
  check(noAuth?.status === 401 && /Bearer/.test(noAuth.headers?.['WWW-Authenticate'] ?? ''), 'no token → 401 with WWW-Authenticate: Bearer', JSON.stringify(noAuth));
  check(guard.checkRequest(fakeReq({ host, authorization: `Bearer ${'b'.repeat(64)}` }), cfg)?.status === 401, 'wrong token → 401');
  check(guard.checkRequest(fakeReq({ host, authorization: `Basic ${TOKEN}` }), cfg)?.status === 401, 'non-Bearer scheme → 401');
  check(guard.checkRequest(fakeReq({ host, authorization: `Bearer ${TOKEN}x` }), cfg)?.status === 401, 'token with extra characters → 401');
  check(guard.checkRequest(fakeReq({ host, authorization: `Bearer ${TOKEN}` }), cfg) === null, 'right token passes');
  check(guard.checkRequest(fakeReq({ host, authorization: `bearer  ${TOKEN}` }), cfg) === null, 'scheme is case-insensitive');
  check(guard.checkRequest(fakeReq({ host }), cfg, { requireToken: false }) === null, 'requireToken:false skips only the token');
  check(guard.checkRequest(fakeReq({ host: 'attacker.example', authorization: `Bearer ${TOKEN}` }), cfg)?.status === 403, 'a valid token does not bypass the Host check');
}

// ─────────────────────────────────────────────────────────────────────────────
sep('P1: folder policy for tool-supplied paths');
const ROOT = path.join(TMP, 'allowed');
const OUTSIDE = path.join(TMP, 'outside');
await fs.mkdir(path.join(ROOT, 'proj'), { recursive: true });
await fs.mkdir(OUTSIDE, { recursive: true });
await fs.writeFile(path.join(ROOT, 'proj', 'CLAUDE.md'), '# rules\n');
await fs.writeFile(path.join(OUTSIDE, 'secret.txt'), 'secret\n');
await fs.symlink(OUTSIDE, path.join(ROOT, 'escape'));
await fs.writeFile(path.join(ROOT, '..notparent.md'), 'x');
try {
  check(!policy.httpPolicyActive(), 'stdio default: policy inactive');
  check(await policy.resolveAllowedPath('/etc/hosts', { what: 'x' }) === '/etc/hosts', 'stdio: paths pass through unchanged');

  let r = await rejects(() => policy.activateHttpPolicy(['relative/dir']), /absolute/);
  check(r.rejected, 'relative root refused at startup', r.message);
  r = await rejects(() => policy.activateHttpPolicy([path.join(TMP, 'nope')]), /does not exist/);
  check(r.rejected, 'missing root refused at startup', r.message);

  await policy.activateHttpPolicy([ROOT]);
  check(policy.httpPolicyActive(), 'HTTP policy active');

  const inside = await policy.resolveAllowedPath(path.join(ROOT, 'proj'), { what: 'cwd' });
  check(inside === path.join(ROOT, 'proj'), 'folder inside the root is allowed', inside);
  check(await policy.resolveAllowedPath(path.join(ROOT, '..notparent.md'), { what: 'f' }) === path.join(ROOT, '..notparent.md'), "a file named '..something' inside the root is allowed");

  r = await rejects(() => policy.resolveAllowedPath(path.join(OUTSIDE, 'secret.txt'), { what: 'Knowledge pack path' }), /outside the folders/);
  check(r.rejected, 'existing file outside the root → refused', r.message);
  const outsideMissing = await rejects(() => policy.resolveAllowedPath(path.join(OUTSIDE, 'nope.txt'), { what: 'Knowledge pack path' }), /outside the folders/);
  check(outsideMissing.rejected, 'missing file outside the root → same refusal (no existence probe)', outsideMissing.message);
  r = await rejects(() => policy.resolveAllowedPath(path.join(ROOT, '..', 'outside', 'secret.txt'), { what: 'x' }), /outside the folders/);
  check(r.rejected, "'..' climbing out of the root → refused", r.message);
  r = await rejects(() => policy.resolveAllowedPath(path.join(ROOT, 'escape', 'secret.txt'), { what: 'x' }), /outside the folders/);
  check(r.rejected, 'symlink inside the root pointing outside → refused', r.message);
  r = await rejects(() => policy.resolveAllowedPath(path.join(ROOT, 'escape', 'new.md'), { what: 'x', allowMissing: true }), /outside the folders/);
  check(r.rejected, 'not-yet-existing file under an escaping symlink → refused', r.message);
  r = await rejects(() => policy.resolveAllowedPath(path.join(ROOT, 'missing.md'), { what: 'x' }), /does not exist/);
  check(r.rejected, 'missing file inside the root → "does not exist"', r.message);
  const later = await policy.resolveAllowedPath(path.join(ROOT, 'later.md'), { what: 'x', allowMissing: true });
  check(later === path.join(ROOT, 'later.md'), 'allowMissing: a future file inside the root is accepted', later);
  const extra = await policy.resolveAllowedPath(path.join(OUTSIDE, 'secret.txt'), { what: 'x', extraRoots: [OUTSIDE] });
  check(extra === path.join(OUTSIDE, 'secret.txt'), 'extraRoots widen the allowlist for one call', extra);

  // ConfigStore.assertInstructionsFileAllowed — relative paths start in the instructions folder.
  const { ConfigStore } = await import(`${DIST}/engine/config/persistence.js`);
  const store = new ConfigStore();
  r = await rejects(() => store.assertInstructionsFileAllowed('/etc/hosts'), /outside the folders/);
  check(r.rejected, 'instructions_file absolute path outside → refused', r.message);
  r = await rejects(() => store.assertInstructionsFileAllowed('../../../../../../etc/hosts'), /outside the folders/);
  check(r.rejected, "instructions_file '../' out of the instructions folder → refused", r.message);
  let a = await resolves(() => store.assertInstructionsFileAllowed('midjourney.md'));
  check(a.resolved, 'instructions_file inside the instructions folder (not created yet) → accepted', a.message);
  a = await resolves(() => store.assertInstructionsFileAllowed(path.join(ROOT, 'proj', 'CLAUDE.md')));
  check(a.resolved, 'instructions_file under CLARIFYPROMPT_ALLOWED_ROOTS → accepted', a.message);

  // buildContextBundle — the single choke point for every tool's `cwd`.
  const { buildContextBundle } = await import(`${DIST}/engine/context/bundle.js`);
  r = await rejects(() => buildContextBundle({ prompt: 'x', cwd: OUTSIDE, skipIntentResolution: true }), /outside the folders/);
  check(r.rejected, 'cwd outside the root → refused before any file is read', r.message);
  const bundle = await buildContextBundle({ prompt: 'x', cwd: path.join(ROOT, 'proj'), skipIntentResolution: true });
  check(bundle.project?.hasClaudeMd === true, 'cwd inside the root → workspace rules still read', JSON.stringify(bundle.project).slice(0, 160));
} finally {
  policy.deactivateHttpPolicy();
}

// ─────────────────────────────────────────────────────────────────────────────
sep('F1: pack URLs — public addresses only');
{
  const cases = {
    '8.8.8.8': true, '2606:4700::1111': true, '::ffff:8.8.8.8': true, '64:ff9b::808:808': true,
    '127.0.0.1': false, '10.0.0.1': false, '172.16.5.4': false, '192.168.1.1': false, '100.64.0.1': false,
    '169.254.169.254': false, '0.0.0.0': false, '255.255.255.255': false, '224.0.0.1': false,
    '::1': false, '::': false, '::ffff:127.0.0.1': false, '64:ff9b::a00:1': false, 'fd00::1': false,
    'fe80::1': false, '2002:7f00:1::1': false, 'ff02::1': false, 'example.com': false,
  };
  const wrong = Object.entries(cases).filter(([a, want]) => safeFetch.isPublicAddress(a) !== want);
  check(wrong.length === 0, `isPublicAddress classifies ${Object.keys(cases).length} addresses correctly`, wrong.map(([a]) => a).join(', '));
}

const hits = [];
const local = http.createServer((req, res) => {
  hits.push(req.url);
  const port = local.address().port;
  if (req.url === '/pack') { res.writeHead(200, { 'Content-Type': 'text/markdown' }); res.end('# pack\nbody\n'); return; }
  if (req.url === '/hop') { res.writeHead(302, { Location: '/pack' }); res.end(); return; }
  if (req.url === '/to-private') { res.writeHead(302, { Location: `http://127.0.0.2:${port}/pack` }); res.end(); return; }
  if (req.url === '/to-file') { res.writeHead(302, { Location: 'file:///etc/hosts' }); res.end(); return; }
  if (req.url === '/loop') { res.writeHead(302, { Location: '/loop' }); res.end(); return; }
  if (req.url === '/big') { res.writeHead(200); res.end('x'.repeat(2048)); return; }
  res.writeHead(404); res.end();
});
await new Promise(r => local.listen(0, '127.0.0.1', r));
const LP = local.address().port;
// Tests stand in a "public" 127.0.0.1 so a local server can play the internet.
const only127001 = (a) => a === '127.0.0.1';
try {
  let r = await rejects(() => safeFetch.fetchPublicText(`http://127.0.0.1:${LP}/pack`), /private or reserved/);
  check(r.rejected, 'literal 127.0.0.1 URL → refused', r.message);
  r = await rejects(() => safeFetch.fetchPublicText(`http://[::1]:${LP}/pack`), /private or reserved/);
  check(r.rejected, 'literal [::1] URL → refused', r.message);
  r = await rejects(() => safeFetch.fetchPublicText('http://169.254.169.254/latest/meta-data/'), /private or reserved/);
  check(r.rejected, 'cloud metadata address → refused', r.message);
  const before = hits.length;
  r = await rejects(() => safeFetch.fetchPublicText(`http://localhost:${LP}/pack`), /private or reserved/);
  check(r.rejected && hits.length === before, 'name resolving to loopback (localhost) → refused at DNS time, never connects', r.message);
  r = await rejects(() => safeFetch.fetchPublicText('file:///etc/hosts'), /Only http\(s\)/);
  check(r.rejected, 'file:// URL → refused', r.message);

  const text = await safeFetch.fetchPublicText(`http://127.0.0.1:${LP}/hop`, { isAllowedAddress: only127001 });
  check(text.startsWith('# pack'), 'allowed host + same-host redirect → fetched', text.slice(0, 40));
  r = await rejects(() => safeFetch.fetchPublicText(`http://127.0.0.1:${LP}/to-private`, { isAllowedAddress: only127001 }), /private or reserved/);
  check(r.rejected, 'redirect to a blocked address → refused', r.message);
  r = await rejects(() => safeFetch.fetchPublicText(`http://127.0.0.1:${LP}/to-file`, { isAllowedAddress: only127001 }), /Only http\(s\)/);
  check(r.rejected, 'redirect to file:// → refused', r.message);
  r = await rejects(() => safeFetch.fetchPublicText(`http://127.0.0.1:${LP}/loop`, { isAllowedAddress: only127001, maxRedirects: 3 }), /Too many redirects/);
  check(r.rejected, 'redirect loop → stops after maxRedirects', r.message);
  r = await rejects(() => safeFetch.fetchPublicText(`http://127.0.0.1:${LP}/big`, { isAllowedAddress: only127001, maxBytes: 1024 }), /larger than/);
  check(r.rejected, 'oversized body → refused', r.message);
  r = await rejects(() => safeFetch.fetchPublicText(`http://127.0.0.1:${LP}/missing`, { isAllowedAddress: only127001 }), /HTTP 404/);
  check(r.rejected, 'non-2xx → error with status', r.message);
} finally {
  local.close();
}

// ─────────────────────────────────────────────────────────────────────────────
sep('T1: trace day stays a date');
{
  const { TraceWriter } = await import(`${DIST}/engine/trace/writer.js`);
  const tw = new TraceWriter();
  const r = await rejects(() => tw.readDay('../../../etc/x'), /YYYY-MM-DD/);
  check(r.rejected, "readDay('../../../etc/x') → refused", r.message);
  const ok1 = await tw.readDay('2026-01-01');
  check(Array.isArray(ok1) && ok1.length === 0, 'readDay with a real date still works (empty day → [])');
}

await fs.rm(TMP, { recursive: true, force: true });
console.log('');
if (failures === 0) console.log(C.g('✔ HTTP security checks passed.'));
else { console.log(C.r(`✖ http security: ${failures} failure(s).`)); process.exitCode = 1; }
