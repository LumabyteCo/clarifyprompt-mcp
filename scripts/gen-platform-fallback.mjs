#!/usr/bin/env node
/**
 * Generate the built-in platform fallback snapshot from `packs/platforms/*.yaml`.
 *
 * Why this exists: the fallback table used to be hand-written TypeScript that
 * duplicated every platform in the YAML packs. It drifted every release (stale
 * Imagen versions, missing Higgsfield/Nano Banana entries). YAML is the single
 * source of facts; this script bakes it into a typed module so a broken or
 * missing pack directory still boots with today's data.
 *
 *   node scripts/gen-platform-fallback.mjs            # write the snapshot
 *   node scripts/gen-platform-fallback.mjs --check    # fail if it is stale
 *
 * Strict by design: unlike the runtime loader (which degrades gracefully so a
 * bad edit cannot stop the server booting), generation fails loudly on missing
 * required fields, duplicate ids, or malformed verification dates.
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PACKS_DIR = path.join(REPO_ROOT, 'packs', 'platforms');
const OUT_FILE = path.join(REPO_ROOT, 'src', 'engine', 'config', 'platformFallback.generated.ts');

// Canonical ordering. `platformLoader.ts` owns the runtime list; the pack test
// asserts the two stay in agreement.
const CATEGORY_ORDER = ['chat', 'image', 'voice', 'video', 'music', 'code', 'document'];
const MODES = ['concise', 'detailed', 'structured', 'step-by-step', 'bullet-points', 'technical', 'simple'];

const CHECK = process.argv.includes('--check');

const problems = [];

function fail(msg) {
  problems.push(msg);
}

function requireString(value, where) {
  if (typeof value !== 'string' || value.trim() === '') {
    fail(`${where}: expected a non-empty string`);
    return undefined;
  }
  return value;
}

function optionalString(value, where) {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'string' || value.trim() === '') {
    fail(`${where}: expected a non-empty string when present`);
    return undefined;
  }
  return value;
}

function validDate(value, where) {
  const s = optionalString(value, where);
  if (!s) return undefined;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) {
    fail(`${where}: verifiedAt must be YYYY-MM-DD (got "${s}")`);
    return undefined;
  }
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) {
    fail(`${where}: verifiedAt is not a real calendar date ("${s}")`);
    return undefined;
  }
  return s;
}

function normalizePlatform(raw, where, seen) {
  if (typeof raw !== 'object' || raw === null) {
    fail(`${where}: platform entry is not an object`);
    return undefined;
  }
  const id = requireString(raw.id, `${where}.id`);
  const label = requireString(raw.label, `${where}.label`);
  const description = requireString(raw.description, `${where}.description`);
  if (!id) return undefined;
  if (seen.has(id)) {
    fail(`${where}: duplicate platform id "${id}"`);
    return undefined;
  }
  seen.add(id);

  const out = { id, label, description };

  if (raw.syntaxHints !== undefined) {
    if (!Array.isArray(raw.syntaxHints)) {
      fail(`${where}.syntaxHints: expected an array of strings`);
    } else {
      const hints = raw.syntaxHints.filter((h) => typeof h === 'string' && h.trim() !== '');
      if (hints.length !== raw.syntaxHints.length) {
        fail(`${where}.syntaxHints: contains non-string or empty entries`);
      }
      if (hints.length) out.syntaxHints = hints;
    }
  }

  const verifiedAt = validDate(raw.verifiedAt, `${where}.verifiedAt`);
  if (verifiedAt) out.verifiedAt = verifiedAt;

  const source = optionalString(raw.source, `${where}.source`);
  if (source) out.source = source;

  const sourceUrl = optionalString(raw.sourceUrl, `${where}.sourceUrl`);
  if (sourceUrl) {
    if (!/^https?:\/\//i.test(sourceUrl)) fail(`${where}.sourceUrl: must start with http:// or https://`);
    else out.sourceUrl = sourceUrl;
  }

  if (raw.sources !== undefined) {
    if (!Array.isArray(raw.sources)) {
      fail(`${where}.sources: expected an array of strings`);
    } else {
      const sources = raw.sources.filter((s) => typeof s === 'string' && s.trim() !== '');
      if (sources.length !== raw.sources.length) fail(`${where}.sources: contains invalid entries`);
      if (sources.length) out.sources = sources;
    }
  }

  // Optional vendor guidance — lets P0-7 move facts out of the strategy files
  // without another loader change.
  const instructions = optionalString(raw.instructions, `${where}.instructions`);
  if (instructions) out.instructions = instructions;
  const instructionsFile = optionalString(raw.instructionsFile, `${where}.instructionsFile`);
  if (instructionsFile) out.instructionsFile = instructionsFile;

  return out;
}

function loadCategoryFile(id) {
  const file = path.join(PACKS_DIR, `${id}.yaml`);
  if (!fs.existsSync(file)) {
    fail(`missing pack file: packs/platforms/${id}.yaml`);
    return undefined;
  }
  let parsed;
  try {
    parsed = yaml.load(fs.readFileSync(file, 'utf-8'));
  } catch (err) {
    fail(`packs/platforms/${id}.yaml: YAML parse failed (${err.message})`);
    return undefined;
  }
  if (typeof parsed !== 'object' || parsed === null) {
    fail(`packs/platforms/${id}.yaml: top level must be a mapping`);
    return undefined;
  }
  const cat = parsed.category;
  if (typeof cat !== 'object' || cat === null) {
    fail(`packs/platforms/${id}.yaml: missing \`category\` block`);
    return undefined;
  }
  if (cat.id !== id) {
    fail(`packs/platforms/${id}.yaml: category.id "${cat.id}" does not match filename`);
  }

  const meta = {};
  const label = optionalString(cat.label, `${id}.category.label`);
  if (label) meta.label = label;
  const description = optionalString(cat.description, `${id}.category.description`);
  if (description) meta.description = description;
  const defaultPlatform = optionalString(cat.defaultPlatform, `${id}.category.defaultPlatform`);
  if (defaultPlatform) meta.defaultPlatform = defaultPlatform;
  if (cat.defaultMode !== undefined) {
    const mode = optionalString(cat.defaultMode, `${id}.category.defaultMode`);
    if (mode && !MODES.includes(mode)) fail(`${id}.category.defaultMode: unknown mode "${mode}"`);
    else if (mode) meta.defaultMode = mode;
  }

  if (!Array.isArray(parsed.platforms) || parsed.platforms.length === 0) {
    fail(`packs/platforms/${id}.yaml: \`platforms\` must be a non-empty array`);
    return { meta, platforms: [] };
  }

  const seen = new Set();
  const platforms = [];
  for (let i = 0; i < parsed.platforms.length; i++) {
    const p = normalizePlatform(parsed.platforms[i], `${id}.platforms[${i}]`, seen);
    if (p) platforms.push(p);
  }

  if (defaultPlatform && !seen.has(defaultPlatform)) {
    fail(`${id}: defaultPlatform "${defaultPlatform}" is not one of the listed platforms`);
  }

  return { meta, platforms };
}

function render(meta, platforms) {
  const json = (v) => JSON.stringify(v, null, 2);
  return `/**
 * AUTO-GENERATED — do not edit by hand.
 *
 * Source of truth: packs/platforms/*.yaml
 * Regenerate:      npm run gen:packs
 * Verify current:  npm run check:packs   (CI + tests)
 *
 * A stale snapshot is a test failure, not a silent drift. If you found yourself
 * editing this file directly, edit the YAML pack instead.
 */

import type { Mode, PlatformConfig } from './categories.js';

export interface GeneratedCategoryMeta {
  label?: string;
  description?: string;
  defaultPlatform?: string;
  defaultMode?: Mode;
}

export const GENERATED_CATEGORY_META: Record<string, GeneratedCategoryMeta> = ${json(meta)};

export const GENERATED_PLATFORMS: Record<string, PlatformConfig[]> = ${json(platforms)};
`;
}

// --- main --------------------------------------------------------------------

const meta = {};
const platforms = {};

for (const id of CATEGORY_ORDER) {
  const loaded = loadCategoryFile(id);
  if (!loaded) continue;
  if (Object.keys(loaded.meta).length) meta[id] = loaded.meta;
  platforms[id] = loaded.platforms;
}

for (const id of CATEGORY_ORDER) {
  if (!platforms[id]) fail(`category "${id}" produced no platform list`);
}

if (problems.length) {
  console.error('[gen:packs] refusing to write a snapshot from broken packs:');
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}

const output = render(meta, platforms);
const existing = fs.existsSync(OUT_FILE) ? fs.readFileSync(OUT_FILE, 'utf-8') : '';

const platformCount = Object.values(platforms).reduce((n, p) => n + p.length, 0);
const verifiedCount = Object.values(platforms)
  .flat()
  .filter((p) => p.verifiedAt).length;

if (CHECK) {
  if (existing !== output) {
    console.error('[check:packs] platform fallback snapshot is STALE.');
    console.error('  Run `npm run gen:packs` and commit src/engine/config/platformFallback.generated.ts.');
    process.exit(1);
  }
  console.log(`[check:packs] snapshot current — ${platformCount} platforms, ${verifiedCount} with verifiedAt.`);
  process.exit(0);
}

fs.writeFileSync(OUT_FILE, output);
console.log(`[gen:packs] wrote ${path.relative(REPO_ROOT, OUT_FILE)} — ${platformCount} platforms, ${verifiedCount} verified.`);
