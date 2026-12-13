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
- Specify programming language and version
- Include framework/library context when relevant
- Define input/output requirements clearly
- Add error handling expectations
- Specify code style preferences
- Include performance requirements when relevant
- Provide example inputs and expected outputs when helpful

General Guidance:
- For writing code: Define exact functionality, language, and interfaces
- For debugging: Include error messages, expected vs actual behavior
- For refactoring: Define goals, constraints, and patterns to apply
- For explanations: Specify audience level and focus areas
- For conversions: Specify source/target languages and idioms
- For testing: Specify framework, test types, and edge cases

${this.composePlatformSection(platformInstructions)}

${this.getModeInstructions(context.mode)}`;
  }

  protected getGeneralGuidance(): string {
    return `
General Code Prompt Guidance:
- Specify the programming language and framework
- Define the task clearly (write, debug, refactor, explain)
- Include relevant code context and file structure
- Specify output format (code only, with comments, with tests)
- Add constraints (performance, style, compatibility)`;
  }
}
