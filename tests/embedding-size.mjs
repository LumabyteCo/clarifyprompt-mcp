#!/usr/bin/env node

// A model whose vectors don't match EMBED_DIMENSION can't be stored or searched.
// Every tool that depends on it must say so and name the fix, not report success.
// Real server process over stdio, stand-in LLM and embedding endpoint.
//
// Usage: node tests/embedding-size.mjs   (run `npm run build` first)

import { fileURLToPath } from 'node:url';
import * as path from 'node:path';
import * as os from 'node:os';
import * as fs from 'node:fs/promises';
import * as http from 'node:http';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let failures = 0;
const check = (cond, name, detail) => {
  if (cond) return console.log(`  \x1b[32m✔\x1b[0m ${name}`);
  failures++;
  console.log(`  \x1b[31m✖\x1b[0m ${name}`);
  if (detail) console.log(`      ${String(detail).replace(/\s+/g, ' ').slice(0, 300)}`);
};
const sep = t => console.log(`\n\x1b[36m━━━ ${t}\x1b[0m`);

const TMP = await fs.mkdtemp(path.join(os.tmpdir(), 'clarify-embed-'));
const PACK = path.join(TMP, 'tea.md');
await fs.writeFile(PACK, '# Tea\nPACK_MARKER steep green tea at 80 degrees.\n');

let size = 1024;          // vector size the stand-in model returns; 0 = endpoint down
const sentToModel = [];
const FACTS = [
  { subject: 'user', predicate: 'prefers', object: 'REFLECTED_ONE' },
  { subject: 'user', predicate: 'prefers', object: 'REFLECTED_TWO' },
];
const model = http.createServer((req, res) => {
  let body = '';
  req.on('data', c => (body += c));
  req.on('end', () => {
    res.setHeader('Content-Type', 'application/json');
    if (req.url.endsWith('/embeddings')) {
      if (size === 0) { res.statusCode = 503; return res.end('{}'); }
      const input = [JSON.parse(body).input].flat();
      return res.end(JSON.stringify({ data: input.map((_, index) => ({ index, embedding: Array(size).fill(0.1) })) }));
    }
    if (!req.url.endsWith('/chat/completions')) { res.statusCode = 404; return res.end('{}'); }
    sentToModel.push(body);
    const content = /extract/i.test(body) && /facts/i.test(body) ? JSON.stringify({ facts: FACTS }) : 'Write a short friendly answer.';
    res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content }, finish_reason: 'stop' }] }));
  });
});
await new Promise(done => model.listen(0, '127.0.0.1', done));
const url = `http://127.0.0.1:${model.address().port}/v1`;

async function connect(home, extra = {}) {
  const client = new Client({ name: 'embedding-size', version: '0' });
  await client.connect(new StdioClientTransport({
    command: process.execPath, args: [`${REPO_ROOT}/dist/index.js`], cwd: TMP, stderr: 'ignore',
    env: { PATH: process.env.PATH, HOME: TMP, CLARIFYPROMPT_HOME: path.join(TMP, home), LLM_API_URL: url, LLM_MODEL: 'stand-in', EMBED_API_URL: url, EMBED_MODEL: 'big-embedder', ...extra },
  }));
  return client;
}
async function call(client, name, args) {
  const r = await client.callTool({ name, arguments: args });
  const text = r.content.map(c => c.text).join('');
  return { error: !!r.isError, text, json: JSON.parse(text) };
}
const FIX = /EMBED_DIMENSION=1024/;

try {
  sep('E1: model returns 1024 numbers, setting says 768 (the default)');
  let client = await connect('home');
  let r = await call(client, 'load_knowledge_pack', { source: PACK });
  check(r.json.embedded === 0 && r.json.skipped === 1, 'load counts the chunk as not embedded', r.text);
  check(FIX.test(r.json.warning ?? '') && FIX.test(r.json.message) && !/will surface/.test(r.json.message), 'load names the value to set and does not promise retrieval', r.text);
  r = await call(client, 'memory_remember', { subject: 'team', predicate: 'drinks', object: 'FACT_MARKER' });
  check(!r.error && r.json.success && FIX.test(r.json.warning ?? '') && !/will surface/.test(r.json.message), 'remember saves the fact and says it is not searchable', r.text);
  r = await call(client, 'memory_search', {});
  check(r.text.includes('FACT_MARKER'), 'the fact is still listed', r.text);
  r = await call(client, 'memory_search', { query: 'tea' });
  check(r.error && FIX.test(r.text), 'search returns an error instead of zero results', r.text);
  const o = await call(client, 'optimize_prompt', { prompt: 'how should I brew green tea', category: 'chat' });
  check(!o.error, 'optimize_prompt still works', o.text);
  await new Promise(done => setTimeout(done, 300)); // memory persistence runs after the reply
  r = await call(client, 'save_outcome', { optimization_id: o.json.id, session_id: o.json.sessionId, verdict: 'accepted' });
  check(r.json.reflection?.factsExtracted === 2 && FIX.test(r.json.reflection?.notes ?? ''), 'reflection keeps both facts and notes the problem', r.text);
  await client.close();

  sep('E2: after setting EMBED_DIMENSION=1024');
  client = await connect('home', { EMBED_DIMENSION: '1024' });
  r = await call(client, 'load_knowledge_pack', { source: PACK });
  check(r.json.embedded === 1 && !r.json.warning && /will surface/.test(r.json.message), 'loading the pack again embeds it', r.text);
  r = await call(client, 'memory_search', { query: 'tea' });
  check(!r.error && r.text.includes('PACK_MARKER'), 'search finds it', r.text);
  sentToModel.length = 0;
  await call(client, 'optimize_prompt', { prompt: 'how should I brew green tea', category: 'chat' });
  check(sentToModel.join('').includes('PACK_MARKER'), 'optimize_prompt uses it');

  sep('E3: embedding endpoint down');
  size = 0;
  r = await call(client, 'load_knowledge_pack', { source: PACK });
  check(!r.error && r.json.skipped === 1 && /503/.test(r.json.warning ?? ''), 'load says why the chunk is not searchable', r.text);
  r = await call(client, 'memory_search', { query: 'tea' });
  check(r.error && /503/.test(r.text), 'search reports the failure', r.text);
  await client.close();
} finally {
  model.close();
  await fs.rm(TMP, { recursive: true, force: true });
}

console.log('');
if (failures === 0) console.log('\x1b[32m✔ Embedding size checks passed.\x1b[0m');
else { console.log(`\x1b[31m✖ embedding size: ${failures} failure(s).\x1b[0m`); process.exitCode = 1; }
