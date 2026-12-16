/**
 * Model-family normalizer (Phase 5 — judge independence).
 *
 * The video/plan this follows recommends judging a draft with a model from a
 * different family. We never switch models automatically (that would change
 * cost and behavior), but we can deterministically warn when the author and
 * the judge are siblings. This module is a small, conservative name matcher:
 * unknown ids resolve to `undefined` and therefore never trigger a warning.
 */

// `[^a-z]` after a token lets version digits through (`qwen2.5`, `llama3.2`,
// `gemma4`) and hyphens through (`gpt-4o`), while rejecting longer words
// (`gptx`, `llamas`). Start boundary rejects mid-word matches.
const FAMILY_PATTERNS: Array<{ family: string; re: RegExp }> = [
  // Anthropic
  { family: 'claude', re: /(^|[^a-z0-9])(claude|sonnet|opus|haiku)([^a-z]|$)/ },
  // OpenAI / GPT family — includes chatgpt/gpt-oss/codex and o-series reasoners.
  { family: 'gpt', re: /(^|[^a-z0-9])(gpt|chatgpt|codex|davinci)([^a-z]|$)/ },
  { family: 'gpt', re: /(^|[^a-z0-9])o[1-9]([^a-z]|$)/ },
  // Google
  { family: 'gemini', re: /(^|[^a-z0-9])gemini([^a-z]|$)/ },
  { family: 'gemma', re: /(^|[^a-z0-9])gemma([^a-z]|$)/ },
  // Z.ai / Zhipu
  { family: 'glm', re: /(^|[^a-z0-9])(glm|chatglm|zhipu)([^a-z]|$)/ },
  // DeepSeek
  { family: 'deepseek', re: /(^|[^a-z0-9])deepseek([^a-z]|$)/ },
  // Moonshot / Kimi
  { family: 'kimi', re: /(^|[^a-z0-9])(kimi|moonshot)([^a-z]|$)/ },
  // Alibaba Qwen
  { family: 'qwen', re: /(^|[^a-z0-9])qwen([^a-z]|$)/ },
  // Meta Llama
  { family: 'llama', re: /(^|[^a-z0-9])llama([^a-z]|$)/ },
  // Mistral family
  { family: 'mistral', re: /(^|[^a-z0-9])(mistral|mixtral|codestral|ministral)([^a-z]|$)/ },
  // xAI
  { family: 'grok', re: /(^|[^a-z0-9])grok([^a-z]|$)/ },
  // Cohere
  { family: 'command', re: /(^|[^a-z0-9])command([^a-z]|$)/ },
  // Microsoft Phi
  { family: 'phi', re: /(^|[^a-z0-9])phi([^a-z]|$)/ },
  // Amazon Nova
  { family: 'nova', re: /(^|[^a-z0-9])nova([^a-z]|$)/ },
  // Baidu Ernie
  { family: 'ernie', re: /(^|[^a-z0-9])ernie([^a-z]|$)/ },
  // Tencent Hunyuan
  { family: 'hunyuan', re: /(^|[^a-z0-9])hunyuan([^a-z]|$)/ },
  // MiniMax
  { family: 'minimax', re: /(^|[^a-z0-9])(minimax|abab)([^a-z]|$)/ },
  // 01.AI Yi
  { family: 'yi', re: /(^|[^a-z0-9])yi([^a-z]|$)/ },
];

/**
 * Resolve a model identifier to a coarse model family, or `undefined` when the
 * id is unknown/empty. Handles provider prefixes (`anthropic/claude-…`,
 * `openai/gpt-…`), vendor dots (`anthropic.claude-…`), and variant suffixes
 * (`:cloud`, `-instruct`, `:7b`).
 */
export function resolveModelFamily(model: string | undefined | null): string | undefined {
  if (typeof model !== 'string') return undefined;
  const raw = model.trim().toLowerCase();
  if (!raw) return undefined;
  for (const { family, re } of FAMILY_PATTERNS) {
    if (re.test(raw)) return family;
  }
  return undefined;
}

/** True only when both ids resolve to the same known family. */
export function sameModelFamily(a: string | undefined | null, b: string | undefined | null): boolean {
  const fa = resolveModelFamily(a);
  const fb = resolveModelFamily(b);
  return Boolean(fa && fb && fa === fb);
}
