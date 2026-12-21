import type { Category } from '../../config/categories.js';
import type { OptimizationContext } from '../types.js';
import { BaseStrategy } from './base.js';

/**
 * Document category principles only. Per-platform vendor guidance lives in
 * packs/platforms/document.yaml (`instructions`) — see P0-7.
 */
export class DocumentStrategy extends BaseStrategy {
  readonly name = 'DocumentStrategy';
  readonly category: Category = 'document';

  buildSystemPrompt(context: OptimizationContext, platformInstructions?: string): string {
    return `${this.getBaseSystemPrompt()}

Category: Document/Writing
${context.platform ? `Target Platform: ${context.platform}` : ''}

Document Prompt Optimization Principles:
- Define the target audience clearly
- Specify tone and voice requirements
- Include length and format guidelines only when they serve the request
- Add key points or themes to cover
- Specify call-to-action if applicable
- Include brand voice or style guide references when relevant
- Do not invent names, addresses, dates, deadlines, or facts the user did not provide; leave them out or use a natural generic form

${this.composePlatformSection(platformInstructions)}

${this.getModeInstructions(context.mode)}`;
  }

  protected getGeneralGuidance(): string {
    return `
General Document/Writing Guidance:
- For blog posts: Define topic, audience, SEO keywords, and structure
- For emails: Specify purpose, recipient relationship, and tone
- For reports: Define type, audience, and structure requirements
- For essays: Specify thesis, style guide, and academic level
- For social media: Include platform, length limits, and hashtags
- For resumes: Define target role, key skills, and format`;
  }
}
