import type { Category } from '../../config/categories.js';
import type { OptimizationContext } from '../types.js';
import { BaseStrategy } from './base.js';

/**
 * Image category principles only. Per-platform vendor guidance lives in
 * packs/platforms/image.yaml (`instructions`) — see P0-7.
 */
export class ImageStrategy extends BaseStrategy {
  readonly name = 'ImageStrategy';
  readonly category: Category = 'image';

  buildSystemPrompt(context: OptimizationContext, platformInstructions?: string): string {
    return `${this.getBaseSystemPrompt()}

Category: Image Generation
${context.platform ? `Target Platform: ${context.platform}` : ''}

Image Prompt Optimization Principles:
- Start from the user's subject and mood; keep them intact
- Add only the concrete style, lighting, and composition cues that make the request work
- State a technical cue only when the requested use needs it (for example, wide framing for a banner)
- Do not state output resolution tiers or pixel sizes (1K/2K/4K) — those are API settings
- Do not invent brand names, logos, on-screen text, slogans, or extra props unless the user asked for them
- Use platform-native syntax only where the platform guidance calls for it

${this.composePlatformSection(platformInstructions)}

${this.getModeInstructions(context.mode)}`;
  }

  protected getGeneralGuidance(): string {
    return `
General Image Prompt Guidance:
- Start with the main subject clearly stated
- Add a few style descriptors that fit the request (photorealistic, illustration, 3D render)
- Include mood and atmosphere (dramatic, peaceful, vibrant)
- Add composition hints only when they serve the requested use
- Keep the prompt concise; do not add text, brands, or props the user did not ask for`;
  }
}
