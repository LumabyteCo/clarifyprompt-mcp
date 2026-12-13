import type { Category } from '../../config/categories.js';
import type { OptimizationContext } from '../types.js';
import { BaseStrategy } from './base.js';

/**
 * Chat category principles only. Per-platform vendor guidance lives in
 * packs/platforms/chat.yaml (`instructions`) — see P0-7.
 */
export class ChatStrategy extends BaseStrategy {
  readonly name = 'ChatStrategy';
  readonly category: Category = 'chat';

  buildSystemPrompt(context: OptimizationContext, platformInstructions?: string): string {
    return `${this.getBaseSystemPrompt()}

Category: Chat/Conversation
${context.platform ? `Target Platform: ${context.platform}` : ''}

Chat Prompt Optimization Principles:
- Clarify exactly what information is being sought
- Add context about the requester's knowledge level
- Specify the desired depth and format of the answer
- Include relevant constraints (time period, domain, etc.)
- Make implicit assumptions explicit
- Define the target audience's expertise level
- Request appropriate analogies or examples when helpful
- Indicate preferred explanation style if relevant

${this.composePlatformSection(platformInstructions)}

${this.getModeInstructions(context.mode)}`;
  }

  protected getGeneralGuidance(): string {
    return `
General Chat/Conversation Guidance:
- For questions: Clarify what specific information is needed
- For explanations: Specify the audience and depth
- For comparisons: List items clearly and define criteria
- For brainstorming: Define the problem and constraints
- For roleplay: Define the character/persona clearly
- For translations: Specify languages and formality level`;
  }
}
