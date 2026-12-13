import type { Category } from '../../config/categories.js';
import type { OptimizationContext } from '../types.js';
import { BaseStrategy } from './base.js';

/**
 * Video category principles only. Per-platform vendor guidance lives in
 * packs/platforms/video.yaml (`instructions`) — see P0-7.
 */
export class VideoStrategy extends BaseStrategy {
  readonly name = 'VideoStrategy';
  readonly category: Category = 'video';

  buildSystemPrompt(context: OptimizationContext, platformInstructions?: string): string {
    return `${this.getBaseSystemPrompt()}

Category: Video Generation
${context.platform ? `Target Platform: ${context.platform}` : ''}

Video Prompt Optimization Principles:
- Describe motion and action sequences clearly
- Specify camera movements and angles
- Include timing and duration guidance
- Define transitions between scenes
- Add visual style references
- Include audio/music suggestions when relevant

${this.composePlatformSection(platformInstructions)}

${this.getModeInstructions(context.mode)}`;
  }

  protected getGeneralGuidance(): string {
    return `
General Video Prompt Guidance:
- Start with the main action or scene
- Describe camera movement (static, tracking, panning)
- Include timing hints (fast, slow, gradual)
- Specify the visual style (cinematic, casual, animated)
- Add atmosphere and lighting details
- Keep motion descriptions achievable`;
  }
}
