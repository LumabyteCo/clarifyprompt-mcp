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
- Start from the user's subject, action, and mood; keep them intact
- Describe motion and camera movement in natural language only when it serves the shot
- Do not state a duration, timestamps, beat-by-beat shot lists, or transitions unless the user asked for a sequence or gave one
- Add at most a few matching style cues; do not invent brand names, logos, on-screen text, or extra scenes
- Follow the target platform's stated duration and resolution constraints from the platform guidance
- Use platform-native syntax only where the platform guidance calls for it

${this.composePlatformSection(platformInstructions)}

${this.getModeInstructions(context.mode)}`;
  }

  protected getGeneralGuidance(): string {
    return `
General Video Prompt Guidance:
- Start with the main action or scene
- Describe camera movement only if it helps the shot (static, tracking, panning)
- Add timing hints only when the user asked for pacing or a sequence
- Specify the visual style (cinematic, casual, animated)
- Add atmosphere and lighting details where they serve the request
- Keep motion descriptions achievable within one short clip`;
  }
}
