// Read-only lookup tools: the option catalog, the trace log, and memory reads.
//
// Three tools (`list_options`, `get_trace`, `memory_search`) cover what used to
// take nine. The replaced names are still registered — same arguments, same
// results — but are left out of `tools/list` (see DEPRECATED_TOOL_NAMES).

import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { CATEGORIES, MODES, type Category } from "../engine/config/categories.js";
import { getPlatformRegistry } from "../engine/config/registry.js";
import { platformCurrency, reviewDueDays } from "../engine/config/currency.js";
import { listTaskProfiles } from "../engine/optimization/tasks.js";
import { getTraceWriter } from "../engine/trace/writer.js";
import type { TraceEntry } from "../engine/trace/types.js";
import { getMemoryStore } from "../engine/memory/store.js";
import { readScopes, visibleScopes, type ScopeContext } from "../engine/memory/scopes.js";
import { CATEGORY_ENUM, LOOSE, ok, okList, fail, type Payload } from "./shared.js";

/** Replaced in favor of the merged tools. Callable, not listed. Remove in the next major. */
export const DEPRECATED_TOOL_NAMES: ReadonlySet<string> = new Set([
  "list_categories",
  "list_platforms",
  "list_modes",
  "list_tasks",
  "list_traces",
  "explain_last_curation",
  "memory_list_facts",
]);

type MemoryKind = "fact" | "outcome" | "pack_chunk" | "optimization";
const MEMORY_KINDS = z.array(z.enum(["fact", "outcome", "pack_chunk", "optimization"]));

// --- Output schemas ------------------------------------------------------------

const rows = z.array(LOOSE);

const CATEGORIES_OUT = z.object({ categories: rows }).partial().passthrough();
const PLATFORMS_OUT = z.object({ platforms: rows }).partial().passthrough();
const MODES_OUT = z.object({ modes: z.array(z.unknown()) }).partial().passthrough();
const TASKS_OUT = z.object({ tasks: rows }).partial().passthrough();
const OPTIONS_OUT = z.object({
  categories: rows,
  platforms: rows,
  modes: z.array(z.unknown()),
  tasks: rows,
}).partial().passthrough();

const TRACES_LIST_SHAPE = {
  mode: z.string(),
  tracesDir: z.string(),
  day: z.string(),
  count: z.number(),
  entries: rows,
  message: z.string(),
};
const CURATION_SHAPE = {
  optimizationId: z.string(),
  explanation: z.string(),
  raw: z.unknown(),
  message: z.string(),
};
const TRACES_LIST_OUT = z.object(TRACES_LIST_SHAPE).partial().passthrough();
const CURATION_OUT = z.object(CURATION_SHAPE).partial().passthrough();
const TRACE_OUT = z.object({
  ...TRACES_LIST_SHAPE,
  ...CURATION_SHAPE,
  id: z.string(),
  ts: z.unknown(),
  sessionId: z.string(),
  category: z.string(),
  platform: z.string(),
  model: z.string(),
  strategy: z.string(),
  latencyMs: z.number(),
}).partial().passthrough();

const MEMORY_SEARCH_SHAPE = {
  query: z.string(),
  kinds: z.array(z.string()),
  count: z.number(),
  results: rows,
};
const FACTS_LIST_SHAPE = {
  scope: z.string(),
  predicate: z.string().nullable(),
  count: z.number(),
  facts: rows,
};
const FACTS_LIST_OUT = z.object(FACTS_LIST_SHAPE).partial().passthrough();
const MEMORY_READ_OUT = z.object({ ...MEMORY_SEARCH_SHAPE, ...FACTS_LIST_SHAPE }).partial().passthrough();

// --- Option catalog ------------------------------------------------------------

async function listCategories() {
  const registry = getPlatformRegistry();
  const cats = await Promise.all(CATEGORIES.map(async c => {
    const allPlatforms = await registry.getPlatformsForCategory(c.id);
    return {
      id: c.id,
      label: c.label,
      description: c.description,
      has_platforms: c.hasPlatforms,
      platform_count: allPlatforms.length,
      builtin_count: c.platforms?.length ?? 0,
      custom_count: allPlatforms.filter(p => p.isCustom).length,
      default_platform: c.defaultPlatform ?? null,
      default_mode: c.defaultMode,
    };
  }));
  return okList("categories", cats);
}

async function listPlatforms(category: Category) {
  const cat = CATEGORIES.find(c => c.id === category);
  const registry = getPlatformRegistry();
  const platforms = await registry.getPlatformsForCategory(category);
  const result = platforms.map(p => {
    const currency = platformCurrency(p);
    return {
      id: p.id,
      label: p.label,
      description: p.description,
      is_default: p.id === cat?.defaultPlatform,
      is_custom: p.isCustom || false,
      syntax_hints: p.syntaxHints,
      has_instructions: !!(p.instructions || p.instructionsFile),
      // Currency metadata (P0). Additive: `verification` is one of
      // verified | review-due | unverified. `review-due` is a maintenance
      // signal ("a human should re-check this"), never a claim of staleness.
      verified_at: p.verifiedAt,
      verification: currency.status,
      verification_age_days: currency.ageDays,
      review_due: currency.reviewDue,
      review_window_days: reviewDueDays(),
      source_url: p.sourceUrl,
      sources: p.source ? [p.source, ...(p.sources ?? [])] : p.sources,
    };
  });
  return okList("platforms", result);
}

const listModes = () => okList("modes", MODES as unknown as unknown[]);
const listTasks = () => okList("tasks", listTaskProfiles());

// --- Trace log -----------------------------------------------------------------

async function listTraces(day?: string, limit = 50) {
  const tracer = getTraceWriter();
  if (tracer.getMode() === 'off') {
    return ok({ mode: 'off', message: 'Tracing disabled. Set CLARIFYPROMPT_TRACE=local to enable.' });
  }
  let targetDay = day;
  if (!targetDay) targetDay = (await tracer.listDays())[0];
  if (!targetDay) {
    return ok({
      mode: tracer.getMode(), tracesDir: tracer.getTracesDir(), entries: [],
    });
  }
  const entries = await tracer.readDay(targetDay, limit);
  const summary = entries.map(e => ({
    id: e.id, ts: e.ts, sessionId: e.sessionId,
    category: e.category, platform: e.platform, mode: e.mode,
    intent: e.bundleSummary.intent, targetFamily: e.bundleSummary.targetFamily,
    model: e.model, latencyMs: e.latencyMs,
    shapeBudget: e.shape?.budget, groundingSources: e.groundingSources,
    error: e.error?.message,
    promptPreview: e.input.originalPrompt.slice(0, 140),
  }));
  return ok({
    mode: tracer.getMode(), tracesDir: tracer.getTracesDir(), day: targetDay,
    count: summary.length, entries: summary,
  });
}

async function readTrace(id: string, lookbackDays = 7) {
  const tracer = getTraceWriter();
  if (tracer.getMode() === 'off') {
    return fail({ mode: 'off', message: 'Tracing disabled.' });
  }
  const entry = await tracer.findById(id, lookbackDays);
  if (!entry) {
    return fail({ error: `Trace ${id} not found within last ${lookbackDays} days.` });
  }
  return ok(entry as unknown as Payload);
}

async function explainCuration(id: string | undefined, lookbackDays: number) {
  const tracer = getTraceWriter();
  if (tracer.getMode() === 'off') {
    return fail({ error: 'tracing disabled; cannot explain curation' });
  }
  let entry: TraceEntry | undefined;
  if (id) {
    entry = await tracer.findById(id, lookbackDays);
    if (!entry) {
      return fail({ error: `trace ${id} not found in last ${lookbackDays} days` });
    }
  } else {
    const days = await tracer.listDays();
    if (!days.length) return fail({ error: 'no traces yet' });
    const recent = await tracer.readDay(days[0], 1);
    entry = recent[recent.length - 1];
    if (!entry) return fail({ error: 'no traces yet' });
  }
  const c = entry.curation;
  if (!c) {
    return ok({
      optimizationId: entry.id,
      message: 'This trace pre-dates the Context Curator (1.3.0+) or ran through a fallback path. No curation log available.',
    });
  }
  const lines: string[] = [];
  lines.push(`# Curation log — ${entry.id}`);
  lines.push(`Model: ${entry.model}  |  Strategy: ${entry.strategy}  |  Category/Mode: ${entry.category}/${entry.mode}`);
  lines.push(`Budget: ${c.used} / ${c.budget.availableForGrounding} tokens used for grounding (reserved ${c.budget.reservedForPrompt} for prompt).`);
  lines.push('');
  lines.push(`## Selected (${c.selected.length} sections)`);
  for (const s of c.selected) {
    lines.push(`  ✔ ${s.source.padEnd(28)}  tokens=${String(s.tokens).padStart(5)}  utility=${s.utility.toFixed(2)}${s.pinned ? '  [PINNED]' : ''}  — ${s.label}`);
  }
  lines.push('');
  if (c.rejected.length) {
    lines.push(`## Rejected (${c.rejected.length})`);
    for (const r of c.rejected) {
      lines.push(`  ✖ ${r.source.padEnd(28)}  tokens=${String(r.tokens).padStart(5)}  utility=${r.utility.toFixed(2)}  — reason: ${r.reason}`);
    }
  } else {
    lines.push(`## Rejected (0) — everything fit.`);
  }
  return ok({
    optimizationId: entry.id,
    explanation: lines.join('\n'),
    raw: c,
  });
}

// --- Memory reads --------------------------------------------------------------

/** Without `scope`, searches exactly what optimize_prompt would use in this project. */
async function searchMemory(
  query: string, kinds: MemoryKind[] = ['fact', 'pack_chunk'], limit = 5,
  scope: string | undefined, ctx: ScopeContext,
) {
  const store = getMemoryStore();
  if (!store.isHealthy()) {
    return fail({ error: 'memory store not healthy (sqlite-vec may have failed to load)' });
  }
  if (!store.hasVectors()) {
    return fail({ error: 'vector search unavailable (sqlite-vec not loaded)' });
  }
  const results = [];
  try {
    const scopes = scope === undefined ? await visibleScopes(ctx) : await readScopes(scope, ctx);
    for (const k of kinds) {
      const hits = await store.searchByVector(k, query, scopes, limit);
      results.push(...hits);
    }
  } catch (err) {
    return fail({ error: `memory search failed: ${(err as Error).message}` });
  }
  results.sort((a, b) => b.similarity - a.similarity);
  return ok({
    query, kinds,
    count: results.length,
    results: results.slice(0, limit),
  });
}

async function listFacts(scope = 'user', predicate: string | undefined, limit = 50, ctx: ScopeContext) {
  const store = getMemoryStore();
  if (!store.isHealthy()) {
    return fail({ error: 'memory store not healthy' });
  }
  let facts;
  try {
    facts = store.listLiveFacts(await readScopes(scope, ctx), predicate, limit);
  } catch (err) {
    return fail({ error: (err as Error).message });
  }
  return ok({
    scope,
    predicate: predicate ?? null,
    count: facts.length,
    facts: facts.map(f => ({
      id: f.id,
      subject: f.subjectText,
      predicate: f.predicate,
      object: f.objectText,
      confidence: f.confidence,
      source: f.source,
      observedAt: new Date(f.observedAt).toISOString(),
    })),
  });
}

// --- Registrations -------------------------------------------------------------

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
/** Semantic search calls the embedding endpoint. */
const READ_ONLY_OPEN_WORLD = { ...READ_ONLY, openWorldHint: true };

export function registerLookupTools(server: McpServer, connectionId: string): void {
  server.registerTool(
    "list_options",
    {
      title: "List categories, platforms, modes or task profiles",
      description: "Look up the values the prompt tools accept. kind \"categories\" lists the 7 categories with platform counts. kind \"platforms\" lists the platforms of one `category`, custom ones included, with when each was last verified. kind \"modes\" lists the output modes. kind \"tasks\" lists the optional task profiles: what the compiled prompt must instruct (OCR, transcription, SVG, RAG answering, agent instructions and so on), passed as `task` to optimize_prompt / ground_prompt / compose_prompt.",
      annotations: READ_ONLY,
      outputSchema: OPTIONS_OUT,
      inputSchema: {
        kind: z.enum(["categories", "platforms", "modes", "tasks"]).optional()
          .describe("What to list. Defaults to \"platforms\" when `category` is given, otherwise \"categories\"."),
        category: CATEGORY_ENUM.optional().describe("Required for kind \"platforms\". The other kinds don't use it."),
      },
    },
    async ({ kind, category }) => {
      switch (kind ?? (category ? "platforms" : "categories")) {
        case "categories": return listCategories();
        case "modes": return listModes();
        case "tasks": return listTasks();
        case "platforms":
          if (!category) {
            return fail({
              error: "`category` is required for kind \"platforms\".",
              available_categories: CATEGORY_ENUM.options,
            });
          }
          return listPlatforms(category);
      }
    },
  );

  server.registerTool(
    "get_trace",
    {
      title: "List, read or explain optimization traces",
      description: "Read the local optimization trace log. With no arguments, lists recent traces as summaries. With `id`, returns that trace in full, including the system prompt and output. With view \"curation\", explains the Context Curator's decisions for `id` (or the most recent trace): every grounding source considered, whether it was selected or rejected, why, and its token cost. Use that when an output felt off.",
      annotations: READ_ONLY,
      outputSchema: TRACE_OUT,
      inputSchema: {
        id: z.string().optional().describe("Trace id: the `id` returned by optimize_prompt or ground_prompt. Omit to list recent traces."),
        view: z.enum(["list", "full", "curation"]).optional()
          .describe("Defaults to \"full\" when `id` is given, otherwise \"list\"."),
        day: z.string().optional().describe("List view: UTC day YYYY-MM-DD. Defaults to the most recent day with data."),
        limit: z.number().int().positive().max(500).optional().describe("List view: max entries. Default 50."),
        lookback_days: z.number().int().positive().max(60).optional().describe("With `id`: how many days of traces to search. Default 7."),
      },
    },
    async ({ id, view, day, limit, lookback_days }) => {
      switch (view ?? (id ? "full" : "list")) {
        case "curation": return explainCuration(id, lookback_days ?? 7);
        case "full":
          if (!id) return fail({ error: "`id` is required for view \"full\". Call get_trace with no arguments to list recent traces." });
          return readTrace(id, lookback_days);
        case "list":
          if (id) return fail({ error: "`id` can't be combined with view \"list\". Drop `view` to read that trace." });
          return listTraces(day, limit);
      }
    },
  );

  server.registerTool(
    "memory_search",
    {
      title: "Search or list persistent memory",
      description: "Read persistent memory. With `query`, runs a semantic search over facts and knowledge-pack chunks, ranked by similarity, to see what would be retrieved for a prompt in the current project. Without `query`, lists the stored facts in a `scope`, newest first; use that to find a fact id for memory_forget.",
      annotations: READ_ONLY_OPEN_WORLD,
      outputSchema: MEMORY_READ_OUT,
      inputSchema: {
        query: z.string().optional().describe("What to search for: the user's intent or a paraphrase of a future prompt. Omit to list stored facts."),
        kinds: MEMORY_KINDS.optional().describe("Search only: memory kinds to search. Default: facts and pack chunks."),
        scope: z.string().optional().describe("One scope: 'user', 'project', 'session', 'project:<name>' or 'session:<id>'. Default: search covers 'user' plus the current project and session; listing covers 'user'."),
        cwd: z.string().optional().describe("Project folder. Defaults to server cwd."),
        predicate: z.string().optional().describe("Listing only: filter facts by predicate, e.g. 'prefers'."),
        limit: z.number().int().positive().max(100).optional().describe("Max results. Search: default 5, capped at 25. Listing: default 50."),
      },
    },
    async ({ query, kinds, scope, cwd, predicate, limit }) => {
      const ctx = { cwd, connectionId };
      if (query?.trim()) {
        if (predicate !== undefined) {
          return fail({ error: "`predicate` only applies when listing facts. Omit `query` to list, or drop it to search." });
        }
        return searchMemory(query, kinds, Math.min(limit ?? 5, 25), scope, ctx);
      }
      if (kinds !== undefined) return fail({ error: "`kinds` only applies to a search. Pass `query`." });
      return listFacts(scope, predicate, limit, ctx);
    },
  );

  registerDeprecatedAliases(server, connectionId);
}

/** The replaced tools, with their original schemas. Hidden from `tools/list`. */
function registerDeprecatedAliases(server: McpServer, connectionId: string): void {
  server.registerTool(
    "list_categories",
    { description: "Deprecated: use list_options.", annotations: READ_ONLY, outputSchema: CATEGORIES_OUT, inputSchema: {} },
    async () => listCategories(),
  );

  server.registerTool(
    "list_platforms",
    {
      description: "Deprecated: use list_options.",
      annotations: READ_ONLY,
      outputSchema: PLATFORMS_OUT,
      inputSchema: { category: CATEGORY_ENUM },
    },
    async ({ category }) => listPlatforms(category),
  );

  server.registerTool(
    "list_modes",
    { description: "Deprecated: use list_options.", annotations: READ_ONLY, outputSchema: MODES_OUT, inputSchema: {} },
    async () => listModes(),
  );

  server.registerTool(
    "list_tasks",
    { description: "Deprecated: use list_options.", annotations: READ_ONLY, outputSchema: TASKS_OUT, inputSchema: {} },
    async () => listTasks(),
  );

  server.registerTool(
    "list_traces",
    {
      description: "Deprecated: use get_trace.",
      annotations: READ_ONLY,
      outputSchema: TRACES_LIST_OUT,
      inputSchema: {
        day: z.string().optional(),
        limit: z.number().int().positive().max(500).optional().default(50),
      },
    },
    async ({ day, limit }) => listTraces(day, limit),
  );

  server.registerTool(
    "explain_last_curation",
    {
      description: "Deprecated: use get_trace with view \"curation\".",
      annotations: READ_ONLY,
      outputSchema: CURATION_OUT,
      inputSchema: {
        optimization_id: z.string().optional(),
        lookback_days: z.number().int().positive().max(60).optional().default(1),
      },
    },
    async ({ optimization_id, lookback_days }) => explainCuration(optimization_id, lookback_days ?? 1),
  );

  server.registerTool(
    "memory_list_facts",
    {
      description: "Deprecated: use memory_search without a query.",
      annotations: READ_ONLY,
      outputSchema: FACTS_LIST_OUT,
      inputSchema: {
        scope: z.string().optional().default('user'),
        predicate: z.string().optional(),
        limit: z.number().int().positive().max(100).optional().default(50),
      },
    },
    async ({ scope, predicate, limit }) => listFacts(scope, predicate, limit, { connectionId }),
  );
}
