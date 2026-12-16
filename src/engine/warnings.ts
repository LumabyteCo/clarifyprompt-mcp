/**
 * Deterministic warnings emitted by the engine (Phase 5).
 *
 * Warnings are pure data — no extra LLM call — and are additive fields on
 * results. They never change the compiled prompt or silently switch models.
 */

import type { CurationResult } from './optimization/curator.js';
import { resolveModelFamily, sameModelFamily } from './modelFamily.js';

export type PromptWarningCode = 'judge_same_family' | 'context_pressure';

export interface PromptWarning {
  code: PromptWarningCode;
  message: string;
  suggestion?: string;
}

/** Default context-pressure thresholds (overridable for tests). */
export const CONTEXT_PRESSURE_MAX_REJECTED = 2;
export const CONTEXT_PRESSURE_BUDGET_FRACTION = 0.9;

/**
 * Warn when the critique judge shares a model family with the optimizer.
 * Deterministic, pure, no extra LLM call. Unknown model ids never warn.
 */
export function judgeSameFamilyWarning(
  optimizeModel: string | undefined | null,
  critiqueModel: string | undefined | null,
): PromptWarning | undefined {
  if (!sameModelFamily(optimizeModel, critiqueModel)) return undefined;
  const family = resolveModelFamily(optimizeModel)!;
  const sameExact = typeof optimizeModel === 'string' && typeof critiqueModel === 'string'
    && optimizeModel.trim().toLowerCase() === critiqueModel.trim().toLowerCase();
  return {
    code: 'judge_same_family',
    message: sameExact
      ? `Judge and author are the same model (${optimizeModel}, ${family} family). Self-review is graded on a curve.`
      : `Judge and author are both in the ${family} model family (${optimizeModel} → ${critiqueModel}). Same-family judges tend to share the author's blind spots.`,
    suggestion:
      'Set critique_model to a model from a different family for independent review. The engine warns; it never switches models automatically.',
  };
}

/**
 * Warn when the Context Curator had to reject many candidates or consumed
 * ≥90% of the grounding budget. Built from the existing curation log only.
 */
export function contextPressureWarning(
  curation: Pick<CurationResult, 'budget' | 'used' | 'rejected'>,
  opts: { maxRejected?: number; budgetFraction?: number } = {},
): PromptWarning | undefined {
  const maxRejected = opts.maxRejected ?? CONTEXT_PRESSURE_MAX_REJECTED;
  const budgetFraction = opts.budgetFraction ?? CONTEXT_PRESSURE_BUDGET_FRACTION;
  const available = Math.max(0, curation.budget.availableForGrounding);
  const used = Math.max(0, curation.used);
  const ratio = available > 0 ? used / available : (used > 0 ? 1 : 0);
  const rejectedCount = curation.rejected.length;
  const tooManyRejected = rejectedCount > maxRejected;
  const nearBudget = ratio >= budgetFraction;
  if (!tooManyRejected && !nearBudget) return undefined;

  const pct = Math.round(ratio * 100);
  const reasons = Array.from(new Set(curation.rejected.map((r) => r.reason)));
  const reasonDetail = reasons.length ? ` (${reasons.join(', ')})` : '';
  return {
    code: 'context_pressure',
    message: `Context pressure: ${rejectedCount} candidate section(s) were rejected${reasonDetail} and the curator used ${pct}% of the grounding budget (${used}/${available} tokens).`,
    suggestion:
      'Use a larger-context target model, trim large instruction packs, or pass fewer sources so the most important grounding is not crowded out.',
  };
}

/** Append a warning only if an identical code+message is not already present. */
export function addWarningUnique(list: PromptWarning[], warning: PromptWarning | undefined): void {
  if (!warning) return;
  if (list.some((w) => w.code === warning.code && w.message === warning.message)) return;
  list.push(warning);
}
