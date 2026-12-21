import type { Category } from '../../config/categories.js';
import type { OptimizationContext } from '../types.js';
import { BaseStrategy } from './base.js';

/**
 * Code category principles only. Per-platform vendor guidance lives in
 * packs/platforms/code.yaml (`instructions`) — see P0-7.
 */
export class CodeStrategy extends BaseStrategy {
  readonly name = 'CodeStrategy';
  readonly category: Category = 'code';

  buildSystemPrompt(context: OptimizationContext, platformInstructions?: string): string {
    return `${this.getBaseSystemPrompt()}

Category: Code/Programming
${context.platform ? `Target Platform: ${context.platform}` : ''}

Code Prompt Optimization Principles:
- Name the language/version only when the user named one or the task needs a specific one; never invent a framework, library, test runner, or build toolchain
- Define input/output requirements clearly
- Include error handling only where the request implies it
- Specify code style preferences only when relevant
- Include performance requirements only when the request implies them
- Add example inputs and expected outputs only when they clarify an ambiguous requirement

General Guidance:
- For writing code: Define the exact functionality, inputs, and outputs; use the simplest working form that fits the request
- For debugging: Include error messages, expected vs actual behavior
- For refactoring: Define goals, constraints, and patterns to apply
- For explanations: Specify audience level and focus areas
- For conversions: Specify source/target languages and idioms
- For testing: Specify framework, test types, and edge cases only when the user asked for tests

${this.composePlatformSection(platformInstructions)}

${this.getModeInstructions(context.mode)}`;
  }

  protected getGeneralGuidance(): string {
    return `
General Code Prompt Guidance:
- Name the language only when it is known or needed; otherwise ask for the simplest working implementation
- Define the task clearly (write, debug, refactor, explain)
- Include relevant code context and file structure
- Specify output format (code only, with comments, with tests) only when it matters
- Add constraints only when the request implies them`;
  }
}
