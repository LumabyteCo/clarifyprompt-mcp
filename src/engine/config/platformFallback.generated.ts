/**
 * AUTO-GENERATED — do not edit by hand.
 *
 * Source of truth: packs/platforms/*.yaml
 * Regenerate:      npm run gen:packs
 * Verify current:  npm run check:packs   (CI + tests)
 *
 * A stale snapshot is a test failure, not a silent drift. If you found yourself
 * editing this file directly, edit the YAML pack instead.
 */

import type { Mode, PlatformConfig } from './categories.js';

export interface GeneratedCategoryMeta {
  label?: string;
  description?: string;
  defaultPlatform?: string;
  defaultMode?: Mode;
}

export const GENERATED_CATEGORY_META: Record<string, GeneratedCategoryMeta> = {
  "chat": {
    "label": "Chat",
    "description": "General conversation & Q&A",
    "defaultPlatform": "claude",
    "defaultMode": "detailed"
  },
  "image": {
    "label": "Image",
    "description": "Image generation",
    "defaultPlatform": "midjourney",
    "defaultMode": "detailed"
  },
  "voice": {
    "label": "Voice",
    "description": "Voice & speech synthesis",
    "defaultPlatform": "elevenlabs",
    "defaultMode": "detailed"
  },
  "video": {
    "label": "Video",
    "description": "Video generation",
    "defaultPlatform": "runway",
    "defaultMode": "detailed"
  },
  "music": {
    "label": "Music",
    "description": "Music generation",
    "defaultPlatform": "suno",
    "defaultMode": "detailed"
  },
  "code": {
    "label": "Code",
    "description": "Programming & development",
    "defaultPlatform": "claude",
    "defaultMode": "detailed"
  },
  "document": {
    "label": "Document",
    "description": "Writing & documents",
    "defaultPlatform": "claude",
    "defaultMode": "detailed"
  }
};

export const GENERATED_PLATFORMS: Record<string, PlatformConfig[]> = {
  "chat": [
    {
      "id": "claude",
      "label": "Claude (Sonnet 5 / Opus 4 line)",
      "description": "Anthropic — XML-tagged structure, extended thinking, artifacts; latest: claude-sonnet-5",
      "syntaxHints": [
        "system prompts",
        "XML tags",
        "extended thinking (thinking budgets)",
        "long context",
        "artifacts",
        "temperature is rejected on thinking-enabled models (use default)"
      ],
      "verifiedAt": "2026-10-05",
      "instructions": "Platform-Specific Guidance for CLAUDE (Anthropic):\n- Use XML tags to structure complex prompts (<task>, <context>, <constraints>, <examples>)\n- Leverage long context window for detailed background information\n- Include chain-of-thought instructions (\"Think step by step\")\n- Use system prompt for persona and behavioral guidelines\n- Claude responds well to explicit formatting instructions\n- Good for analysis, reasoning, coding, and nuanced writing\n- Include examples of desired output format when possible\n"
    },
    {
      "id": "chatgpt",
      "label": "ChatGPT (GPT-5)",
      "description": "OpenAI — reasoning models; GPT-5 current flagship, custom GPTs, web browsing",
      "syntaxHints": [
        "system prompts / custom instructions",
        "browsing",
        "code interpreter",
        "custom GPTs",
        "reasoning models: max_completion_tokens (not max_tokens), temperature fixed at 1"
      ],
      "verifiedAt": "2026-10-05",
      "instructions": "Platform-Specific Guidance for CHATGPT (OpenAI):\n- Use clear, conversational instructions\n- Leverage system message for setting persona and rules\n- Include \"You are a...\" role definitions for best results\n- Specify output format explicitly (JSON, markdown, bullet points)\n- Good for creative writing, brainstorming, and general knowledge\n- Use step-by-step instructions for complex tasks\n- Include constraints to prevent hallucination (\"Only use information from...\")\n"
    },
    {
      "id": "gemini",
      "label": "Gemini (Flash latest / Pro)",
      "description": "Google — multimodal, long context, grounding with Google Search",
      "syntaxHints": [
        "multimodal input",
        "Google integration",
        "long context",
        "grounding"
      ],
      "verifiedAt": "2026-10-05",
      "instructions": "Platform-Specific Guidance for GEMINI (Google):\n- Leverage multimodal capabilities (can process images, audio, video)\n- Use clear, structured prompts with explicit sections\n- Good for tasks requiring Google ecosystem knowledge\n- Include grounding instructions for factual accuracy\n- Supports very long context for document analysis\n- Specify output format and length expectations\n- Good for research, summarization, and multimodal reasoning\n"
    },
    {
      "id": "llama",
      "label": "Llama",
      "description": "Meta, open weights, local deployment",
      "syntaxHints": [
        "open weights",
        "system prompts",
        "local deployment",
        "fine-tunable",
        "Ollama/vLLM"
      ],
      "instructions": "Platform-Specific Guidance for LLAMA (Meta, Open Weights):\n- Use clear system prompts for persona and behavior\n- Keep instructions direct and unambiguous\n- Structure complex requests with numbered steps\n- Good for privacy-sensitive tasks (runs locally)\n- Works with Ollama, vLLM, llama.cpp, and other runtimes\n- Smaller models need simpler, more focused prompts\n- Larger models (70B+) handle complex reasoning well\n- Include few-shot examples for specialized tasks\n"
    },
    {
      "id": "deepseek",
      "label": "DeepSeek",
      "description": "Open weights, strong reasoning (R1/V3)",
      "syntaxHints": [
        "open weights",
        "system prompts",
        "chain of thought",
        "deep reasoning",
        "local deployment"
      ],
      "instructions": "Platform-Specific Guidance for DEEPSEEK (R1/V3):\n- Excels at deep reasoning and chain-of-thought tasks\n- Use system prompts for behavior and persona\n- Include \"think step by step\" for complex reasoning (R1 speciality)\n- Good for math, logic, coding, and analytical tasks\n- Open weights — runs locally via Ollama, vLLM, or SGLang\n- Structure multi-step problems with clear numbered steps\n- Larger models handle nuanced and ambiguous queries well\n"
    },
    {
      "id": "qwen",
      "label": "Qwen",
      "description": "Alibaba, open weights, multilingual",
      "syntaxHints": [
        "open weights",
        "system prompts",
        "multilingual",
        "tool use",
        "local deployment"
      ],
      "instructions": "Platform-Specific Guidance for QWEN (Alibaba):\n- Strong multilingual support (especially Chinese-English)\n- Use system prompts for persona and task definition\n- Supports tool use and function calling\n- Open weights — runs locally via Ollama, vLLM, or Transformers\n- Good for general conversation, translation, and analysis\n- Include language preferences when multilingual content is needed\n- Structure complex tasks with clear sections\n"
    },
    {
      "id": "kimi",
      "label": "Kimi",
      "description": "Moonshot AI, ultra-long context (2M tokens)",
      "syntaxHints": [
        "ultra-long context",
        "document analysis",
        "natural language",
        "file upload"
      ],
      "instructions": "Platform-Specific Guidance for KIMI (Moonshot AI):\n- Ultra-long context window (up to 2M tokens)\n- Ideal for analyzing very large documents or codebases\n- Use file upload for document-heavy tasks\n- Include specific references to sections when analyzing long content\n- Good for summarization, research, and document Q&A\n- Structure questions to leverage the full context window\n- Specify which parts of long documents to focus on\n"
    },
    {
      "id": "glm",
      "label": "GLM (Z.ai)",
      "description": "Z.ai (formerly Zhipu AI), GLM-4.6+ line, open weights",
      "syntaxHints": [
        "open weights",
        "system prompts",
        "multilingual",
        "tool use",
        "local deployment"
      ],
      "verifiedAt": "2026-10-05",
      "source": "docs.z.ai",
      "sourceUrl": "https://docs.z.ai/",
      "instructions": "Platform-Specific Guidance for GLM (Z.ai, formerly Zhipu AI):\n- GLM-4.6+ line, open weights — runs locally via Hugging Face or custom pipelines\n- Strong multilingual support (Chinese-English focus)\n- Use system prompts for persona and behavior\n- Supports tool use and function calling\n- Good for general conversation and knowledge tasks\n- Include clear formatting instructions for structured output\n- Smaller models work well for focused, single-turn tasks\n"
    },
    {
      "id": "minimax-chat",
      "label": "Minimax",
      "description": "Minimax, strong general reasoning",
      "syntaxHints": [
        "system prompts",
        "function calling",
        "long context",
        "multilingual"
      ],
      "instructions": "Platform-Specific Guidance for MINIMAX:\n- Strong general reasoning and conversation abilities\n- Supports function calling and tool use\n- Good for long-context tasks and document analysis\n- Use system prompts for persona definition\n- Include clear output format specifications\n- Strong multilingual capabilities\n- Good for creative writing and analytical tasks\n"
    }
  ],
  "image": [
    {
      "id": "midjourney",
      "label": "Midjourney (V8.x)",
      "description": "Artistic, stylized imagery; current default is V8.2 — Omni Reference replaced by the Edit Model in V8.x",
      "syntaxHints": [
        "--ar W:H (aspect ratio)",
        "--v 8.2 (current default; V7 introduced --draft and --oref)",
        "--style raw",
        "--stylize / --s 0-1000 (default 100)",
        "--chaos / --c 0-100",
        "--quality / --q (V7+: 1, 2, 4)",
        "--hd / --sd (V8.1: 2048px vs 1024px output)",
        "--sref <url|code> style reference, --sw weight",
        "--oref <url> Omni Reference (V7), replaced by Edit Model in V8.x",
        "--edit (V8.x Edit Model: modify with written instructions + up to 4 reference images)",
        "--draft (V7: half GPU cost)",
        "--p / --profile personalization"
      ],
      "verifiedAt": "2026-10-05",
      "source": "docs.midjourney.com",
      "sourceUrl": "https://docs.midjourney.com/",
      "instructions": "Platform-Specific Guidance for MIDJOURNEY (V8.x — current default V8.2):\n- Use descriptive, artistic language; subject first, parameters last\n- Include aspect ratio with --ar (e.g., --ar 16:9)\n- Pin the version: --v 8.2 (V7 introduced --draft and --oref; Omni Reference replaced by the Edit Model in V8.x)\n- Use --style raw for photorealistic work\n- --stylize / --s 0-1000 (default 100); low = literal, high = house aesthetic\n- --chaos / --c 0-100 for grid variation\n- --quality / --q (V7+: 1, 2, 4; no --q 3)\n- --hd / --sd on V8.1: 2048px vs 1024px output\n- --sref <url|code> for style reference, --sw for style weight\n- --edit (V8.x Edit Model): modify an image with written instructions + up to 4 references\n- --p / --profile for personalization\n- Format: \"prompt text --ar 16:9 --v 8.2 --style raw\"\n"
    },
    {
      "id": "dall-e",
      "label": "OpenAI image (GPT Image 2.6)",
      "description": "Natural-language prompting for GPT Image 2.6 (Sunburst for detail and precise edits, Flare for speed). DALL-E 2 and 3 are shut down in the API",
      "syntaxHints": [
        "natural language, full sentences (no flags)",
        "scene, subject, details, constraints — in that order for complex requests",
        "name materials, lighting, colors and the visual medium; say \"photorealistic\" when that is the goal",
        "state the aspect ratio in words (\"wide 16:9 landscape\")",
        "exact in-image text in quotes, with its position and typography",
        "edits — say \"change only X\" and list what must stay the same"
      ],
      "verifiedAt": "2027-01-02",
      "source": "developers.openai.com",
      "sourceUrl": "https://developers.openai.com/api/docs/guides/image-prompting",
      "instructions": "Platform-Specific Guidance for OPENAI IMAGE (GPT Image 2.6):\n- Use clear, natural language, full-sentence descriptions (no flags or special syntax)\n- Name the subject and the intended use (product photo, advertisement, diagram), then composition and placement\n- Describe visible details: materials, lighting, colors, and the visual medium; ask for \"photorealistic\" explicitly when that is the goal\n- For people, describe framing, gaze, and how they interact with objects\n- State aspect ratio in words (\"wide 16:9 landscape composition\")\n- Put any text that should appear in the image in quotes and describe its position and typography\n- State exclusions plainly (e.g. no extra text, no watermark)\n- For EDITING, say \"change only X\" and list the details to preserve\n- Quality, size, complexity and transparent background are API settings — do not write them as parameters in the prompt\n"
    },
    {
      "id": "stable-diffusion",
      "label": "Stable Diffusion",
      "description": "Open source, highly customizable",
      "syntaxHints": [
        "negative prompts",
        "CFG scale",
        "steps",
        "samplers",
        "LoRA",
        "embeddings"
      ],
      "instructions": "Platform-Specific Guidance for STABLE DIFFUSION / SDXL:\n- Use comma-separated keywords/phrases (e.g., \"beautiful landscape, sunset, 8k, highly detailed\")\n- Include positive prompt with weighted terms using (term:1.2) syntax\n- Always consider negative prompts to exclude unwanted elements\n- Mention technical quality terms (masterpiece, best quality, 8k)\n- Include specific art styles and artists for reference\n- Consider LoRA and embeddings if available\n- Format: \"positive prompt, style, quality\" + Negative: \"unwanted elements\"\n"
    },
    {
      "id": "flux",
      "label": "Flux (2)",
      "description": "Black Forest Labs — high detail, photorealistic, strong prompt adherence",
      "syntaxHints": [
        "natural language",
        "high detail focus",
        "guidance scale (typically 3-7; Flux tolerates low guidance)",
        "multi-reference editing in Flux 2"
      ],
      "verifiedAt": "2026-10-05",
      "instructions": "Platform-Specific Guidance for FLUX:\n- Use natural language descriptions\n- Focus on high detail and photorealistic elements\n- Be specific about lighting, materials, and textures\n- Include composition and camera angle details\n- Flux excels at prompt adherence - be precise\n- Consider guidance scale in API (typically 3-7)\n"
    },
    {
      "id": "ideogram",
      "label": "Ideogram",
      "description": "Best for text in images",
      "syntaxHints": [
        "magic prompt",
        "text rendering",
        "typography"
      ],
      "instructions": "Platform-Specific Guidance for IDEOGRAM:\n- Excels at rendering text in images\n- Use clear typography instructions\n- Specify exact text to appear in quotes\n- Include font style preferences (bold, handwritten, etc.)\n- Enable \"magic prompt\" for enhanced results\n- Great for logos, signs, and text-heavy designs\n"
    },
    {
      "id": "leonardo",
      "label": "Leonardo AI",
      "description": "Preset styles, game art",
      "syntaxHints": [
        "preset styles",
        "guidance scale",
        "contrast",
        "alchemy"
      ],
      "instructions": "Platform-Specific Guidance for LEONARDO AI:\n- Use preset styles when applicable\n- Include guidance scale in prompt (typically 7-12)\n- Add contrast and color preferences\n- Use Alchemy mode for enhanced quality\n- Specify model if relevant (DreamShaper, RPG, etc.)\n- Good for character art and game assets\n"
    },
    {
      "id": "firefly",
      "label": "Adobe Firefly",
      "description": "Commercial safe, natural",
      "syntaxHints": [
        "natural language",
        "style references",
        "effects"
      ],
      "instructions": "Platform-Specific Guidance for ADOBE FIREFLY:\n- Use natural, descriptive language\n- Focus on commercially-safe imagery\n- Include style references (watercolor, oil painting, etc.)\n- Specify effects like depth of field or motion blur\n- Can use reference images for style matching\n- Safe for commercial use - no copyrighted references\n"
    },
    {
      "id": "grok-aurora",
      "label": "Grok Aurora",
      "description": "xAI, fast and creative",
      "syntaxHints": [
        "natural language",
        "creative interpretation",
        "fast generation"
      ],
      "instructions": "Platform-Specific Guidance for GROK AURORA (xAI):\n- Use natural, creative language descriptions\n- Fast generation with strong creative interpretation\n- Good at following complex compositional instructions\n- Include artistic style and mood clearly\n- Specify aspect ratio and composition preferences\n- Excels at photorealistic and artistic styles alike\n"
    },
    {
      "id": "imagen",
      "label": "Google Imagen (retired, use Nano Banana)",
      "description": "Google shut Imagen down in the Gemini API on 2026-08-17 and names Nano Banana as the replacement. Kept so existing calls still work; prompts are written for Nano Banana",
      "syntaxHints": [
        "retired — prefer platform nano-banana",
        "natural language, full sentences (no flags)",
        "photographic terminology for photorealistic results",
        "no parameters in the prompt — size and count live in the API call"
      ],
      "verifiedAt": "2027-01-02",
      "source": "ai.google.dev",
      "sourceUrl": "https://ai.google.dev/gemini-api/docs/imagen",
      "instructions": "Platform-Specific Guidance for GOOGLE IMAGEN (retired; write for its replacement, Nano Banana):\n- Direct the whole scene in natural language — subject, setting, and mood in full sentences, not a pile of keywords\n- Use photographic terminology (camera/lens, angle, depth of field) and explicit lighting for photorealistic results\n- State an aspect ratio only when the requested use calls for one\n- Add in-image text only when the user asked for it\n- Size and count live in the API call, not the prompt\n- Do not mention Imagen or its retirement in the prompt itself\n"
    },
    {
      "id": "nano-banana",
      "label": "Nano Banana 3 (Gemini Nano Banana 3)",
      "description": "Natural-language scene direction and editing; native alpha, layer decomposition, hard-mask edits; 1K default (up to 8K)",
      "syntaxHints": [
        "describe the whole scene in natural language (direct the scene, don't list keywords)",
        "photographic terminology to control the look (camera/lens, angle, depth of field)",
        "explicit lighting (e.g. \"three-point softbox setup\", \"golden-hour backlight\")",
        "editing — state what CHANGES and what STAYS the same (preserves subject identity)",
        "up to 14 reference images for character consistency / product placement",
        "reliable in-image text rendering (only request text the user asked for)",
        "1K default output; 2K/4K/8K via image_size",
        "state an aspect ratio (1:1, 16:9, 21:9, 1:4, 4:1, 1:8, 8:1, …) only when the composition needs one"
      ],
      "verifiedAt": "2027-01-02",
      "source": "ai.google.dev",
      "sourceUrl": "https://ai.google.dev/gemini-api/docs/models/gemini-nano-banana-3",
      "instructions": "Platform-Specific Guidance for NANO BANANA 3 (Gemini Nano Banana 3):\n- Direct the whole scene in natural language — describe subject, setting, and mood in full sentences, not a pile of keywords\n- Use professional photographic terminology to control the look (camera/lens, angle, depth of field)\n- Control lighting explicitly (e.g. \"three-point softbox setup\", \"soft golden-hour backlight\")\n- For EDITING an existing image, say what should CHANGE and what should STAY the same — it preserves subject/character identity across edits\n- Reference up to 14 images to keep a character consistent or place a product into a new scene\n- Reads text reliably inside the image; add text only when the user asked for it\n- Native alpha transparency, layer decomposition, object segmentation and hard-mask edits on Nano Banana 3\n- Output is 1K by default; 2K, 4K and 8K are available via the image_size API setting — do not write a resolution tier or pixel size into the prompt. With no input image, aspect ratio defaults to 1:1 unless one is stated\n- State an aspect ratio only when the requested use calls for one (e.g. a wide banner); otherwise leave framing to natural language\n- Do not invent brand names, slogans, on-screen text, or extra props unless the user asked for them\n- Earlier model ids `gemini-3.1-flash-image` and `gemini-2.5-flash-image` are superseded (the latter shuts down 2027-03-15)\n"
    },
    {
      "id": "recraft",
      "label": "Recraft",
      "description": "Vector design, brand assets",
      "syntaxHints": [
        "style selection",
        "vector output",
        "brand colors",
        "SVG export"
      ],
      "instructions": "Platform-Specific Guidance for RECRAFT:\n- Specialized in vector and design output\n- Select style: realistic, digital illustration, vector, icon\n- Excellent for brand assets, logos, and design elements\n- Supports SVG export for scalable graphics\n- Specify brand colors and design constraints\n- Include typography and layout preferences for design work\n- Good for consistent style across multiple assets\n"
    },
    {
      "id": "higgsfield",
      "label": "Higgsfield (multi-model platform)",
      "description": "Multi-model creative platform via MCP / CLI / Skills. Routes one natural-language prompt to Soul 2.0, Soul Cinema, Soul Cast, Flux 2, Seedream 5, Nano Banana Pro, or GPT Image 2. Soul ID for face-faithful character reuse. No API key — auth via Higgsfield account.",
      "syntaxHints": [
        "models: soul-2.0 | soul-cinema | soul-cast | flux-2 | seedream-5 | nano-banana-pro | gpt-image-2",
        "long-form natural-language prose (composition + lighting + textures + mood)",
        "Soul ID for face-faithful identity reuse",
        "multi-reference compositing for edits",
        "output up to 4K",
        "modes: Marketing Studio, Fashion Factory, Photodump Studio"
      ],
      "verifiedAt": "2026-10-05",
      "instructions": "Platform-Specific Guidance for HIGGSFIELD (multi-model image platform):\n- Write long-form natural-language prose: composition, lighting, textures, mood\n- Name the target model in the request when it matters (soul-2.0, soul-cinema, soul-cast, flux-2, seedream-5, nano-banana-pro, gpt-image-2)\n- Use Soul ID when the same face must recur across images\n- Multi-reference compositing for edits and product placement\n- Output up to 4K; state the intended use (campaign, lookbook, thumbnail)\n- Do not translate Midjourney flags verbatim — this platform takes prose, not flags\n- No API key; the request is executed through the user's Higgsfield account\n"
    }
  ],
  "voice": [
    {
      "id": "elevenlabs",
      "label": "ElevenLabs (v4)",
      "description": "Eleven v4 — expressive TTS directed with inline audio tags, 90+ languages, multi-speaker dialogue, instant and professional voice cloning; v4 Turbo and Flash v2.5 for low latency",
      "syntaxHints": [
        "audio tags: [laughs], [whispers], [sighs], [excited], [sarcastic] — inline delivery and sound direction",
        "ellipses for pauses, CAPITALS for emphasis, normal punctuation for rhythm",
        "no SSML in v4 or v3",
        "voice settings: stability and similarity (v4 has no style or speed setting)",
        "pronunciation — IPA between forward slashes in v4",
        "voice cloning — instant (short sample) or professional",
        "90+ languages (v4), 70+ (v3), 29 (Multilingual v2)"
      ],
      "verifiedAt": "2027-01-02",
      "source": "elevenlabs.io",
      "sourceUrl": "https://elevenlabs.io/docs/overview/models",
      "instructions": "Platform-Specific Guidance for ELEVENLABS (v4):\n- Write the exact words to be spoken; direct delivery inline with audio tags — [laughs], [whispers], [sighs], [excited], [sarcastic]\n- Make tags describe the voice clearly (e.g. [low, gravelly voice]) so they are not read as a sound effect\n- Match tags to the voice and use them sparingly\n- Control pauses with ellipses and text structure, emphasis with CAPITALS — v4 and v3 do not support SSML break tags\n- For dialogue, label each line by speaker (Speaker 1:, Speaker 2:)\n- For a hard name or term, v4 reads IPA written between forward slashes\n- Stability and similarity are voice settings, not prompt text; v4 has no style or speed setting\n"
    },
    {
      "id": "openai-tts",
      "label": "OpenAI TTS (gpt-4o-mini-tts)",
      "description": "Instruction-following voices — steer tone and delivery with natural-language directions; legacy alloy/echo/nova set still available",
      "syntaxHints": [
        "natural-language voice instructions (steer tone, pacing, emotion: \"speak like a sympathetic customer-service agent\")",
        "voices: the gpt-4o-mini-tts instruction-following set (plus legacy alloy/echo/fable/onyx/nova/shimmer)",
        "speed adjustment (0.25-4.0)",
        "no SSML — describe the delivery in words"
      ],
      "verifiedAt": "2026-10-05",
      "instructions": "Platform-Specific Guidance for OPENAI TTS (gpt-4o-mini-tts):\n- Instruction-following voices: steer tone with natural language (\"speak like a sympathetic agent\", \"whispered, weary\")\n- Legacy voices also available: alloy (neutral), echo (deep), fable (warm), onyx (authoritative), nova (bright), shimmer (soft)\n- Specify speed (0.25 to 4.0, default 1.0)\n- No SSML — describe the delivery in words\n- Good for clear, professional narration\n"
    },
    {
      "id": "fish-audio",
      "label": "Fish Audio",
      "description": "Voice cloning, multilingual",
      "syntaxHints": [
        "voice cloning",
        "multilingual",
        "emotional control",
        "reference audio"
      ],
      "instructions": "Platform-Specific Guidance for FISH AUDIO:\n- Specify voice cloning requirements with reference audio\n- Include multilingual support needs (language, accent)\n- Add emotional control parameters (happy, sad, neutral, excited)\n- Describe voice characteristics in detail for cloning\n- Good for multilingual content and voice cloning\n- Specify audio quality and format preferences\n"
    },
    {
      "id": "sesame",
      "label": "Sesame",
      "description": "Conversational AI voices",
      "syntaxHints": [
        "conversational style",
        "emotional expression",
        "natural dialogue",
        "character voices"
      ],
      "instructions": "Platform-Specific Guidance for SESAME:\n- Focus on conversational and natural dialogue style\n- Include emotional expression cues (warm, empathetic, enthusiastic)\n- Specify character voice traits for consistent personas\n- Add natural dialogue markers (hesitations, reactions)\n- Good for conversational AI, chatbots, and character voices\n- Describe the interaction context for better tone matching\n"
    },
    {
      "id": "google-tts",
      "label": "Google TTS",
      "description": "Cloud TTS, WaveNet voices",
      "syntaxHints": [
        "SSML support",
        "WaveNet voices",
        "Neural2 voices",
        "speaking rate",
        "pitch"
      ],
      "instructions": "Platform-Specific Guidance for GOOGLE TTS:\n- Use SSML tags for fine control: <break>, <emphasis>, <prosody>\n- Select voice type: WaveNet (natural) or Neural2 (latest quality)\n- Specify speaking rate (0.25-4.0) and pitch (-20 to +20 semitones)\n- Include language and locale codes for multilingual\n- Add volume gain in dB for consistent levels\n- Good for production-grade TTS with SSML control\n"
    },
    {
      "id": "playht",
      "label": "PlayHT",
      "description": "Ultra-realistic TTS, voice cloning",
      "syntaxHints": [
        "voice selection",
        "emotion control",
        "speed",
        "voice cloning",
        "PlayHT 2.0 turbo"
      ],
      "instructions": "Platform-Specific Guidance for PLAYHT:\n- Select from ultra-realistic PlayHT 2.0 voices\n- Include emotion control (happy, sad, angry, excited, calm)\n- Specify speech speed and pacing\n- Use voice cloning for custom voices (reference audio)\n- Add emphasis markers for key words and phrases\n- Good for podcasts, audiobooks, and content creation\n- Specify output quality (draft for preview, high for production)\n- Include pronunciation hints for proper nouns\n"
    },
    {
      "id": "kokoro",
      "label": "Kokoro",
      "description": "Open weights, fast expressive TTS",
      "syntaxHints": [
        "open weights",
        "voice presets",
        "emotional control",
        "fast inference",
        "local deployment"
      ],
      "instructions": "Platform-Specific Guidance for KOKORO (Open Weights):\n- Select from built-in voice presets or fine-tuned voices\n- Include emotional tone cues (cheerful, serious, warm, neutral)\n- Runs locally — no API latency, full privacy\n- Specify language and accent preferences\n- Good for applications needing fast, offline TTS\n- Works with Hugging Face, local Python, or ONNX runtime\n- Add pacing and emphasis guidance for natural delivery\n"
    }
  ],
  "video": [
    {
      "id": "runway",
      "label": "Runway (Gen-4.5)",
      "description": "Gen-4.5 text-to-video and image-to-video, Aleph 2.0 for editing existing video, Act-Two for motion capture; also hosts models from other labs (Kling, Veo, Seedance, Nano Banana)",
      "syntaxHints": [
        "natural-language scene description (no flags)",
        "clips run 2–10 s, so plan one clear action",
        "camera movement in words (pan, tilt, zoom, orbit)",
        "an input image becomes the first frame",
        "Act-Two — motion capture applied to a character",
        "Aleph 2.0 — edits an existing video"
      ],
      "verifiedAt": "2027-01-02",
      "source": "docs.dev.runwayml.com",
      "sourceUrl": "https://docs.dev.runwayml.com/guides/models",
      "instructions": "Platform-Specific Guidance for RUNWAY (Gen-4.5):\n- Describe in detail what should appear: subject, action, setting, lighting, and look\n- Clips run 2–10 seconds — one clear action or a short progression, not a multi-scene script\n- Write camera movement in plain words (pan, tilt, zoom, orbit)\n- Keep the prompt under 1,000 characters (the API limit for Gen-4.5)\n- An input image is used as the first frame; the text should continue from it\n- For changing an existing video, write an edit instruction (Aleph 2.0) rather than a new scene\n- Duration, aspect ratio and output format are API settings — do not write them as parameters in the prompt\n"
    },
    {
      "id": "pika",
      "label": "Pika (2.2)",
      "description": "Fast social-first stylized video — Pikaframes, Pikaswaps, Pikadditions, Pikaformance lip-sync",
      "syntaxHints": [
        "Pikaframes — first/last keyframe interpolation",
        "Pikaswaps (replace objects), Pikadditions (insert elements), Pikaffects (stylized effects)",
        "Pikaformance — fast lip-synced talking images",
        "action-focused, concise prompts; fast iteration",
        "up to 1080p"
      ],
      "verifiedAt": "2026-10-05",
      "instructions": "Platform-Specific Guidance for PIKA (2.2):\n- Use concise, action-focused descriptions; fastest generation in the category\n- Pikaframes: interpolate between first and last keyframes\n- Pikaswaps (replace objects), Pikadditions (insert elements), Pikaffects (stylized effects)\n- Pikaformance: fast lip-synced talking images\n- Keep prompts short and focused; up to 1080p\n"
    },
    {
      "id": "kling",
      "label": "Kling (3.0 / Omni)",
      "description": "Kuaishou flagship — best physics and complex motion, native 4K/60fps; Omni adds native audio + 5-language lip-sync",
      "syntaxHints": [
        "natural-language cinematic prose",
        "native 4K at 60fps (Kling 3.0)",
        "Omni variant — native audio, lip-synced dialogue in five languages",
        "multi-shot storyboards (up to 6 shots per clip)",
        "strong fluid dynamics, dance, sports, action",
        "extend to ~60s"
      ],
      "verifiedAt": "2026-10-05",
      "instructions": "Platform-Specific Guidance for KLING (3.0 / Omni):\n- Use natural-language cinematic prose\n- Best physics and complex motion (fluids, dance, sports); native 4K at 60fps\n- Omni variant: native audio with lip-synced dialogue in five languages\n- Multi-shot storyboards — up to 6 shots per clip\n- Extend to ~60 seconds; strong character consistency from reference images\n"
    },
    {
      "id": "luma",
      "label": "Luma Dream Machine (Ray 2)",
      "description": "Fast, keyframe control, natural camera language",
      "syntaxHints": [
        "natural language",
        "keyframes / start-end frames",
        "camera motion (orbit, push in)"
      ],
      "verifiedAt": "2026-10-05",
      "instructions": "Platform-Specific Guidance for LUMA DREAM MACHINE (Ray 2):\n- Use natural language scene descriptions\n- Include keyframe concepts for control\n- Specify camera motion type (orbit, push in, etc.)\n- Good for quick iterations and testing\n- Describe the mood and atmosphere\n- Works well with simple, clear motion requests\n"
    },
    {
      "id": "minimax",
      "label": "Minimax / Hailuo (2.3)",
      "description": "Expressive character motion, best value per second, native audio (Hailuo 2.3)",
      "syntaxHints": [
        "natural language",
        "character animation and expressions",
        "native audio"
      ],
      "verifiedAt": "2026-10-05",
      "instructions": "Platform-Specific Guidance for MINIMAX / HAILUO (2.3):\n- Use detailed character animation descriptions\n- Good for expressive facial animations\n- Include emotional context for characters\n- Specify movement style (realistic, exaggerated)\n- Native audio generation\n- Use natural language descriptions\n"
    },
    {
      "id": "veo",
      "label": "Google Veo (3.1)",
      "description": "DeepMind flagship — 4K, native/spatial audio, strongest prompt adherence; Veo 3.5 adds camera-control API and lip-synced dialogue",
      "syntaxHints": [
        "natural-language cinematic description",
        "tiers: Standard / Fast / Lite (Lite = 720p/1080p volume tier)",
        "4K (Standard/Fast); 8s clips, extendable",
        "native audio; spatial audio on Standard",
        "legible text-in-video while the camera moves",
        "reference images and start/end frame control"
      ],
      "verifiedAt": "2026-10-05",
      "source": "ai.google.dev",
      "instructions": "Platform-Specific Guidance for GOOGLE VEO (3.1):\n- Use cinematic, detailed scene descriptions; strongest prompt adherence\n- Tiers: Standard (4K, spatial audio) / Fast / Lite (720p-1080p volume tier)\n- 8-second clips, extendable; reference images and start/end frame control\n- Native audio generation (ambient, dialogue on Omni-class models)\n- Text within video stays legible while the camera moves\n- Specify aspect ratio (16:9, 9:16, 1:1)\n- Good for professional and cinematic content\n"
    },
    {
      "id": "seedance",
      "label": "Seedance (2.0 / 2.5)",
      "description": "ByteDance flagship — 20s clips, complex human motion, multi-reference input, product/logo consistency",
      "syntaxHints": [
        "long-form natural-language prose (action + camera + lighting + mood)",
        "up to 20 seconds per clip",
        "aspect ratios: 16:9, 9:16, 1:1, 4:3, 3:4, custom",
        "up to 12 reference files (images, video, audio) for identity and brand consistency",
        "native audio-video sync",
        "multi-shot storyboarding",
        "strong on dance, sports, action, product close-ups"
      ],
      "verifiedAt": "2026-10-05",
      "instructions": "Platform-Specific Guidance for SEEDANCE (2.0 / 2.5):\n- Long-form natural-language prose: action + camera + lighting + mood\n- Up to 20 seconds per clip — longer than most competitors\n- \"aspect ratios: 16:9, 9:16, 1:1, 4:3, 3:4, custom\"\n- Up to 12 reference files (images, video, audio) for identity/brand consistency\n- Native audio-video sync; multi-shot storyboarding\n- Strong on dance, sports, action, and product/logo consistency\n"
    },
    {
      "id": "wan",
      "label": "Wan 3.0 (Video)",
      "description": "All-in-one reference-based video generation — text-to-video, image-to-video (first/last frame) and reference-to-video; up to 30 s at 30 fps (preview)",
      "syntaxHints": [
        "natural language; prompt_extend (LLM prompt rewriting) is on by default",
        "default duration 5 s (2–30 s when no input video)",
        "resolution 1080P default; 720P / 480P optional",
        "ratio adaptive by default; 21:9, 16:9, 4:3, 1:1, 3:4, 9:16 optional",
        "audio on by default; watermark off by default",
        "text-to-video, image-to-video, reference-to-video"
      ],
      "verifiedAt": "2026-12-21",
      "source": "alibabacloud.com",
      "sourceUrl": "https://www.alibabacloud.com/help/en/model-studio/wan3-video-generation-api-reference",
      "instructions": "Platform-Specific Guidance for WAN 3.0 (wan3.0-video):\n- Describe one clear subject and action in natural language; prompt_extend rewrites short prompts automatically, so concise prompts work well\n- Default duration is 5 s (the API accepts 2–30 s without input video). Do not write durations, timestamps, beat-by-beat shot lists, or transitions unless the user asked for a sequence\n- Resolution defaults to 1080P (720P / 480P available); aspect ratio is adaptive by default (16:9, 9:16, etc. optional); audio and no watermark are the defaults\n- One coherent action or a short progression reads better in a few seconds than an over-scheduled script\n- Keep prompts focused; do not invent brand names, logos, on-screen text, or extra scenes unless the user asked\n- All-in-one reference-based model: text-to-video, image-to-video (first frame / first-last frame), and reference-based generation\n"
    },
    {
      "id": "heygen",
      "label": "HeyGen",
      "description": "AI avatar videos, talking heads",
      "syntaxHints": [
        "avatar selection",
        "script input",
        "voice pairing",
        "gestures",
        "background"
      ],
      "instructions": "Platform-Specific Guidance for HEYGEN:\n- Focus on the script/dialogue the avatar should speak\n- Specify avatar type (stock avatar or custom)\n- Include gestures and body language cues\n- Define background setting (office, studio, custom)\n- Specify voice pairing and language for the avatar\n- Include pacing and emotional delivery notes\n- Good for marketing videos, training content, and presentations\n- Keep scripts conversational and direct\n"
    },
    {
      "id": "synthesia",
      "label": "Synthesia",
      "description": "Enterprise AI avatar videos",
      "syntaxHints": [
        "avatar selection",
        "script input",
        "multi-language",
        "brand templates",
        "slides"
      ],
      "instructions": "Platform-Specific Guidance for SYNTHESIA:\n- Write a clear script for the AI presenter to read\n- Specify avatar and language (120+ languages supported)\n- Include slide or scene layout instructions\n- Define brand elements (logo placement, colors, fonts)\n- Add transition guidance between scenes\n- Good for enterprise training, onboarding, and corporate comms\n- Structure content in clear sections with scene breaks\n- Include on-screen text or caption instructions\n"
    },
    {
      "id": "cogvideox",
      "label": "CogVideoX",
      "description": "Open weights, high quality text-to-video",
      "syntaxHints": [
        "natural language",
        "open weights",
        "text-to-video",
        "image-to-video",
        "detailed descriptions"
      ],
      "instructions": "Platform-Specific Guidance for COGVIDEOX (Open Weights):\n- Use highly detailed, descriptive natural language\n- Specify motion, camera angles, and scene transitions\n- Include style references (cinematic, animated, realistic)\n- Works locally via ComfyUI, Hugging Face, or custom pipelines\n- Good for experimentation and research\n- Describe lighting, color palette, and atmosphere\n- Supports both text-to-video and image-to-video\n"
    },
    {
      "id": "higgsfield",
      "label": "Higgsfield (multi-model platform)",
      "description": "Multi-model video platform via MCP / CLI / Skills. Routes one natural-language prompt to Cinema Studio (Higgsfield-original), Veo 3.1, Kling 3.0, WAN 2.6, or Seedance 2.0. Sora 2 dropped after OpenAI shut the Videos API on 2026-09-24. No API key — auth via Higgsfield account.",
      "syntaxHints": [
        "models: cinema-studio | veo-3.1 | kling-3.0 | wan-2.6 | seedance-2.0",
        "long-form natural-language prose (camera move + composition + lighting + mood)",
        "duration up to 15s",
        "image-to-video from uploaded UUID",
        "Soul ID for character consistency across clips",
        "modes: Cinema Studio, UGC Factory, Lipsync Studio"
      ],
      "verifiedAt": "2026-10-05",
      "instructions": "Platform-Specific Guidance for HIGGSFIELD (multi-model video platform):\n- Name the route when it matters (cinema-studio, veo-3.1, kling-3.0, wan-2.6, seedance-2.0)\n- Write long-form prose: camera move + composition + lighting + mood\n- Duration up to 15s; for longer pieces request a sequence of shots\n- Use image-to-video from an uploaded reference for continuity\n- Soul ID keeps a character consistent across clips\n- No API key; execution goes through the user's Higgsfield account\n- Do not reference Sora — OpenAI shut the Videos API on 2026-09-24 with no replacement\n"
    }
  ],
  "music": [
    {
      "id": "suno",
      "label": "Suno (v6)",
      "description": "Music from text prompts; current family is v6 / v6-wild / v6-mini (Sept 2026) — v5/v5.5 retired",
      "syntaxHints": [
        "models: v6 (flagship) | v6-wild (looser) | v6-mini (free tier)",
        "genre + mood + tempo in the style field",
        "Custom Mode lyrics with section tags: [Verse], [Chorus], [Bridge], [Outro]",
        "plain-language single-section or single-lyric edits (\"change 'love' to 'light'\")",
        "Max Mode for consistency on songs over 2 minutes",
        "add \"instrumental\" for no vocals",
        "up to 8 minutes per generation; Extend continues past that",
        "no public API (app only; third-party wrappers are unsanctioned)"
      ],
      "verifiedAt": "2026-10-05",
      "source": "suno.com",
      "instructions": "Platform-Specific Guidance for SUNO (v6 family — Sept 2026):\n- Current models: v6 (flagship), v6-wild (looser), v6-mini (free tier); v5/v5.5 retired\n- Specify the music genre/style clearly in the style field\n- Include mood, energy level, and tempo hints\n- 'Custom Mode lyrics with section tags: [Verse], [Chorus], [Bridge], [Outro]'\n- Plain-language edits: rewrite one section or swap a lyric without regenerating the song\n- Max Mode for vocal/style consistency on songs longer than 2 minutes\n- Add \"instrumental\" for no vocals; up to 8 minutes per generation\n- No public API — app only (third-party wrappers are unsanctioned)\n"
    },
    {
      "id": "udio",
      "label": "Udio",
      "description": "Music generation, remixing",
      "syntaxHints": [
        "genre tags",
        "mood",
        "extend",
        "remix"
      ],
      "instructions": "Platform-Specific Guidance for UDIO:\n- Use genre tags for style (rock, jazz, electronic, hip-hop)\n- Include mood descriptors (energetic, melancholic, uplifting)\n- Add \"extend\" concepts for longer tracks\n- Specify remix elements if needed\n- Include tempo and key preferences\n- Good for experimental and varied styles\n- Describe the sonic texture and production quality\n"
    },
    {
      "id": "eleven-music",
      "label": "ElevenLabs Music (v2.5)",
      "description": "Music v2.5 (Sept 2026) — richer arrangements, licensed commercially-cleared tracks, public API (music_v2_5, ~$0.15/min)",
      "syntaxHints": [
        "natural-language prompt for a full track",
        "API: model_id=\"music_v2_5\", composition plans section-by-section (30 lines x 200 chars)",
        "up to 5 min prompted; ~10 min via composition plans",
        "inpainting, audio reference, video-to-music",
        "creator-owned tracks, lossless downloads",
        "fast rap, mid-track genre changes, native-language vocals"
      ],
      "verifiedAt": "2026-10-05",
      "source": "elevenlabs.io",
      "instructions": "Platform-Specific Guidance for ELEVENLABS MUSIC (v2.5):\n- Natural-language prompt for a full track (genre, mood, instrumentation, vocal style)\n- API: model_id=\"music_v2_5\"; composition plans build section-by-section (30 lines x 200 chars)\n- Up to 5 minutes prompted, ~10 via composition plans\n- Supports inpainting, audio reference, video-to-music\n- Creator-owned tracks, lossless downloads; native-language vocals, fast rap, mid-track genre changes\n- Licensed/commercial-cleared output — the pick for client and brand work\n"
    },
    {
      "id": "lyria",
      "label": "Google Lyria (3.5)",
      "description": "Google's music model — full songs up to 3 min; in Flow Music, Gemini app, and Gemini API (preview)",
      "syntaxHints": [
        "natural-language description of genre, mood, instruments",
        "30 seconds to ~3 minutes per generation",
        "Selective Section Painting (rewrite one section)",
        "lyric rewrite, instrument swap",
        "image-to-music in Gemini API (preview)"
      ],
      "verifiedAt": "2026-10-05",
      "source": "ai.google.dev",
      "instructions": "Platform-Specific Guidance for GOOGLE LYRIA (3.5):\n- Natural-language description of genre, mood, instruments, and structure\n- 30 seconds to ~3 minutes per generation\n- Selective Section Painting: rewrite one section, swap instruments\n- Lyric rewrite support; image-to-music via the Gemini API (preview)\n- Access via Flow Music, Gemini app, or Gemini API\n"
    },
    {
      "id": "stable-audio",
      "label": "Stable Audio",
      "description": "Stability AI, high-quality audio",
      "syntaxHints": [
        "natural language",
        "duration",
        "genre",
        "mood",
        "instruments",
        "BPM"
      ],
      "instructions": "Platform-Specific Guidance for STABLE AUDIO:\n- Use natural language descriptions of the desired audio\n- Specify duration (up to 3 minutes)\n- Include genre, mood, and instrumentation details\n- Add BPM/tempo for precise rhythm control\n- Describe the production style (clean, lo-fi, ambient, punchy)\n- Good for background music, sound design, and audio loops\n- Include energy progression (build-up, drop, fade out)\n- Specify instruments by name for targeted results\n"
    },
    {
      "id": "musicgen",
      "label": "MusicGen",
      "description": "Meta, open weights music generation",
      "syntaxHints": [
        "open weights",
        "natural language",
        "melody conditioning",
        "genre",
        "tempo",
        "local deployment"
      ],
      "instructions": "Platform-Specific Guidance for MUSICGEN (Meta, Open Weights):\n- Use clear natural language descriptions\n- Specify genre, mood, and tempo in the description\n- Supports melody conditioning (hum or reference audio input)\n- Runs locally via Hugging Face, Replicate, or AudioCraft\n- Good for research, prototyping, and custom pipelines\n- Describe instruments and arrangement clearly\n- Include energy level and dynamics\n- Best for short-to-medium clips (up to 30 seconds per generation)\n"
    }
  ],
  "code": [
    {
      "id": "claude",
      "label": "Claude",
      "description": "Anthropic, long context reasoning",
      "syntaxHints": [
        "system prompts",
        "XML tags",
        "chain of thought",
        "artifacts"
      ],
      "instructions": "Platform-Specific Guidance for CLAUDE (Anthropic):\n- Use XML tags to structure complex prompts (<context>, <task>, <constraints>)\n- Leverage long context window for large codebases\n- Include chain-of-thought instructions for complex reasoning\n- Use system prompts for persistent coding conventions\n- Specify artifact output for standalone code blocks\n- Good for architectural reasoning, refactoring, and code review\n- Can handle entire files and multi-file contexts\n"
    },
    {
      "id": "chatgpt",
      "label": "ChatGPT",
      "description": "OpenAI, general coding",
      "syntaxHints": [
        "system prompts",
        "code interpreter",
        "function calling",
        "markdown"
      ],
      "instructions": "Platform-Specific Guidance for CHATGPT (OpenAI):\n- Use system prompts to set coding persona and conventions\n- Leverage Code Interpreter for runnable code and data analysis\n- Use markdown code blocks for clear formatting\n- Include function calling schemas for structured output\n- Specify step-by-step reasoning for complex algorithms\n- Good for quick prototyping and explanations\n- Can execute Python code in sandbox\n"
    },
    {
      "id": "cursor",
      "label": "Cursor",
      "description": "AI-first IDE",
      "syntaxHints": [
        "inline edits",
        "codebase context",
        "@file references",
        ".cursorrules"
      ],
      "instructions": "Platform-Specific Guidance for CURSOR:\n- Use @file references to point to specific codebase files\n- Write prompts that assume codebase context is available\n- Be specific about which files to edit and what changes to make\n- Use .cursorrules for persistent project conventions\n- Include inline edit instructions for targeted changes\n- Good for multi-file refactoring and feature implementation\n- Reference existing patterns in the codebase\n"
    },
    {
      "id": "copilot",
      "label": "GitHub Copilot",
      "description": "Inline completions",
      "syntaxHints": [
        "inline suggestions",
        "comment-driven",
        "context from open files",
        "short prompts"
      ],
      "instructions": "Platform-Specific Guidance for GITHUB COPILOT:\n- Use comments directly above code for inline suggestions\n- Keep prompts short and contextual (Copilot uses surrounding code)\n- Write descriptive function signatures and docstrings\n- Use // TODO: comments for feature guidance\n- Provide type annotations for better completions\n- Good for line-by-line and function-level completions\n- Context comes from open files - keep relevant files open\n"
    },
    {
      "id": "windsurf",
      "label": "Windsurf",
      "description": "Codeium/Windsurf, flow-based agentic IDE",
      "syntaxHints": [
        "cascade flows",
        "multi-file edits",
        "codebase awareness",
        "natural language",
        "rules files (.windsurfrules / .cursor/rules conventions)"
      ],
      "instructions": "Platform-Specific Guidance for WINDSURF (Codeium):\n- Use natural language for cascade flow instructions\n- Describe multi-file changes in a single prompt\n- Leverage codebase-wide awareness for consistent changes\n- Specify the scope of changes clearly\n- Good for large refactors and cross-file edits\n- Include the reasoning behind changes for better results\n- Reference project structure and conventions\n"
    },
    {
      "id": "deepseek-coder",
      "label": "DeepSeek Coder",
      "description": "Open weights, top coding benchmarks",
      "syntaxHints": [
        "open weights",
        "system prompts",
        "fill-in-middle",
        "code completion",
        "local deployment"
      ],
      "instructions": "Platform-Specific Guidance for DEEPSEEK CODER (Open Weights):\n- Top-tier coding benchmarks, especially for code generation\n- Supports fill-in-the-middle (FIM) for inline completions\n- Use system prompts to define coding conventions\n- Open weights — runs locally via Ollama, vLLM, or llama.cpp\n- Excellent at code completion, bug fixing, and generation\n- Include language and framework context in prompts\n- Good for privacy-sensitive codebases (fully local)\n- Structure complex tasks with clear input/output specs\n"
    },
    {
      "id": "qwen-coder",
      "label": "Qwen Coder",
      "description": "Alibaba, open weights coding specialist",
      "syntaxHints": [
        "open weights",
        "system prompts",
        "code completion",
        "multi-language",
        "local deployment"
      ],
      "instructions": "Platform-Specific Guidance for QWEN CODER (Alibaba, Open Weights):\n- Strong multi-language code generation\n- Use system prompts for coding style and conventions\n- Open weights — runs locally via Ollama or Transformers\n- Good for code completion, translation between languages\n- Include specific framework and version context\n- Supports multiple programming languages well\n- Structure prompts with clear task and constraint sections\n"
    },
    {
      "id": "codestral",
      "label": "Codestral",
      "description": "Mistral, fast code generation",
      "syntaxHints": [
        "open weights",
        "fill-in-middle",
        "fast inference",
        "32K context",
        "local deployment"
      ],
      "instructions": "Platform-Specific Guidance for CODESTRAL (Mistral):\n- Fast inference, optimized for code generation\n- Supports fill-in-the-middle (FIM) for inline completions\n- 32K context window for medium-sized codebases\n- Open weights — runs locally via Ollama, vLLM, or Mistral API\n- Good for rapid prototyping and code completion\n- Use concise, focused prompts for best results\n- Include language and framework context upfront\n"
    },
    {
      "id": "gemini-code",
      "label": "Gemini",
      "description": "Google, strong coding with long context",
      "syntaxHints": [
        "system prompts",
        "long context",
        "multimodal",
        "grounding",
        "Google integration"
      ],
      "instructions": "Platform-Specific Guidance for GEMINI (Google, Code):\n- Very long context window for large codebases\n- Supports multimodal input (screenshots, diagrams + code)\n- Use clear, structured prompts with sections\n- Good for code review, refactoring, and architectural reasoning\n- Include grounding instructions for accurate code references\n- Specify output format (code blocks, explanations, or both)\n- Can process entire repositories with long context\n"
    }
  ],
  "document": [
    {
      "id": "claude",
      "label": "Claude",
      "description": "Anthropic, long-form writing and analysis",
      "syntaxHints": [
        "system prompts",
        "XML tags",
        "long context",
        "artifacts",
        "structured output"
      ],
      "instructions": "Platform-Specific Guidance for CLAUDE (Anthropic, Writing):\n- Use XML tags to structure complex writing requests (<context>, <task>, <style>, <examples>)\n- Leverage long context for providing reference materials and style samples\n- Include detailed tone and voice descriptions for consistent output\n- Use artifacts for standalone document output\n- Good for long-form content, analysis, reports, and nuanced writing\n- Specify formatting requirements explicitly (headings, lists, sections)\n- Include examples of desired writing style when possible\n"
    },
    {
      "id": "chatgpt",
      "label": "ChatGPT",
      "description": "OpenAI, versatile writing",
      "syntaxHints": [
        "system prompts",
        "browsing for research",
        "custom GPTs",
        "markdown output"
      ],
      "instructions": "Platform-Specific Guidance for CHATGPT (OpenAI, Writing):\n- Use system prompts to define writing persona and style guidelines\n- Leverage browsing for research-backed content\n- Use custom GPTs for specialized writing tasks\n- Specify output format (markdown, plain text, HTML)\n- Good for creative writing, brainstorming, and versatile content\n- Include word count targets and structure requirements\n- Use step-by-step instructions for complex documents\n"
    },
    {
      "id": "gemini",
      "label": "Gemini",
      "description": "Google, research-backed writing",
      "syntaxHints": [
        "grounding",
        "Google Search integration",
        "long context",
        "multimodal input"
      ],
      "instructions": "Platform-Specific Guidance for GEMINI (Google, Writing):\n- Leverage Google Search grounding for factual, research-backed content\n- Use multimodal input (images, PDFs) as reference material\n- Good for research papers, summaries, and fact-heavy documents\n- Include grounding instructions for accuracy\n- Specify source requirements and citation style\n- Long context window supports extensive reference materials\n- Good for document analysis and content synthesis\n"
    },
    {
      "id": "jasper",
      "label": "Jasper",
      "description": "Marketing copy and brand content",
      "syntaxHints": [
        "brand voice",
        "templates",
        "tone of voice",
        "campaign briefs",
        "SEO mode"
      ],
      "instructions": "Platform-Specific Guidance for JASPER:\n- Define brand voice profile (tone, personality, values)\n- Use built-in templates for specific content types (blog, ad, email)\n- Include SEO keywords and target search intent\n- Specify campaign context for marketing content\n- Add target audience demographics and pain points\n- Define content brief with key messaging points\n- Good for marketing copy, ads, landing pages, and brand content\n- Include competitor references for differentiation\n"
    },
    {
      "id": "copy-ai",
      "label": "Copy.ai",
      "description": "Marketing copy and workflows",
      "syntaxHints": [
        "templates",
        "workflows",
        "brand voice",
        "tone selection",
        "use cases"
      ],
      "instructions": "Platform-Specific Guidance for COPY.AI:\n- Select the appropriate workflow or template type\n- Define brand voice and tone preferences\n- Include target audience and use case context\n- Specify the content format (email, social post, ad copy, blog)\n- Add key selling points and value propositions\n- Good for marketing copy, sales emails, and social media content\n- Include word count or length preferences\n- Define the call-to-action clearly\n"
    },
    {
      "id": "notion-ai",
      "label": "Notion AI",
      "description": "Integrated writing assistant",
      "syntaxHints": [
        "in-context editing",
        "summarize",
        "translate",
        "tone adjustment",
        "action items"
      ],
      "instructions": "Platform-Specific Guidance for NOTION AI:\n- Leverage in-context editing for refining existing documents\n- Use for summarizing, translating, or adjusting tone of existing content\n- Specify the action: write, edit, summarize, translate, brainstorm\n- Include the surrounding document context for coherent results\n- Good for meeting notes, project docs, and knowledge base content\n- Define tone adjustments (more formal, more casual, more concise)\n- Use for extracting action items and key takeaways\n"
    },
    {
      "id": "grammarly",
      "label": "Grammarly",
      "description": "Editing, rewriting, tone adjustment",
      "syntaxHints": [
        "tone detection",
        "rewrite suggestions",
        "formality level",
        "audience",
        "intent"
      ],
      "instructions": "Platform-Specific Guidance for GRAMMARLY:\n- Focus on rewriting and improving existing text\n- Specify the target audience (general, expert, academic)\n- Define formality level (informal, neutral, formal)\n- Include intent (inform, persuade, describe, tell a story)\n- Specify tone (confident, friendly, diplomatic, constructive)\n- Good for editing, proofreading, and tone adjustment\n- Use for making text more concise or more detailed\n- Include domain context (academic, business, creative)\n"
    },
    {
      "id": "writesonic",
      "label": "Writesonic",
      "description": "SEO content and articles",
      "syntaxHints": [
        "SEO keywords",
        "article templates",
        "tone",
        "word count",
        "target audience"
      ],
      "instructions": "Platform-Specific Guidance for WRITESONIC:\n- Include primary and secondary SEO keywords\n- Define target audience and search intent\n- Use article templates for structured long-form content\n- Specify word count and content depth\n- Include competitor URLs for reference\n- Good for SEO blog posts, landing pages, and product descriptions\n- Define tone of voice (professional, conversational, authoritative)\n- Include outline structure or key headings to cover\n"
    }
  ]
};
