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
- Structure: Subject + Style + Details + Technical specs
- Use evocative, descriptive language
- Include artistic style references when relevant
- Specify composition, lighting, and mood
- Add negative prompt elements when helpful for the platform

${this.composePlatformSection(platformInstructions)}

${this.getModeInstructions(context.mode)}`;
  }

  protected getGeneralGuidance(): string {
    return `
General Image Prompt Guidance:
- Start with the main subject clearly stated
- Add style descriptors (photorealistic, illustration, 3D render)
- Include mood and atmosphere (dramatic, peaceful, vibrant)
- Specify technical quality (detailed, sharp, professional)
- Add composition hints (close-up, wide shot, aerial view)`;
  }
}
