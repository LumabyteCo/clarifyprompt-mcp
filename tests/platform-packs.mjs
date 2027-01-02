#!/usr/bin/env node

// Deterministic coverage for the platform knowledge layer (Phase 0).
//
// Locks the invariants that used to drift silently:
//   1. the generated fallback snapshot is current with packs/platforms/*.yaml
//   2. every pack entry parses, with string-only syntax hints (a YAML `key: v`
//      line used to become an object and be dropped at load time)
//   3. currency metadata (verifiedAt/source) survives loading and reaches
//      list_options + the platform resource
//   4. the three currency states are honest ("review due" never means "stale")
//   5. category flags survive the generated fallback
//   6. strategy guidance no longer contradicts the packs on known version facts
//
// No LLM / embeddings required. Run `npm run build` first.
//
// Usage: node tests/platform-packs.mjs

import { fileURLToPath } from 'node:url';
import * as _path from 'node:path';
const REPO_ROOT = _path.resolve(_path.dirname(fileURLToPath(import.meta.url)), '..');
import { spawn, spawnSync } from 'node:child_process';
import * as path from 'node:path';
import * as os from 'node:os';
import * as fs from 'node:fs/promises';

const DIST = `${REPO_ROOT}/dist`;
const PACKS_DIR = path.join(REPO_ROOT, 'packs', 'platforms');

// Keep the deterministic reads away from the maintainer's real config store.
process.env.CLARIFYPROMPT_HOME ??= path.join(os.tmpdir(), 'clarify-packs-home');
process.env.CLARIFYPROMPT_DATA_DIR ??= path.join(os.tmpdir(), 'clarify-packs-data');
process.env.CLARIFYPROMPT_SUPPRESS_LEGACY_WARN ??= '1';

const C = { g: s => `\x1b[32m${s}\x1b[0m`, r: s => `\x1b[31m${s}\x1b[0m`, d: s => `\x1b[90m${s}\x1b[0m`, c: s => `\x1b[36m${s}\x1b[0m` };
let failures = 0;
function sep(t) { console.log(`\n${C.c('━━━ ' + t + ' ' + '━'.repeat(Math.max(0, 64 - t.length)))}`); }
function ok(n) { console.log(`  ${C.g('✔')} ${n}`); }
function bad(n, d) { failures++; console.log(`  ${C.r('✖')} ${n}`); if (d) console.log(C.d(`      ${d}`)); }
function kv(k, v) { console.log(`  ${C.d(k + ':')} ${v}`); }
function check(cond, name, detail) { cond ? ok(name) : bad(name, detail); }

// --- Part A: generated snapshot + pure currency logic -------------------------

sep('A1. generated fallback snapshot is current');
{
  const run = spawnSync(process.execPath, ['scripts/gen-platform-fallback.mjs', '--check'], {
    cwd: REPO_ROOT, encoding: 'utf-8',
  });
  kv('check:packs exit', run.status);
  check(run.status === 0, 'snapshot matches packs/platforms/*.yaml',
    (run.stderr || run.stdout || '').trim().split('\n').slice(0, 4).join('\n'));
}

const { CATEGORIES, getCategoryById, getPlatformsForCategory, getPlatformById } = await import(`${DIST}/engine/config/categories.js`);
const { platformCurrency, normalizeVerifiedAt, reviewDueDays } = await import(`${DIST}/engine/config/currency.js`);
const { loadCategoriesFromPacks } = await import(`${DIST}/engine/config/platformLoader.js`);

sep('A2. packs parse with string-only syntax hints');
{
  const yaml = (await import('js-yaml')).default;
  const files = (await fs.readdir(PACKS_DIR)).filter(f => f.endsWith('.yaml')).sort();
  kv('pack files', files.join(' '));
  let platformCount = 0;
  let hintCount = 0;
  const badHints = [];
  for (const file of files) {
    const parsed = yaml.load(await fs.readFile(path.join(PACKS_DIR, file), 'utf-8'));
    for (const p of parsed.platforms ?? []) {
      platformCount++;
      (p.syntaxHints ?? []).forEach((h, i) => {
        hintCount++;
        if (typeof h !== 'string') badHints.push(`${file}:${p.id}[${i}]`);
      });
    }
  }
  kv('platforms / hints', `${platformCount} / ${hintCount}`);
  check(badHints.length === 0, 'every syntax hint is a string (no YAML mapping leak)', badHints.join(', '));
  check(platformCount >= 60, `platform count sane (${platformCount} ≥ 60)`);
}

sep('A3. metadata survives loading');
{
  const mj = getPlatformById('image', 'midjourney');
  kv('midjourney.verifiedAt', mj?.verifiedAt);
  kv('midjourney.source', mj?.source);
  check(mj?.verifiedAt === '2026-10-05', 'verifiedAt reaches the runtime config');
  check(mj?.source === 'docs.midjourney.com', 'source reaches the runtime config');

  const loaded = loadCategoriesFromPacks();
  const yamlImage = loaded.find(c => c.id === 'image');
  const yamlMj = yamlImage?.platforms?.find(p => p.id === 'midjourney');
  check(yamlMj?.verifiedAt === '2026-10-05', 'loader preserves verifiedAt from YAML');
  check((yamlMj?.instructions ?? '').includes('Platform-Specific Guidance for MIDJOURNEY'),
    'loader preserves pack instructions');
  check(loaded.length === CATEGORIES.length, `all ${CATEGORIES.length} category packs load`);
}

sep('A4. currency states are honest');
{
  const now = Date.parse('2026-12-13T00:00:00Z');
  const fresh = platformCurrency({ verifiedAt: '2026-12-01' }, now);
  check(fresh.status === 'verified' && fresh.reviewDue === false, 'recent date → verified');
  kv('ageDays', fresh.ageDays);

  const due = platformCurrency({ verifiedAt: '2026-01-01' }, now);
  check(due.status === 'review-due' && due.reviewDue === true, 'old date → review-due (not "stale")');
  kv('ageDays', due.ageDays);

  const none = platformCurrency({}, now);
  check(none.status === 'unverified' && none.reviewDue === false, 'no date → unverified, not review-due');

  const invalid = platformCurrency({ verifiedAt: '2026-02-31' }, now);
  check(invalid.status === 'unverified', 'impossible calendar date → unverified');
  check(normalizeVerifiedAt('2026-10-05') === '2026-10-05', 'normalize accepts YYYY-MM-DD');
  check(normalizeVerifiedAt('2026-2-3') === undefined, 'normalize rejects non-padded date');
  check(normalizeVerifiedAt('yesterday') === undefined, 'normalize rejects prose');
  kv('review window (days)', reviewDueDays());
}

sep('A5. verified dates are not in the future');
{
  const tomorrow = Date.now() + 86_400_000;
  const offenders = [];
  for (const c of CATEGORIES) {
    for (const p of c.platforms ?? []) {
      if (p.verifiedAt && Date.parse(`${p.verifiedAt}T00:00:00Z`) > tomorrow) offenders.push(`${c.id}/${p.id}=${p.verifiedAt}`);
    }
  }
  check(offenders.length === 0, 'no verification date claims the future', offenders.join(', '));
}

sep('A6. category flags survive the generated fallback');
{
  for (const id of ['chat', 'code', 'document']) {
    check(getCategoryById(id)?.portableByDefault === true, `${id} keeps portableByDefault`);
  }
  check(!getCategoryById('image')?.portableByDefault, 'image stays platform-defaulted');
  check(getCategoryById('image')?.defaultPlatform === 'midjourney', 'image default platform = midjourney');
  check(getCategoryById('video')?.defaultPlatform === 'runway', 'video default platform = runway');
}

sep('A7. every defaultPlatform resolves to a listed platform');
{
  const broken = [];
  for (const c of CATEGORIES) {
    const ids = new Set((c.platforms ?? []).map(p => p.id));
    if (c.defaultPlatform && !ids.has(c.defaultPlatform)) broken.push(`${c.id} → ${c.defaultPlatform}`);
  }
  check(broken.length === 0, 'defaults resolve', broken.join(', '));
}

sep('A8. fallback resilience — packs absent still boots with platforms');
{
  const { mergeWithFallback } = await import(`${DIST}/engine/config/platformLoader.js`);
  const merged = mergeWithFallback([], CATEGORIES);
  const count = merged.reduce((n, c) => n + (c.platforms?.length ?? 0), 0);
  kv('platforms via fallback path', count);
  check(count >= 60, 'generated snapshot carries the full platform set');
}

// --- Part B: wire — list_platforms + resource expose currency ----------------

sep('B1. list_options + resource expose currency metadata (stdio)');
{
  const SERVER = `${DIST}/index.js`;
  const DATA_DIR = path.join(os.tmpdir(), 'clarify-packs-data');
  await fs.rm(DATA_DIR, { recursive: true, force: true });

  const server = spawn(process.execPath, [SERVER], {
    env: {
      ...process.env,
      LLM_API_URL: 'http://localhost:11434/v1',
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
      } catch { /* skip partial */ }
    }
  });
  server.stderr.on('data', (d) => process.stderr.write(`[server stderr] ${d}`));

  function rpc(method, params) {
    const id = nextId++;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      server.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
      setTimeout(() => { if (pending.has(id)) { pending.delete(id); reject(new Error(`timeout: ${method}`)); } }, 20_000);
    });
  }

  try {
    await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'packs-test', version: '0' } });
    await rpc('notifications/initialized', {}).catch(() => {});

    const res = await rpc('tools/call', { name: 'list_options', arguments: { category: 'image' } });
    const arr = JSON.parse(res.content[0].text);
    const mj = arr.find(p => p.id === 'midjourney');
    kv('midjourney fields', Object.keys(mj ?? {}).join(', '));
    check(mj?.verified_at === '2026-10-05', 'list_options exposes verified_at');
    check(mj?.verification === 'verified', 'list_options exposes verification state');
    check(Array.isArray(mj?.sources) && mj.sources.includes('docs.midjourney.com'), 'list_options exposes sources');
    check(mj?.source_url === 'https://docs.midjourney.com/', 'list_options exposes the fetchable source_url');

    const unverified = arr.find(p => p.id === 'ideogram');
    check(unverified?.verification === 'unverified', 'an unverified platform is labelled unverified');
    check(unverified?.verified_at === undefined, 'unverified platform has no invented date');

    // Byte-compat: text content stays a bare array; structuredContent wraps it.
    check(Array.isArray(arr), 'text content remains a bare array (pre-1.7 contract)');
    check(Array.isArray(res.structuredContent?.platforms), 'structuredContent wraps in { platforms }');

    const read = await rpc('resources/read', { uri: 'clarifyprompt://platforms/image/midjourney' });
    const body = JSON.parse(read.contents[0].text);
    check(body.verifiedAt === '2026-10-05', 'platform resource exposes verifiedAt');
    check(body.source === 'docs.midjourney.com', 'platform resource exposes source');

    const cats = await rpc('resources/read', { uri: 'clarifyprompt://categories' });
    const catBody = JSON.parse(cats.contents[0].text);
    const imageCat = catBody.find(c => c.id === 'image');
    const catMj = imageCat?.platforms?.find(p => p.id === 'midjourney');
    check(catMj?.verifiedAt === '2026-10-05', 'categories resource carries platform metadata');
  } finally {
    server.kill('SIGTERM');
    await new Promise(r => setTimeout(r, 150));
    if (!server.killed) server.kill('SIGKILL');
  }
}

sep('B2. resources/list survives missing native bindings (Glama-style)');
{
  // Simulate better-sqlite3 failing to load, without touching the real home or
  // node_modules: a --require hook throws only for that module.
  const hook = path.join(os.tmpdir(), 'clarify-no-sqlite.cjs');
  await fs.writeFile(hook, `
    const Module = require('module');
    const load = Module._load;
    Module._load = function (request, ...rest) {
      if (request === 'better-sqlite3') throw new Error('Could not locate the bindings file (simulated)');
      return load.call(this, request, ...rest);
    };
  `);
  const home = path.join(os.tmpdir(), 'clarify-degraded-home');
  await fs.rm(home, { recursive: true, force: true });

  const SERVER = `${DIST}/index.js`;
  const server = spawn(process.execPath, ['--require', hook, SERVER], {
    env: { ...process.env, CLARIFYPROMPT_HOME: home, CLARIFYPROMPT_TRACE: 'off' },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  let nextId = 1; const pending = new Map(); let buf = ''; let err = '';
  server.stdout.on('data', (chunk) => {
    buf += chunk; let idx;
    while ((idx = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, idx).trim(); buf = buf.slice(idx + 1);
      if (!line) continue;
      try { const m = JSON.parse(line); if (m.id && pending.has(m.id)) { const { resolve, reject } = pending.get(m.id); pending.delete(m.id); m.error ? reject(new Error(JSON.stringify(m.error))) : resolve(m.result); } } catch {}
    }
  });
  server.stderr.on('data', d => { err += d; });
  const rpc = (method, params) => new Promise((resolve, reject) => {
    const id = nextId++; pending.set(id, { resolve, reject });
    server.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
    setTimeout(() => { if (pending.has(id)) { pending.delete(id); reject(new Error(`timeout: ${method}`)); } }, 15_000);
  });
  try {
    await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'degraded-test', version: '0' } });
    await rpc('notifications/initialized', {}).catch(() => {});
    const list = await rpc('resources/list', {});
    const uris = (list.resources || []).map(r => r.uri);
    check(uris.some(u => u.startsWith('clarifyprompt://platforms/')), 'platform resources still enumerate');
    check(uris.includes('clarifyprompt://memory/facts/user'), 'memory scope still advertised');
    check(!/Could not locate the bindings file/.test(err), 'no native-binding crash leaks to stderr');
  } catch (e) {
    bad('resources/list without sqlite bindings', e.message);
  } finally {
    server.kill('SIGTERM');
    await new Promise(r => setTimeout(r, 150));
    if (!server.killed) server.kill('SIGKILL');
    await fs.rm(home, { recursive: true, force: true }).catch(() => {});
    await fs.rm(hook, { force: true }).catch(() => {});
  }
}

// --- Part C: single-source drift guards --------------------------------------

sep('C1. strategies no longer own vendor facts (P0-7)');
{
  const dir = path.join(REPO_ROOT, 'src', 'engine', 'optimization', 'strategies');
  const files = (await fs.readdir(dir)).filter(f => f.endsWith('.ts'));
  const offenders = [];
  for (const f of files) {
    const src = await fs.readFile(path.join(dir, f), 'utf-8');
    if (/Platform-Specific Guidance for/.test(src)) offenders.push(f);
  }
  kv('strategy files', files.length);
  check(offenders.length === 0, 'no per-platform guidance blocks remain in strategies', offenders.join(', '));
}

sep('C2. every platform carries its guidance in the pack');
{
  const missing = [];
  let total = 0;
  for (const c of CATEGORIES) {
    for (const p of c.platforms ?? []) {
      total++;
      if (!p.instructions || !p.instructions.includes('Platform-Specific Guidance for')) {
        missing.push(`${c.id}/${p.id}`);
      }
    }
  }
  kv('platforms with pack guidance', `${total - missing.length}/${total}`);
  check(missing.length === 0, 'all platforms resolve guidance from YAML', missing.join(', '));
}

sep('C3. key vendor facts live in the packs');
{
  const get = (cat, id) => getPlatformById(cat, id)?.instructions ?? '';
  check(/--v 8\.2/.test(get('image', 'midjourney')), 'Midjourney pins V8.2 in the pack');
  check(/retired.*Nano Banana/.test(get('image', 'imagen')), 'Imagen guidance points to its replacement');
  check(/GPT Image 2\.6/.test(get('image', 'dall-e')), 'OpenAI image names GPT Image 2.6');
  check(/ELEVENLABS \(v4\)/.test(get('voice', 'elevenlabs')), 'ElevenLabs names v4');
  check(/Z\.ai, formerly Zhipu AI/.test(get('chat', 'glm')), 'Z.ai naming lives in the pack');
  check(/NANO BANANA/.test(get('image', 'nano-banana')), 'Nano Banana guidance lives in the pack');
  check(/HIGGSFIELD/.test(get('image', 'higgsfield')), 'Higgsfield image guidance lives in the pack');
  check(/HIGGSFIELD/.test(get('video', 'higgsfield')), 'Higgsfield video guidance lives in the pack');
  check(/Sora 2 dropped|shut the Videos API/i.test(get('video', 'higgsfield')),
    'Higgsfield pack guidance carries the Sora tombstone');
}

sep('C4. no stale vendor facts in packs or strategies');
{
  const strategiesDir = path.join(REPO_ROOT, 'src', 'engine', 'optimization', 'strategies');
  const sources = [];
  for (const f of (await fs.readdir(strategiesDir)).filter(f => f.endsWith('.ts'))) {
    sources.push([`strategy:${f}`, await fs.readFile(path.join(strategiesDir, f), 'utf-8')]);
  }
  for (const f of (await fs.readdir(PACKS_DIR)).filter(f => f.endsWith('.yaml'))) {
    sources.push([`pack:${f}`, await fs.readFile(path.join(PACKS_DIR, f), 'utf-8')]);
  }
  const stale = [
    [/\bIMAGEN 3\b/, 'Imagen 3'],
    [/\bIMAGEN \(4/, 'Imagen 4 as a current model'],
    [/DALL-E 3 still available/, 'DALL-E 3 as available'],
    [/ELEVENLABS \(v3\)/, 'ElevenLabs v3 as current'],
    [/Zhipu AI, ChatGLM/, 'Zhipu AI, ChatGLM'],
    [/^\s*sora\s*:/m, 'sora platform entry'],
  ];
  const hits = [];
  for (const [name, text] of sources) {
    for (const [re, label] of stale) if (re.test(text)) hits.push(`${name} → ${label}`);
  }
  check(hits.length === 0, 'no known-stale facts in packs or strategies', hits.join(', '));
}

sep('C5. the registry resolves pack instructions for the rewrite');
{
  const { getPlatformRegistry } = await import(`${DIST}/engine/config/registry.js`);
  const registry = getPlatformRegistry();
  const mj = await registry.getPlatformById('image', 'midjourney');
  check((mj?.resolvedInstructions ?? '').includes('Platform-Specific Guidance for MIDJOURNEY'),
    'built-in platform resolves `resolvedInstructions`');
  const unknown = await registry.getPlatformById('image', 'not-a-platform');
  check(unknown === undefined, 'unknown platform resolves to undefined (general guidance path)');
}

// --- summary ----------------------------------------------------------------

console.log(`\n${failures === 0 ? C.g('✔ platform pack battery passed') : C.r(`✖ ${failures} check(s) failed`)}\n`);
process.exit(failures === 0 ? 0 : 1);
