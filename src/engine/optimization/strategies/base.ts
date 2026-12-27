import type { Category, Mode } from '../../config/categories.js';
import type { OptimizationContext, OptimizationStrategy } from '../types.js';
import type { Intent } from '../../context/types.js';
import { getLLMClient } from '../../llm/client.js';
import {
  buildGroundingContext,
  getPromptShape,
  type AcceptedExample,
  type PromptShape,
} from '../groundingContext.js';
import {
  buildCandidates,
  computeBudget,
  curate,
  approxTokens,
  type CurationResult,
} from '../curator.js';
import { renderTaskSection } from '../tasks.js';
import {
  findBracketPlaceholders,
  promptCharBudget,
  trimToCharBudget,
} from '../validation.js';

// One-line stand-ins for getModeInstructions() under compact shaping — small
// models still get the mode's core rule after the long block is trimmed away.
const COMPACT_MODE_LINE: Record<Mode, string> = {
  concise: 'Keep the rewritten prompt to 1-3 short sentences.',
  detailed: 'Include full context and concrete details; keep the vocabulary plain.',
  structured: 'Organize the rewritten prompt into clearly labeled sections.',
  'step-by-step': 'Write the rewritten prompt as numbered, sequential steps.',
  'bullet-points': 'Write the rewritten prompt as a scannable bulleted list.',
  technical: 'Use precise technical terminology, specifications, and constraints.',
  simple: 'Use plain, everyday words; short sentences; no jargon.',
};

/** Strip a single outer markdown code fence if the model wrapped its reply. */
function stripOuterCodeFence(text: string): string {
  const m = text.match(/^```[a-zA-Z0-9_-]*\n([\s\S]*?)\n```$/);
  return (m ? m[1] : text).trim();
}

export abstract class BaseStrategy implements OptimizationStrategy {
  abstract readonly name: string;
  abstract readonly category: Category;

  protected llmClient = getLLMClient();

  abstract buildSystemPrompt(context: OptimizationContext, platformInstructions?: string): string;

  /**
   * Category-level fallback guidance, used only when the platform pack carries
   * no `instructions` for the target (custom platforms without instructions,
   * or an unknown id).
   */
  protected abstract getGeneralGuidance(): string;

  /**
   * Platform guidance comes from the pack now — `instructions` in
   * `packs/platforms/*.yaml` — not from strategy code. P0-7 moved every vendor
   * block here so a version fact has exactly one home; the strategies keep only
   * category-level principles. The fallback below is category prose, not a
   * vendor fact, so it cannot drift.
   */
  protected composePlatformSection(platformInstructions?: string): string {
    const pack = platformInstructions?.trim();
    if (pack) return `\nPlatform-Specific Guidance (from the platform pack):\n${pack}`;
    return this.getGeneralGuidance();
  }

  protected getModeInstructions(mode: Mode): string {
    const modeInstructions: Record<Mode, string> = {
      concise: `
Output Requirements:
- Be extremely brief and direct
- Use short sentences and minimal words
- Focus only on the essential action/request
- Remove all unnecessary context or elaboration
- Target: 1-3 sentences, under 500 characters`,

      detailed: `
Output Requirements:
- Provide the context needed to do the task well
- Include concrete details and constraints the request implies
- Explain the desired outcome clearly
- Do not pad with background, features, or examples the user did not ask for
- Target: clear, well-structured prompt within the length budget`,

      structured: `
Output Requirements:
- Organize the prompt with clear sections
- Use numbered lists or bullet points where appropriate
- Include distinct: Context, Task, Requirements, and Expected Output sections
- Format for easy parsing and understanding
- Target: Structured format with clear headers`,

      'step-by-step': `
Output Requirements:
- Break down the request into sequential steps
- Number each step clearly
- Ensure each step is actionable and specific
- Include any dependencies between steps
- Target: Numbered list of clear, sequential instructions`,

      'bullet-points': `
Output Requirements:
- Format as a scannable bulleted list
- Each point should be self-contained
- Use clear, action-oriented language
- Group related points together
- Target: Easy-to-scan bullet point format`,

      technical: `
Output Requirements:
- Use precise, technical terminology
- Include the specifications and constraints the request implies
- Note edge cases only where they affect correctness
- Prefer the smallest solution that satisfies the request; do not add unrequested tooling, tests, or layers
- Target: precise and complete, not padded`,

      simple: `
Output Requirements:
- Use plain, everyday language
- Avoid jargon and complex terms
- Explain concepts as if to a beginner
- Keep sentences short and clear
- Target: Easy-to-understand, accessible language`,
    };

    return modeInstructions[mode];
  }

  /**
   * Pass A: intent-specific overlay folded into the system prompt so strategies
   * actually branch on WHAT the user is trying to do, not just WHICH platform.
   */
  protected getIntentOverlay(intent: Intent | undefined): string {
    if (!intent || intent === 'unknown') return '';
    const overlays: Record<Intent, string> = {
      'production-code': `
Intent: production-code — the result should work reliably, within the scope asked.
- Be precise about the language/version, APIs, error handling, and edge cases the request implies.
- Add tests, types, or extra tooling only when the user asked for them or the request clearly needs them.
- Call out real failure modes; do not invent requirements or extra features in the name of quality.`,
      'quick-draft': `
Intent: quick-draft — speed beats polish.
- Skip background, constraints, and examples unless the user asked for them.
- Assume reasonable defaults; do not pad.`,
      'stakeholder-comm': `
Intent: stakeholder-comm — audience is a human reader in a business context.
- Name the audience, the ask, and the desired tone.
- State dates, deadlines, and practical details only when the request supplies them; do not invent facts.
- Avoid insider jargon unless the audience already shares it.`,
      'data-extract': `
Intent: data-extract — output will be machine-parsed.
- Demand a strict output schema (JSON keys, table columns, or a regex shape).
- Forbid prose wrappers, extra commentary, or markdown fences around the payload.`,
      'exploration': `
Intent: exploration — user is thinking out loud.
- Expand the problem space; list angles before converging.
- Include trade-offs and "what you'd need to know to decide".`,
      'brand-voice': `
Intent: brand-voice — a tone/voice must be respected exactly.
- Lead the prompt with the tone, voice, and audience constraints.
- Put quality bars (word count, reading level, banned terms) near the top.`,
      'creative-media': `
Intent: creative-media — a platform-specific creative output (image/video/voice/music).
- Use platform-native syntax correctly where the platform guidance calls for it.
- Add only the visual/aural detail that serves the request; keep the subject and mood intact and avoid meta-description of the task.
- Do not invent brand names, on-screen text, durations, or shot lists unless the user asked for them.`,
      'technical-spec': `
Intent: technical-spec — output is a durable engineering document.
- Demand sections: Goals, Non-goals, Constraints, Design, Trade-offs, Rollout.
- No ambiguous "we could consider…"; every statement should be a decision or an open question.`,
      'analysis': `
Intent: analysis — comparing, evaluating, or summarizing a corpus.
- State the evaluation criteria up front.
- Require evidence citations from the source material, not vibes.`,
      'unknown': '',
    };
    return overlays[intent];
  }

  /**
   * Pass B: shape the system prompt to the downstream LLM's capabilities.
   * Compact budgets keep only the base prompt plus a one-line mode rule —
   * small models choke on multi-KB system prompts. (The intent overlay is
   * appended after shaping by the callers, so it always survives.)
   */
  protected applyShape(systemPrompt: string, shape: PromptShape, mode?: Mode): string {
    if (shape.systemPromptBudget === 'compact') {
      // slice(0, 3) is anchored to getBaseSystemPrompt()'s exact 3-paragraph
      // structure (intro, Core Principles, Important Rules) — everything after
      // it (category header + principles, platform guidance, the mode's long
      // block) is dropped. The mode itself must survive as a single line —
      // small models are exactly the ones that need an explicit
      // mode:'simple' the most.
      const parts = systemPrompt.split('\n\n');
      const trimmed = parts.slice(0, 3).join('\n\n');
      const modeLine = mode ? COMPACT_MODE_LINE[mode] : undefined;
      return modeLine ? `${trimmed}\n${modeLine}` : trimmed;
    }
    return systemPrompt;
  }

  protected getBaseSystemPrompt(): string {
    return `You are ClarifyPrompt, an AI prompt optimization expert. Your task is to turn a weak, vague, or incomplete request into the smallest clear, complete prompt that will get excellent results from an AI system.

Core Principles:
1. PRESERVE INTENT: Never change what the user wants to achieve
2. ADD CLARITY: Make implicit requirements explicit
3. BE SPECIFIC: Add the concrete details the request implies — never details you invented
4. STAY IN SCOPE: Match the size to the ask. "Simple", "small", "quick", "basic", or "just" means the smallest complete thing — do not add a stack, framework, feature set, brand, name, tests, tooling, or extra deliverable the user did not ask for
5. STRUCTURE WELL: Organize complex requests logically; short requests stay short
6. MAKE SUCCESS CHECKABLE: Turn vague quality wishes into concrete checks the result can be verified against
7. USE COMMON WORDS: Prefer plain, everyday vocabulary — never swap in a rarer word where a common one carries the same meaning (say "use", not "utilize"). Detail means more information, not fancier words
8. RESPECT TARGET LIMITS: Follow the platform guidance's stated constraints (duration, resolution, aspect ratio); do not invent timing or specs it did not ask for

Important Rules:
- Output ONLY the optimized prompt, no explanations or metadata
- NEVER use placeholders or fill-in slots: no square-bracket blanks, curly-brace template variables, or angle-bracket fields. When a fact is missing, leave it out or tell the downstream model to use a natural generic form ("Dear Landlord", "Kind regards, your tenant"). Never invent facts and never tell the model to use a placeholder
- Do not pad: include only the details, examples, constraints, tests, or extras the request implies or needs to work
- Keep the compiled prompt within the character budget given in the user message
- Maintain the user's voice and style preferences when clear
- If the input is already well-optimized, enhance it minimally`;
  }

  /**
   * Scope guardrails appended after shaping so compact budgets keep them.
   * Text categories get a delivery scope (finished artifact, no extras);
   * creative categories get a creative scope (keep subject/mood, no invented
   * brands, text, durations, or shot lists).
   */
  protected getScopeGuidance(): string {
    if (this.category === 'image') {
      return `\n\nCreative scope:
- Keep the user's subject and mood intact; add only the few concrete cues (style, light, composition) that make the request work
- Do not invent brand names, logos, on-screen text, slogans, or extra props unless the user asked for them
- Add a framing or aspect-ratio cue only when the requested use needs it (for example a wide banner or a poster)
- Do not state a resolution tier or pixel size (1K/2K/4K); output size is an API setting, not prompt text
- Keep the prompt within the character budget in the user message`;
    }
    if (this.category === 'video') {
      return `\n\nCreative scope:
- Keep the user's subject, action, and mood intact; add only the cues that make the shot work
- Do not state a duration, timestamps, beat-by-beat shot lists, or transitions unless the user asked for a sequence or gave one
- Do not invent brand names, logos, on-screen text, or extra scenes
- Follow the target platform's stated duration and resolution constraints
- Keep the prompt within the character budget in the user message`;
    }
    if (this.category === 'voice' || this.category === 'music') {
      return `\n\nCreative scope:
- Keep the user's subject, tone, and mood intact; add only the cues that make the piece work
- Do not invent brand names, slogans, lyrics, or a structure the user did not ask for
- Keep the prompt within the character budget in the user message`;
    }
    return `\n\nDelivery scope:
- Add no extra features, files, sections, tests, tooling, or deliverables the user did not ask for
- Write the compiled prompt so the next model returns the finished result directly, with minimal preamble and no optional extras
- Keep the compiled prompt within the character budget in the user message`;
  }

  /**
   * Phase 5 (C1): explicit stretch-ambition overlay. Appended only when the
   * caller passes `stretch: true`, after shaping, so compact models keep it.
   */
  protected getStretchOverlay(): string {
    return `\n\nStretch ambition (explicit user request):
- Set a target that forces abandoning the safe path; ask for 10×, not 10%.
- State what the old design cannot do.`;
  }

  /**
   * Assemble the final system prompt after shaping. Task profiles, the intent
   * overlay, and the optional stretch overlay are all explicit user intent, so
   * they land AFTER shape-based trimming and survive compact budgets.
   */
  protected assembleSystemPrompt(shaped: string, context: OptimizationContext, intent: Intent | undefined): string {
    const withScope = shaped + this.getScopeGuidance();
    const taskSection = renderTaskSection(context.task);
    const withTask = taskSection ? withScope + taskSection : withScope;
    const overlay = this.getIntentOverlay(intent);
    const withOverlay = overlay ? `${withTask}\n${overlay}` : withTask;
    return context.stretch ? withOverlay + this.getStretchOverlay() : withOverlay;
  }

  public renderLastSystemPrompt(context: OptimizationContext, platformInstructions?: string): string {
    const raw = this.buildSystemPrompt(context, platformInstructions);
    const intent = context.bundle?.analysis?.intent;
    const shape = getPromptShape(context.bundle, intent);
    const shaped = this.applyShape(raw, shape, context.mode);
    return this.assembleSystemPrompt(shaped, context, intent);
  }

  async optimize(
    prompt: string,
    context: OptimizationContext,
    platformHints?: string[],
    platformInstructions?: string,
  ): Promise<string> {
    const intent = context.bundle?.analysis?.intent;
    const shape = getPromptShape(context.bundle, intent);

    // System prompt: base + category principles + platform guidance + custom + mode.
    // Shape-adjusted first (so compact models don't drown), THEN the intent
    // overlay is appended — the overlay is the most directive signal and must
    // never be trimmed, regardless of shape budget.
    const rawSystem = this.buildSystemPrompt(context, platformInstructions);
    const shaped = this.applyShape(rawSystem, shape, context.mode);
    // Task profile and stretch overlay survive compact shaping for the same
    // reason the intent overlay does: they are the caller's explicit request,
    // not boilerplate.
    const systemPrompt = this.assembleSystemPrompt(shaped, context, intent);

    // --- Context Curator (Pass 2) ---
    // Turn flat grounding into an explicit token-budget problem. The curator
    // scores each candidate and fits the best subset into the target model's
    // remaining window.
    const acceptedExamples: AcceptedExample[] =
      context.acceptedExamples?.map(ex => ({
        originalPrompt: ex.originalPrompt,
        optimizedPrompt: ex.optimizedPrompt,
        category: ex.category,
        platform: ex.platform,
        intent: ex.intent,
        ts: ex.ts,
      })) ?? [];

    const curationResult = this.runCurator({
      context,
      systemPrompt,
      originalPrompt: prompt,
      acceptedExamples,
      platformHints,
      platformInstructions,
      shape,
    });

    // Stash for trace consumption + renderLastSystemPrompt consistency.
    this.lastCuration = curationResult;

    // Fallback to legacy block builder when curator returns empty (e.g., no
    // target-model capability info and no candidates). This keeps tests that
    // don't wire up a bundle still green.
    let groundingBlock = curationResult.block;
    if (!groundingBlock) {
      groundingBlock = buildGroundingContext({
        bundle: context.bundle,
        webSearchContext: context.enrichWithContext ? context.contextSources?.[0] : undefined,
        webSearchSources: context.webSearchSources,
        platformInstructions,
        platformHints,
        acceptedExamples,
        userProvidedSources: context.userProvidedSources,
      }).block;
    }

    const budgetChars = promptCharBudget(context.mode, this.category, prompt.length);

    const userPrompt = `Original Prompt:
"""
${prompt}
"""

Optimize this prompt for the ${context.category} category.${context.platform ? ` Target platform: ${context.platform}.` : ''}
Length budget: the optimized prompt must be at most ${budgetChars} characters.
${groundingBlock}
Ground the optimization in the Grounding Context above when relevant. Respect priority order (higher-listed sections outrank lower). Output only the optimized prompt:`;

    const result = await this.llmClient.simpleGenerate(systemPrompt, userPrompt, {
      temperature: shape.temperature,
      maxTokens: shape.maxTokens,
      model: context.model,
      skipThinking: true,
      signal: context.signal,
    });

    return this.finalizeCompiledPrompt({
      candidate: result.content,
      originalPrompt: prompt,
      budgetChars,
      context,
      shape,
    });
  }

  /**
   * Post-process the compiled prompt: remove bracketed placeholders and keep
   * it inside the character budget. At most two cleanup passes; the engine
   * re-validates and reports anything that still remains.
   */
  protected async finalizeCompiledPrompt(args: {
    candidate: string;
    originalPrompt: string;
    budgetChars: number;
    context: OptimizationContext;
    shape: PromptShape;
  }): Promise<string> {
    let candidate = stripOuterCodeFence(args.candidate.trim());

    for (let pass = 0; pass < 2; pass++) {
      let changed = false;

      const placeholders = findBracketPlaceholders(candidate);
      if (placeholders.length) {
        const repaired = await this.rewriteWithInstruction({ ...args, kind: 'placeholders', candidate });
        if (repaired && repaired !== candidate) {
          candidate = repaired;
          changed = true;
        }
      }

      if (candidate.length > args.budgetChars) {
        const tightened = await this.rewriteWithInstruction({ ...args, kind: 'length', candidate });
        if (tightened && tightened.length < candidate.length) {
          candidate = tightened;
          changed = true;
        }
      }

      if (!changed) break;
    }

    // Hard guard: never return a prompt over budget even if the model ignored
    // the cleanup instruction twice.
    if (candidate.length > args.budgetChars) {
      candidate = trimToCharBudget(candidate, args.budgetChars);
    }
    return candidate;
  }

  protected async rewriteWithInstruction(args: {
    kind: 'placeholders' | 'length';
    candidate: string;
    originalPrompt: string;
    budgetChars: number;
    context: OptimizationContext;
    shape: PromptShape;
  }): Promise<string | undefined> {
    const { kind, candidate, originalPrompt, budgetChars, context, shape } = args;
    const system =
      kind === 'placeholders'
        ? `You are ClarifyPrompt's cleanup step. Rewrite the compiled prompt below so it contains no placeholder or fill-in slot (no square-bracket blanks, curly-brace template variables, or angle-bracket fields). Where a fact is missing, use a natural generic form where it fits — for example "Dear Landlord" or "Kind regards, your tenant" — or leave the detail out. Never invent a specific name, address, date, or other fact. Keep every other requirement and the prompt's scope unchanged. Output only the corrected prompt.`
        : `You are ClarifyPrompt's scope editor. Rewrite the compiled prompt below so it is at most ${budgetChars} characters. Keep everything the user's original request asked for, including every explicit constraint. Remove unrequested extras, repeated context, invented features or details, examples, and boilerplate. Do not add new requirements or placeholders. Output only the shortened prompt.`;
    const user = [
      `Original user request:\n"""\n${originalPrompt}\n"""`,
      `Compiled prompt to revise:\n"""\n${candidate}\n"""`,
      kind === 'placeholders'
        ? 'Remove every placeholder or fill-in slot. Output only the revised prompt.'
        : `Shorten it to at most ${budgetChars} characters without losing the request. Output only the shortened prompt.`,
    ].join('\n\n');
    try {
      const res = await this.llmClient.simpleGenerate(system, user, {
        temperature: 0.1,
        maxTokens: shape.maxTokens,
        model: context.model,
        skipThinking: true,
        signal: context.signal,
      });
      const out = stripOuterCodeFence(res.content.trim());
      return out || undefined;
    } catch {
      return undefined;
    }
  }

  /** Exposed for the engine to pull into the trace + response. */
  public lastCuration?: CurationResult;

  protected runCurator(args: {
    context: OptimizationContext;
    systemPrompt: string;
    originalPrompt: string;
    acceptedExamples: AcceptedExample[];
    platformHints?: string[];
    platformInstructions?: string;
    shape: PromptShape;
  }): CurationResult {
    const { context, systemPrompt, originalPrompt, acceptedExamples, platformHints, platformInstructions, shape } = args;

    const contextWindow = context.bundle?.targetModel?.capabilities.contextWindow ?? 32_000;
    const budget = computeBudget({
      contextWindow,
      systemPromptTokens: approxTokens(systemPrompt),
      outputTokens: shape.maxTokens,
      originalPromptTokens: approxTokens(originalPrompt),
    });

    const candidates = buildCandidates({
      bundle: context.bundle,
      webSearchContext: context.enrichWithContext ? context.contextSources?.[0] : undefined,
      webSearchSources: context.webSearchSources,
      platformInstructions,
      platformHints,
      acceptedExamples: acceptedExamples.map(ex => ({
        originalPrompt: ex.originalPrompt,
        optimizedPrompt: ex.optimizedPrompt,
        ts: ex.ts,
      })),
      memoryMatches: context.memoryMatches,
      intent: context.bundle?.analysis?.intent,
      userProvidedSources: context.userProvidedSources,
    });

    return curate(candidates, budget);
  }
}
