import type { Category } from '../../config/categories.js';
import type { OptimizationContext } from '../types.js';
import { BaseStrategy } from './base.js';

/**
 * Music category principles only. Per-platform vendor guidance lives in
 * packs/platforms/music.yaml (`instructions`) — see P0-7.
 */
export class MusicStrategy extends BaseStrategy {
  readonly name = 'MusicStrategy';
  readonly category: Category = 'music';

  buildSystemPrompt(context: OptimizationContext, platformInstructions?: string): string {
    return `${this.getBaseSystemPrompt()}

Category: Music Generation
${context.platform ? `Target Platform: ${context.platform}` : ''}

Music Prompt Optimization Principles:
- Specify the genre and sub-genre clearly
- Include mood, energy level, and emotional tone
- Add tempo hints (BPM or descriptive: slow, medium, fast)
- Define song structure (verse, chorus, bridge, outro)
- Include instrumentation preferences
- Specify vocal style or "instrumental" for no vocals
- Add production style references (lo-fi, polished, raw, etc.)

${this.composePlatformSection(platformInstructions)}

${this.getModeInstructions(context.mode)}`;
  }

  protected getGeneralGuidance(): string {
    return `
General Music Generation Guidance:
- Specify the genre clearly (rock, jazz, electronic, etc.)
- Include mood and energy (upbeat, melancholic, chill)
- Add tempo preferences (slow ballad, mid-tempo groove, fast-paced)
- Describe the instrumentation (guitar, synths, drums, piano)
- Specify vocal presence (instrumental, male vocals, female vocals)
- Include production style (lo-fi, polished, live feel)`;
  }
}
