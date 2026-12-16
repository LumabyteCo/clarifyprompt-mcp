/**
 * attack_premise — Phase 5 (D1/D2).
 *
 * Before a prompt is drafted, test whether solving the problem AS STATED can
 * produce the user's real goal. Returns a structured premise assessment:
 * restated problem, assumptions, fatal-flaw candidates, whether the stated
 * approach can produce the goal, and a recommended reframing.
 *
 * Optional `benchmark` sources reuse ground_prompt's pinned-source machinery
 * (same sanitization, 4000-char cap, and grounding block) so the attack can be
 * judged against a proven standard/checklist. No new retrieval path.
 */

import { getLLMClient } from '../llm/client.js';
import { buildGroundingContext } from '../optimization/groundingContext.js';
import type { UserProvidedSource } from '../optimization/types.js';
import { prepareGroundingSources } from '../grounding/ground.js';

export interface AttackPremiseInputs {
  prompt: string;
  /**
   * Optional benchmark/checklist (same shape as ground_prompt sources).
   * Accepts one source or an array for caller convenience; an array is the
   * canonical form (matching ground_prompt's `sources`).
   */
  benchmark?: UserProvidedSource | UserProvidedSource[];
  /** Per-call LLM model override. Default: env LLM_MODEL. */
  model?: string;
  /** Per-call cancellation signal. */
  signal?: AbortSignal;
}

export interface PremiseAssessment {
  restatedProblem: string;
  assumptions: string[];
  fatalFlawCandidates: string[];
  statedApproachCanProduceGoal: boolean;
  recommendedReframing: string;
  /** Exact labels of pinned benchmark sources used for this attack (omitted when none). */
  benchmarkReferences?: string[];
}

export interface AttackPremiseResult {
  premise: PremiseAssessment;
  benchmarkUsed: Array<{ index: number; label: string; kind?: string }>;
  benchmarkDropped: Array<{ index: number; label: string; reason: string }>;
  model: string;
  latencyMs: number;
}

interface RawPremise {
  restatedProblem?: unknown;
  restated_problem?: unknown;
  assumptions?: unknown;
  fatalFlawCandidates?: unknown;
  fatal_flaws?: unknown;
  statedApproachCanProduceGoal?: unknown;
  stated_approach_can_produce_goal?: unknown;
  canProduceGoal?: unknown;
  recommendedReframing?: unknown;
  recommended_reframing?: unknown;
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map((v) => String(v ?? '').trim()).filter(Boolean);
}

function asBoolean(value: unknown): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') return /^(true|yes|1)$/i.test(value.trim());
  return false;
}

function parsePremise(raw: string): PremiseAssessment {
  const cleaned = raw
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```\s*$/i, '')
    .trim();
  let parsed: RawPremise = {};
  try {
    parsed = JSON.parse(cleaned) as RawPremise;
  } catch {
    const m = cleaned.match(/\{[\s\S]*\}/);
    if (m) {
      try { parsed = JSON.parse(m[0]) as RawPremise; } catch { /* fall through */ }
    }
  }
  const restated = parsed.restatedProblem ?? parsed.restated_problem ?? '';
  const fatalFlaws = parsed.fatalFlawCandidates ?? parsed.fatal_flaws;
  const canProduce = parsed.statedApproachCanProduceGoal ?? parsed.stated_approach_can_produce_goal ?? parsed.canProduceGoal;
  const reframing = parsed.recommendedReframing ?? parsed.recommended_reframing ?? '';
  return {
    restatedProblem: String(restated ?? '').trim(),
    assumptions: asStringArray(parsed.assumptions),
    fatalFlawCandidates: asStringArray(fatalFlaws),
    statedApproachCanProduceGoal: asBoolean(canProduce),
    recommendedReframing: String(reframing ?? '').trim(),
  };
}

export async function attackPremise(inputs: AttackPremiseInputs): Promise<AttackPremiseResult> {
  const startedAt = Date.now();
  const prompt = (inputs.prompt ?? '').toString().trim();
  if (!prompt) throw new Error('attack_premise requires a non-empty prompt.');

  const rawBenchmark: UserProvidedSource[] = Array.isArray(inputs.benchmark)
    ? inputs.benchmark
    : inputs.benchmark
      ? [inputs.benchmark]
      : [];
  const { cleaned, dropped } = rawBenchmark.length
    ? prepareGroundingSources(rawBenchmark)
    : { cleaned: [] as UserProvidedSource[], dropped: [] as Array<{ index: number; label: string; reason: string }> };

  // Reuse the same pinned-source grounding block as ground_prompt.
  const grounding = cleaned.length
    ? buildGroundingContext({ userProvidedSources: cleaned })
    : { block: '', sources: [] as string[] };
  const benchmarkUsed = cleaned.map((src, i) => ({
    index: i,
    label: src.label,
    ...(src.kind ? { kind: src.kind } : {}),
  }));

  const llm = getLLMClient();
  const model = inputs.model ?? llm.getModelName();
  const system = `You are ClarifyPrompt's premise-attack reviewer. Before a prompt is drafted, test whether solving the problem AS STATED can produce the user's real goal. Output STRICT JSON.

Schema:
{"restatedProblem":"<one plain sentence>","assumptions":["<assumption>"],"fatalFlawCandidates":["<concrete way the stated approach fails or optimizes the wrong thing>"],"statedApproachCanProduceGoal":true|false,"recommendedReframing":"<one alternative framing or smallest fix to the premise>"}

Rules:
- Restate the problem in one plain sentence, without copying jargon.
- List 3–5 hidden assumptions the request relies on.
- Name concrete fatal-flaw candidates. If the premise is sound, return [].
- statedApproachCanProduceGoal is true only when the approach as stated can plausibly produce the desired result.
- recommendedReframing names a different framing or the smallest change that fixes the premise; do not write the final prompt.
- If a benchmark/checklist is supplied, judge the premise against it and cite every benchmark's exact label verbatim in at least one assumption or fatal flaw.
- No prose outside JSON. No markdown fences.`;

  const user = [
    `Problem as stated:\n"""\n${prompt}\n"""`,
    cleaningBenchmarkNote(cleaned, grounding.block),
    'Attack the premise. Reply with the JSON object only.',
  ].filter(Boolean).join('\n\n');

  try {
    const res = await llm.simpleGenerate(system, user, {
      temperature: 0.2,
      maxTokens: 1024,
      model: inputs.model,
      signal: inputs.signal,
    });
    const premise = parsePremise(res.content);
    // Structural citation guarantee: pinned benchmark labels are recorded on
    // the premise itself, so the output always names the standard it used.
    if (benchmarkUsed.length) {
      premise.benchmarkReferences = benchmarkUsed.map((b) => b.label);
    }
    return {
      premise,
      benchmarkUsed,
      benchmarkDropped: dropped,
      model,
      latencyMs: Date.now() - startedAt,
    };
  } catch (err) {
    throw new Error(`Premise attack failed: ${(err as Error).message}`);
  }
}

function cleaningBenchmarkNote(cleaned: UserProvidedSource[], block: string): string {
  if (!cleaned.length) return 'No benchmark source was supplied. Attack the premise from first principles.';
  return `Benchmark / proven standard (pinned source — judge the premise against it and cite its label):\n${block.trim()}`;
}
