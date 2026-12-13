import type { Category } from '../../config/categories.js';
import type { OptimizationContext } from '../types.js';
import { BaseStrategy } from './base.js';

/**
 * Voice category principles only. Per-platform vendor guidance lives in
 * packs/platforms/voice.yaml (`instructions`) — see P0-7.
 */
export class VoiceStrategy extends BaseStrategy {
  readonly name = 'VoiceStrategy';
  readonly category: Category = 'voice';

  buildSystemPrompt(context: OptimizationContext, platformInstructions?: string): string {
    return `${this.getBaseSystemPrompt()}

Category: Voice/Speech Synthesis
${context.platform ? `Target Platform: ${context.platform}` : ''}

Voice Prompt Optimization Principles:
- Specify voice characteristics (age, gender, accent, tone)
- Include emotional tone and delivery style
- Add pacing and rhythm guidance
- Specify pronunciation for unusual words
- Include pauses and emphasis markers
- Define the speaking context (narration, conversation, presentation)

${this.composePlatformSection(platformInstructions)}

${this.getModeInstructions(context.mode)}`;
  }

  protected getGeneralGuidance(): string {
    return `
General Voice/TTS Guidance:
- Specify the voice type (male/female, age range)
- Include emotional tone (warm, authoritative, cheerful)
- Add pacing guidance (slow, conversational, energetic)
- Specify accent or dialect if relevant
- Include emphasis on key words
- Define the output context (podcast, audiobook, assistant)`;
  }
}
