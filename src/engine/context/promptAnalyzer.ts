import { getLLMClient } from '../llm/client.js';
import type { Category, Mode } from '../config/categories.js';
import type { Intent } from './types.js';

const CATEGORIES: Category[] = ['chat', 'image', 'voice', 'video', 'music', 'code', 'document'];

const INTENTS: Intent[] = [
  'quick-draft',
  'production-code',
  'stakeholder-comm',
  'data-extract',
  'exploration',
  'brand-voice',
  'creative-media',
  'technical-spec',
  'analysis',
  'unknown',
];

const MODES: Mode[] = [
  'concise', 'detailed', 'structured', 'step-by-step', 'bullet-points', 'technical', 'simple',
];

export type AnalysisConfidence = 'high' | 'medium' | 'low';

export interface PromptAnalysis {
  category: Category;
  intent: Intent;
  recommendedMode: Mode;
  confidence: AnalysisConfidence;
  rationale?: string;
  source: 'llm' | 'fallback';
}

export interface AnalyzerInputs {
  prompt: string;
  userCategoryHint?: Category;
  filePath?: string;
  fileLanguage?: string;
  projectRulesExcerpt?: string;
  frameworks?: string[];
}

// Intent → default recommended mode when user did not pick one.
export const INTENT_MODE: Record<Intent, Mode> = {
  'quick-draft':       'concise',
  'production-code':   'technical',
  'stakeholder-comm':  'detailed',
  'data-extract':      'structured',
  'exploration':       'detailed',
  'brand-voice':       'detailed',
  'creative-media':    'detailed',
  'technical-spec':    'structured',
  'analysis':          'structured',
  'unknown':           'detailed',
};

/**
 * Complexity cues. The analyzer model is told about these, and the parser
 * enforces them deterministically so "simple" / "basic" / "quick" requests
 * cannot be promoted to production-code / technical with an exhaustive spec.
 */
export const SIMPLICITY_CUE_RE = /\b(simple|simplest|small|quick|quickly|basic|minimal|minimalist|beginner|tiny|lightweight|one[- ]?liner|single[- ]?file|one[- ]?file|easy|no[- ]?frills|bare[- ]?bones)\b|(?<!not\s)(?<!don't\s)\bjust\b/i;
/** Explicit production-hardening words override the simplicity cue. */
export const HARDENING_CUE_RE = /\b(production[- ]?ready|production|enterprise|mission[- ]?critical|ship[- ]?ready|ship it|deploy|deployment|scalable|autoscaling|at scale|robust|hardened|fault[- ]?tolerant|high[- ]?availability|comprehensive|strict|tests?|tested|test suite|unit tests?|integration tests?)\b/i;

export interface ComplexityMode {
  intent: Intent;
  recommendedMode: Mode;
  /** True when a simplicity cue lowered the mode. */
  simplicityCue: boolean;
}

/**
 * Lower the recommended mode when the request asks for something small.
 * Keeps the analyzer's intent unless it was production-code / technical-spec.
 * Explicit hardening words (production-ready, deploy, tests, strict) win.
 */
export function applyComplexityCue(prompt: string, intent: Intent): ComplexityMode {
  const simplicityCue = SIMPLICITY_CUE_RE.test(prompt) && !HARDENING_CUE_RE.test(prompt);
  if (!simplicityCue) {
    return { intent, recommendedMode: INTENT_MODE[intent], simplicityCue: false };
  }
  const nextIntent: Intent =
    intent === 'production-code' || intent === 'technical-spec' ? 'quick-draft' : intent;
  return { intent: nextIntent, recommendedMode: 'concise', simplicityCue: true };
}

/**
 * A request that opens by asking for a summary. Models often label these
 * data-extract, which makes the compiled prompt demand a machine-readable
 * schema when the reader is a person.
 */
export const SUMMARY_CUE_RE = /^\W*(?:(?:please|pls|kindly|can you|could you|would you|i need|i want|give me|write|make|create|draft|prepare|do)\s+)*(?:(?:a|an|the|me|us|short|quick|brief|concise|executive|one[- ]paragraph)\s+)*(?:summari[sz](?:e|es|ing)|summary|summaries|recap|tl;?dr)\b/i;
/** Unless the same line asks for something a program would read. */
export const MACHINE_OUTPUT_CUE_RE = /\b(extract|json|csv|ya?ml|xml|schema|fields?|machine[- ]readable|pars(?:e|ed|er|able))\b/i;

/** Turn a data-extract label on a plain summary request into analysis. */
export function applySummaryCue(prompt: string, intent: Intent): Intent {
  if (intent !== 'data-extract') return intent;
  // Only the request itself: a pasted document may mention anything.
  const ask = prompt.trim().split('\n', 1)[0];
  return SUMMARY_CUE_RE.test(ask) && !MACHINE_OUTPUT_CUE_RE.test(ask) ? 'analysis' : intent;
}

/**
 * Replaces the separate detectCategory + resolveIntent pair with a single
 * LLM call that produces all three signals coherently. Fixes the
 * "emails → document" mis-route because intent participates in the decision.
 */
export async function analyzePrompt(inputs: AnalyzerInputs): Promise<PromptAnalysis> {
  const llm = getLLMClient();

  const system = `You are ClarifyPrompt's analysis step. For each prompt, you return THREE fields in ONE answer on a single line, separated by pipes:

<category>|<intent>|<confidence>

Categories: chat, image, voice, video, music, code, document
Intents: quick-draft, production-code, stakeholder-comm, data-extract, exploration, brand-voice, creative-media, technical-spec, analysis, unknown
Confidence: high, medium, low

Decision rules:
- Choose category and intent jointly. If a prompt's wording makes one category LOOK obvious (e.g. "emails" → document) but the intent is clearly "production-code" ("write a function to validate emails"), pick the category that matches the intent. Intent beats surface keywords.
- image / video / voice / music / document / code have priority over chat when any of them fit.
- Simplicity cues: if the user explicitly says "simple", "small", "quick", "basic", "minimal", "beginner", "tiny", "lightweight", "one-liner", "single file", "just", or "easy" about the request, use "quick-draft" and do not pick "production-code"/"technical-spec" unless production hardening is also requested. Routine requests without those words keep their natural intent.
- "unknown" intent only when truly ambiguous ("make it better", "do the thing").
- high = both category and intent are obvious; medium = one is clear, the other plausible; low = ambiguous in either.

Reply format (exactly): <category>|<intent>|<confidence>
No explanation, no prose, no punctuation other than the pipes.`;

  const userPrompt = buildUserPrompt(inputs);

  try {
    const result = await llm.simpleGenerate(system, userPrompt, {
      temperature: 0.1,
      maxTokens: 24,
      skipThinking: true,
    });
    return parseResponse(result.content, inputs);
  } catch (err) {
    console.error('[PromptAnalyzer] analysis failed:', err);
    return fallback(inputs);
  }
}

function buildUserPrompt(inputs: AnalyzerInputs): string {
  const lines: string[] = [`Prompt:\n"""${inputs.prompt}"""`];
  if (inputs.userCategoryHint) {
    lines.push(`User-provided category hint: ${inputs.userCategoryHint} (you may still override if clearly wrong).`);
  }
  if (inputs.filePath) {
    lines.push(`Active file: ${inputs.filePath}${inputs.fileLanguage ? ` (${inputs.fileLanguage})` : ''}`);
  }
  if (inputs.frameworks?.length) {
    lines.push(`Workspace frameworks: ${inputs.frameworks.join(', ')}`);
  }
  if (inputs.projectRulesExcerpt) {
    lines.push(`Project rules excerpt:\n${inputs.projectRulesExcerpt.slice(0, 300)}`);
  }
  lines.push('Classify. Reply with: <category>|<intent>|<confidence>');
  return lines.join('\n\n');
}

function parseResponse(content: string, inputs: AnalyzerInputs): PromptAnalysis {
  const raw = content.trim().toLowerCase();
  const parts = raw.split('|').map(s => s.trim());

  const category = pickValid(parts[0], CATEGORIES, inputs.userCategoryHint ?? 'chat');
  const parsedIntent = pickValid(parts[1], INTENTS, 'unknown') as Intent;
  const confidence: AnalysisConfidence =
    parts[2] === 'high' || parts[2] === 'medium' || parts[2] === 'low'
      ? parts[2]
      : 'medium';
  const cue = applyComplexityCue(inputs.prompt, applySummaryCue(inputs.prompt, parsedIntent));

  return {
    category: category as Category,
    intent: cue.intent,
    recommendedMode: cue.recommendedMode,
    confidence,
    source: 'llm',
  };
}

function pickValid<T extends string>(s: string | undefined, valid: readonly T[], fallback: T): T {
  if (!s) return fallback;
  if ((valid as readonly string[]).includes(s)) return s as T;
  for (const v of valid) if (s.includes(v)) return v;
  return fallback;
}

function fallback(inputs: AnalyzerInputs): PromptAnalysis {
  const category = inputs.userCategoryHint ?? 'chat';
  const cue = applyComplexityCue(inputs.prompt, 'unknown');
  return {
    category,
    intent: cue.intent,
    recommendedMode: cue.recommendedMode,
    confidence: 'low',
    source: 'fallback',
  };
}

export { INTENTS, CATEGORIES, MODES };
