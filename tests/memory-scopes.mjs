#!/usr/bin/env node

// Forgotten facts and unloaded packs must be gone, and one project's or session's
// memory must never reach another's prompts. Checks what is actually sent to the
// model. Real server processes (stdio and HTTP), stand-in LLM and embeddings.
//
// Usage: node tests/memory-scopes.mjs   (run `npm run build` first)

import { fileURLToPath } from 'node:url';
import { execFileSync, spawn } from 'node:child_process';
import * as path from 'node:path';
import * as os from 'node:os';
import * as fs from 'node:fs/promises';
import * as http from 'node:http';
import * as net from 'node:net';
import Database from 'better-sqlite3';
import * as sqliteVec from 'sqlite-vec';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let failures = 0;
const check = (cond, name, detail) => {
  if (cond) return console.log(`  \x1b[32m✔\x1b[0m ${name}`);
  failures++;
  console.log(`  \x1b[31m✖\x1b[0m ${name}`);
  if (detail) console.log(`      ${String(detail).replace(/\s+/g, ' ').slice(0, 300)}`);
};
const sep = t => console.log(`\n\x1b[36m━━━ ${t}\x1b[0m`);

// HOME is a git repository with its own remote, as with a dotfiles setup.
const HOME = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'clarify-scopes-')));
const git = (dir, ...args) => execFileSync('git', args, { cwd: dir, stdio: 'ignore' });
async function folder(name, { pkg, remote } = {}) {
  const dir = path.join(HOME, name);
  await fs.mkdir(path.join(dir, 'src'), { recursive: true });
  if (pkg) await fs.writeFile(path.join(dir, 'package.json'), JSON.stringify({ name: pkg }));
  if (remote) { git(dir, 'init', '-q'); git(dir, 'remote', 'add', 'origin', remote); }
  return dir;
}
git(HOME, 'init', '-q');
git(HOME, 'remote', 'add', 'origin', 'https://github.com/someone/dotfiles.git');

// Texts about the same topic get nearby vectors; `near` decides who is closest.
const sent = [];
const embed = text => {
  const v = Array(768).fill(0);
  v[/refund/i.test(text) ? 0 : 1] = 1;
  v[2] = Number(/near(\d+)/.exec(text)?.[1] ?? 0) / 100;
  return v;
};
const model = http.createServer((req, res) => {
  let body = '';
  req.on('data', c => (body += c));
  req.on('end', () => {
    res.setHeader('Content-Type', 'application/json');
    if (req.url.endsWith('/embeddings')) {
      const input = [JSON.parse(body).input].flat();
      return res.end(JSON.stringify({ data: input.map((t, index) => ({ index, embedding: embed(t) })) }));
    }
    if (!req.url.endsWith('/chat/completions')) { res.statusCode = 404; return res.end('{}'); }
    sent.push(body);
    const content = /extract/i.test(body) && /facts/i.test(body)
      ? JSON.stringify({ facts: [{ subject: 'refund', predicate: 'uses', object: 'LEARNED' }] })
      : 'Write a short friendly answer.';
    res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content }, finish_reason: 'stop' }] }));
  });
});
await new Promise(done => model.listen(0, '127.0.0.1', done));
const url = `http://127.0.0.1:${model.address().port}/v1`;
const env = data => ({
  PATH: process.env.PATH, HOME, CLARIFYPROMPT_HOME: path.join(HOME, data), CLARIFYPROMPT_TRACE: 'off',
  LLM_API_URL: url, LLM_MODEL: 'stand-in', EMBED_API_URL: url,
});

async function connect(data, cwd = HOME) {
  const client = new Client({ name: 'memory-scopes', version: '0' });
  await client.connect(new StdioClientTransport({
    command: process.execPath, args: [`${REPO_ROOT}/dist/index.js`], cwd, stderr: 'ignore', env: env(data),
  }));
  return client;
}
async function call(client, name, args) {
  const r = await client.callTool({ name, arguments: args });
  const text = r.content.map(c => c.text).join('');
  let json = {};
  try { json = JSON.parse(text); } catch { /* SDK validation error: plain text */ }
  return { error: !!r.isError, text, json };
}
const PROMPT = 'write a refund email';
/** Everything sent to the model for one request. */
async function ask(client, args = {}, tool = 'optimize_prompt') {
  sent.length = 0;
  const r = await call(client, tool, { prompt: PROMPT, category: 'chat', ...args });
  if (r.error) throw new Error(r.text);
  return sent.join('\n');
}
const remember = (client, object, args = {}) =>
  call(client, 'memory_remember', { subject: 'refund', predicate: 'is', object, ...args });
const pack = (client, name, body, args = {}) =>
  call(client, 'load_knowledge_pack', { source: `# Refund\n${body}\n`, source_type: 'inline', name, ...args });
const search = (client, args = {}) => call(client, 'memory_search', { query: PROMPT, limit: 25, ...args });

function openDb(data) {
  const db = new Database(path.join(HOME, data, 'memory', 'memory.db'), { fileMustExist: true });
  sqliteVec.load(db);
  return db;
}
const vectors = (data, kind) => {
  const db = openDb(data);
  try { return db.prepare('SELECT count(*) n FROM embeddings_768 WHERE kind = ?').get(kind).n; } finally { db.close(); }
};

const open = new Set();
const track = async p => { const c = await p; open.add(c); return c; };
let httpServer;
try {
  sep('F: forgotten means gone');
  {
    const c = await track(connect('forget'));
    const { json: f } = await remember(c, 'FORGET_ME');
    check((await ask(c)).includes('FORGET_ME'), 'a remembered fact reaches the model');
    await call(c, 'memory_forget', { id: f.id });
    check(!(await search(c)).text.includes('FORGET_ME'), 'after memory_forget, search does not find it');
    check(!(await ask(c)).includes('FORGET_ME'), 'after memory_forget, it is not sent to the model');
    check(vectors('forget', 'fact') === 0, 'its search entry is deleted');

    // Facts forgotten by an older version still have their search entry.
    await remember(c, 'FORGOTTEN_BEFORE_UPGRADE');
    const db = openDb('forget');
    db.prepare('UPDATE facts SET invalidated_at = 1 WHERE object_text = ?').run('FORGOTTEN_BEFORE_UPGRADE');
    db.close();
    check(!(await search(c)).text.includes('FORGOTTEN_BEFORE_UPGRADE') && !(await ask(c)).includes('FORGOTTEN_BEFORE_UPGRADE'),
      'a fact forgotten before the upgrade is gone too');

    const o = await call(c, 'optimize_prompt', { prompt: PROMPT, category: 'chat', session_id: 's1' });
    await new Promise(done => setTimeout(done, 300)); // memory persistence runs after the reply
    await call(c, 'save_outcome', { optimization_id: o.json.id, session_id: 's1', verdict: 'accepted' });
    check((await ask(c, { session_id: 's1' })).includes('LEARNED'), 'a fact learned from an accepted result is used in that session');
    check(!(await ask(c, { session_id: 's2' })).includes('LEARNED'), 'but not in another session');
    await call(c, 'save_outcome', { optimization_id: o.json.id, session_id: 's1', verdict: 'rejected' });
    const learned = (await call(c, 'memory_search', { query: PROMPT, scope: 'session:s1' })).text;
    check(!learned.includes('LEARNED'), 'rejecting the result removes what was learned from it', learned);
  }

  sep('U: unloaded and replaced packs');
  {
    const c = await track(connect('packs'));
    const { json: p } = await pack(c, 'policy', 'OLD_TEXT near1');
    await pack(c, 'policy', 'NEW_TEXT near2');
    let s = await ask(c);
    check(s.includes('NEW_TEXT') && !s.includes('OLD_TEXT'), 'reloading a pack replaces its text');
    check(vectors('packs', 'pack_chunk') === 1, 'no search entries are left from the old copy');
    const packs = (await call(c, 'list_packs', {})).json.packs;
    check(packs.length === 1 && packs[0].id !== p.pack.id, 'one copy is listed');
    await call(c, 'unload_pack', { id: packs[0].id });
    check(!(await ask(c)).includes('NEW_TEXT') && vectors('packs', 'pack_chunk') === 0, 'an unloaded pack is gone');
  }

  sep('P: projects are kept apart');
  {
    const alpha = await folder('alpha', { pkg: 'alpha' });
    const beta = await folder('beta', { pkg: 'beta' });
    const c = await track(connect('projects'));
    await remember(c, 'ALPHA_FACT', { scope: 'project:alpha' });
    await pack(c, 'alpha-pack', 'ALPHA_PACK', { scope: 'project:alpha' });
    await remember(c, 'GENERAL_FACT near90');
    let s = await ask(c, { cwd: alpha });
    check(s.includes('ALPHA_FACT') && s.includes('ALPHA_PACK') && s.includes('GENERAL_FACT'), 'in alpha: its fact, its pack and general memory are used');
    s = await ask(c, { cwd: beta });
    check(!s.includes('ALPHA_') && s.includes('GENERAL_FACT'), 'in beta: only general memory is used');
    check(!(await ask(c)).includes('ALPHA_'), 'outside any project: nothing of alpha is used');
    for (const [tool, extra] of [
      ['ground_prompt', { sources: [{ label: 'note', body: 'Be kind.' }] }],
      ['compose_prompt', { pre_clarify: 'never' }],
      ['compose_prompt', { pre_clarify: 'never', sources: [{ label: 'note', body: 'Be kind.' }] }],
    ]) {
      const there = await ask(c, { cwd: alpha, ...extra }, tool);
      const here = await ask(c, { cwd: beta, ...extra }, tool);
      check(there.includes('ALPHA_') && !here.includes('ALPHA_'), `${tool}${extra.sources && tool[0] === 'c' ? ' with sources' : ''} keeps them apart too`);
    }
    check((await search(c, { cwd: alpha })).text.includes('ALPHA_FACT'), 'memory_search in alpha finds it');
    check(!(await search(c, { cwd: beta })).text.includes('ALPHA_'), 'memory_search in beta does not');
    check((await search(c, { cwd: beta, scope: 'project:alpha' })).text.includes('ALPHA_FACT'), 'unless alpha is named');

    // Hidden entries that match better must not use up the result limit.
    for (let i = 0; i < 12; i++) await remember(c, `ALPHA_CROWD${i} near0`, { scope: 'project:alpha' });
    check((await ask(c, { cwd: beta })).includes('GENERAL_FACT'), "another project's closer matches don't crowd out general memory");

    const note = (await remember(c, 'ELSEWHERE', { scope: 'project:alpha', cwd: beta })).json.message;
    check(/only while working in the project named 'alpha'/.test(note) && /'beta'/.test(note), 'saving for another project says when it will be used', note);
  }

  sep('N: plain `project` means this project');
  {
    const c = await track(connect('plain'));
    // Two clients, same starter template, so the same package name.
    const one = await folder('client-one/web', { pkg: 'my-app', remote: 'https://user:SECRET@github.com/One/Web.git' });
    const two = await folder('client-two/web', { pkg: 'my-app', remote: 'https://github.com/two/web.git' });
    const clone = await folder('one-again', { remote: 'git@github.com:one/web.git' });
    const r = await pack(c, 'rules', 'ONE_PACK', { scope: 'project', cwd: one });
    await pack(c, 'rules', 'TWO_PACK', { scope: 'project', cwd: two });
    check(r.json.pack?.scope === 'project:github.com/one/web' && !r.text.includes('SECRET'), 'it is stored under the git remote, without credentials', r.text);
    const [s1, s2] = [await ask(c, { cwd: one }), await ask(c, { cwd: two })];
    check(s1.includes('ONE_PACK') && !s1.includes('TWO_PACK') && s2.includes('TWO_PACK') && !s2.includes('ONE_PACK'),
      'two projects with the same package name stay apart');
    check((await ask(c, { cwd: path.join(one, 'src') })).includes('ONE_PACK'), 'it works from a subfolder');
    check((await ask(c, { cwd: clone })).includes('ONE_PACK'), 'and from another clone of the same repository');

    const plain = await folder('no-git-a');
    const other = await folder('no-git-b');
    await remember(c, 'NO_GIT_FACT', { scope: 'project', cwd: plain });
    check((await ask(c, { cwd: plain })).includes('NO_GIT_FACT') && !(await ask(c, { cwd: other })).includes('NO_GIT_FACT'),
      'folders without git stay apart, even when the home folder is a git repository');
    const listed = await call(c, 'memory_search', { scope: 'project', cwd: plain });
    check(listed.text.includes('NO_GIT_FACT'), 'memory_search lists them with scope `project`', listed.text);
    check((await call(c, 'list_packs', { scope: 'project', cwd: one })).json.count === 1, 'so does list_packs');

    const before = (await call(c, 'list_packs', {})).json.count;
    const none = await pack(c, 'lost', 'LOST', { scope: 'project' });
    check(none.error && /No project found/.test(none.text) && (await call(c, 'list_packs', {})).json.count === before,
      'outside a project it is refused, and nothing is saved', none.text);
    const typo = await remember(c, 'TYPO', { scope: 'global' });
    check(typo.error && /Unknown scope/.test(typo.text), 'an unknown scope is refused', typo.text);

    const inside = await track(connect('inside', one));
    await pack(inside, 'rules', '---\nscope: project\n---\nX', { scope: undefined });
    await remember(inside, 'SERVER_FOLDER', { scope: 'project' });
    check((await ask(inside)).includes('SERVER_FOLDER'), "without `cwd`, the server's own folder is the project");
  }

  sep('S: plain `session` means this connection');
  {
    const a = await track(connect('session'));
    await pack(a, 'temp', 'SESSION_PACK', { scope: 'session' });
    check((await ask(a)).includes('SESSION_PACK'), 'used on the same connection');
    check((await ask(a, { pre_clarify: 'never' }, 'compose_prompt')).includes('SESSION_PACK'), 'also by compose_prompt');
    const b = await track(connect('session'));
    check(!(await ask(b)).includes('SESSION_PACK'), 'gone after a restart');

    const port = await new Promise(done => {
      const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => done(port)); });
    });
    httpServer = spawn(process.execPath, [`${REPO_ROOT}/dist/index.js`], {
      cwd: HOME, stdio: 'ignore',
      env: { ...env('http'), CLARIFYPROMPT_TRANSPORT: 'streamable-http', CLARIFYPROMPT_HTTP_PORT: String(port) },
    });
    for (let i = 0; i < 100; i++) {
      if (await fetch(`http://127.0.0.1:${port}/health`).then(r => r.ok, () => false)) break;
      await new Promise(done => setTimeout(done, 100));
    }
    const viaHttp = async () => {
      const client = new Client({ name: 'memory-scopes', version: '0' });
      await client.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${port}/mcp`)));
      return client;
    };
    const [x, y] = [await track(viaHttp()), await track(viaHttp())];
    await remember(x, 'HTTP_SESSION_FACT', { scope: 'session' });
    check((await ask(x)).includes('HTTP_SESSION_FACT') && !(await ask(y)).includes('HTTP_SESSION_FACT'), 'two people on one HTTP server stay apart');
  }
} finally {
  await Promise.all([...open].map(c => c.close().catch(() => {})));
  httpServer?.kill();
  model.close();
  await fs.rm(HOME, { recursive: true, force: true });
}

console.log('');
if (failures === 0) console.log('\x1b[32m✔ Memory scope checks passed.\x1b[0m');
else { console.log(`\x1b[31m✖ memory scopes: ${failures} failure(s).\x1b[0m`); process.exitCode = 1; }
