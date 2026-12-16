import type { Category } from '../config/categories.js';

/**
 * Task profiles — the job the compiled prompt must instruct, independent of
 * which platform dialect it is written in.
 *
 * Why this exists (see docs/roadmap/EXPANSION-ROADMAP.md §5): OCR, transcription,
 * SVG, RAG answering, and agent instructions are TASKS, not new platform
 * categories. A category answers "what broad kind of prompt is this?"; a task
 * profile answers "what must the resulting prompt make the model actually do?".
 * Keeping them separate avoids multiplying analyzer routes and strategies for
 * what is really one instruction block.
 *
 * Explicit-only by design: callers pass `task`, nothing is auto-inferred. An
 * inferred second taxonomy would silently change established behavior.
 *
 * Profiles are category-scoped by `categories`, but the engine does not block a
 * profile used outside them — the guidance is still valid prose. It is a hint
 * for tooling, not a gate.
 */

export const TASK_PROFILE_IDS = [
  'vector-illustration',
  '3d-asset',
  'ocr-extraction',
  'transcription',
  'grounded-answer',
  'retrieval-query-rewrite',
  'agent-instructions',
  'assumptions-first',
] as const;

export type TaskProfileId = (typeof TASK_PROFILE_IDS)[number];

export interface TaskProfile {
  id: TaskProfileId;
  label: string;
  description: string;
  categories: Category[];
  /** Verbatim block rendered into the rewrite system prompt. */
  instruction: string;
}

export const TASK_PROFILES: Record<TaskProfileId, TaskProfile> = {
  'vector-illustration': {
    id: 'vector-illustration',
    label: 'Vector illustration (SVG)',
    description: 'Clean vector/SVG artwork: flat fills, crisp strokes, editable geometry — not a rendered photograph.',
    categories: ['image'],
    instruction: `Task Profile: VECTOR ILLUSTRATION (SVG)
- State the artifact kind (icon, logo, illustration, diagram) and the exact canvas or aspect ratio.
- Describe shapes as geometry: circles, strokes, corner radius, alignment — not materials or textures.
- Use a small, explicit palette; name the colors or give hex values.
- Require clean vector output: flat fills, crisp strokes, no photographic texture.
- List what must NOT appear: gradients, grain, drop shadows, 3D bevels, raster-only effects.
- If text appears, quote it exactly and specify weight, case, and placement.
- Ask for layered/editable output when the platform supports it.
- Do not carry over raster-platform flags (e.g. Midjourney parameters) into a vector brief.`,
  },

  '3d-asset': {
    id: '3d-asset',
    label: '3D asset brief',
    description: 'A brief for a 3D-generation platform: topology, face budget, PBR maps, scale, pose, export formats.',
    categories: ['image', 'chat', 'code'],
    instruction: `Task Profile: 3D ASSET BRIEF
- State the artifact and its use: game asset, 3D print, AR/VR prop, cinematic model, product configurator.
- Give real-world scale and units, and say where the origin must sit (base for print, center for props).
- Specify topology and a face budget: quad for editing/subdivision/rigging, triangle for real-time.
- List the material maps needed (base color, metallic, roughness, normal, emission) and the texture resolution.
- Characters: state the pose (A-pose or T-pose) and whether the mesh must be rig-ready.
- Name the export formats required (GLB, FBX, OBJ, STL, USDZ, 3MF) and note which preserve quads.
- For printing: require a watertight/manifold mesh and state the target print size.
- Do not use 2D camera language (lens, f-stop, bokeh) as the primary control — it does not map to geometry.`,
  },

  'ocr-extraction': {
    id: 'ocr-extraction',
    label: 'OCR / document extraction',
    description: 'Transcribe exactly what is visible: layout, tables, uncertainty — no silent reconstruction.',
    categories: ['document'],
    instruction: `Task Profile: OCR / DOCUMENT EXTRACTION
- Transcribe only what is visible. Never reconstruct, infer, correct, or "finish" missing text.
- Preserve reading order and layout: columns, headers, footers, captions, form fields.
- Mark unreadable spans as [illegible] and state where they are; do not guess.
- Return a strict output schema (named fields, page numbers, table rows/columns).
- Represent merged table cells explicitly; keep numbers, dates, and IDs character-exact.
- State the language(s) and whether to normalize whitespace or de-hyphenate line breaks.
- No commentary, summary, or translation outside the requested schema unless asked.`,
  },

  transcription: {
    id: 'transcription',
    label: 'Transcription',
    description: 'Faithful speech-to-text: speakers, timestamps, disfluency policy, uncertain spans.',
    categories: ['document'],
    instruction: `Task Profile: TRANSCRIPTION
- Transcribe spoken wording faithfully; do not summarize or paraphrase.
- Label speakers (Speaker 1, Speaker 2) and define the timestamp format and granularity.
- Mark uncertain words as [inaudible 00:12] rather than inventing plausible ones.
- State the punctuation policy, and whether to keep or drop filler words and false starts.
- Keep names, numbers, and units exact; note code-switching between languages.
- Output the exact requested format (plain text, SRT, VTT, or JSON) with its schema.
- Preserve overlapping speech or non-speech events when they carry meaning.`,
  },

  'grounded-answer': {
    id: 'grounded-answer',
    label: 'Grounded answer (RAG)',
    description: 'Answer only from supplied evidence, with citations and explicit insufficient-evidence behavior.',
    categories: ['chat'],
    instruction: `Task Profile: GROUNDED ANSWER (RAG)
- Answer only from the provided sources. Do not add facts from prior knowledge.
- Cite the supporting source for every material claim; never fabricate a citation.
- If the sources do not contain the answer, say the evidence is insufficient and name what is missing.
- Distinguish "absent from the sources" from "the sources contradict each other", and show both sides with dates.
- Quote short spans where exact wording matters (policies, numbers, definitions).
- Flag stale or superseded sources instead of blending them silently.
- Keep the answer scoped to the question; list unresolved questions at the end.`,
  },

  'retrieval-query-rewrite': {
    id: 'retrieval-query-rewrite',
    label: 'Retrieval query rewrite',
    description: 'Turn a user question into retrieval queries — entities, constraints, and synonyms preserved.',
    categories: ['chat'],
    instruction: `Task Profile: RETRIEVAL QUERY REWRITE
- Output retrieval queries only — do not answer the question.
- Preserve every entity, number, date, and explicit filter exactly as written.
- Expand acronyms and add domain synonyms that a source document would actually use.
- Split multi-intent questions into separate queries, one intent each.
- State the number of queries and the output shape (JSON array or one per line).
- Keep the original language; add a translated variant only when the corpus is bilingual.
- Do not introduce constraints the user did not state.`,
  },

  'agent-instructions': {
    id: 'agent-instructions',
    label: 'Agent instructions',
    description: 'System instructions for an agent: tools, boundaries, stopping and failure rules.',
    categories: ['chat', 'code'],
    instruction: `Task Profile: AGENT INSTRUCTIONS
- Define the role, the goal, and the exact stop condition (when the task is done).
- Enumerate the allowed tools with when to use and when NOT to use each; never invent tools or parameters.
- State permission boundaries and require explicit confirmation before destructive or irreversible actions.
- Classify each action as a two-way door (reversible) or a one-way door (irreversible: send email, delete, pay, publish, deploy); require explicit human approval before every one-way-door action.
- State the trust rung for each capability: do it by hand → a narrow skill with an objective check → automate reversible work while keeping human approval on one-way doors.
- Name the objective check for every automated step (test, command, assertion, or file diff) that confirms it worked.
- Define failure behavior: retry, escalate, ask the user, or stop — for each failure class.
- Specify the output contract (format, required fields) the agent must satisfy before finishing.
- Add handoff rules if more than one agent is involved (who receives what, and when).
- Keep every rule observable and testable; avoid vague directives like "be helpful".`,
  },

  'assumptions-first': {
    id: 'assumptions-first',
    label: 'Assumptions first',
    description: 'Restate the goal in plain words, list the top three assumptions and what would falsify each, then proceed.',
    categories: ['chat', 'code', 'document'],
    instruction: `Task Profile: ASSUMPTIONS FIRST
- Before doing the work, restate the user's goal in your own plain words.
- List your top three assumptions about scope, audience, and constraints.
- For each assumption, state what evidence or answer would prove it false.
- If a load-bearing assumption is uncertain, ask one pointed question before proceeding; otherwise proceed.
- Then do the requested work; the restatement is a check, not a replacement for the deliverable.
- Keep the restatement and assumptions short and concrete; avoid vague disclaimers.`,
  },
};

export function isTaskProfileId(value: unknown): value is TaskProfileId {
  return typeof value === 'string' && (TASK_PROFILE_IDS as readonly string[]).includes(value);
}

export function getTaskProfile(value: unknown): TaskProfile | undefined {
  return isTaskProfileId(value) ? TASK_PROFILES[value] : undefined;
}

/**
 * Render the profile block for the system prompt. Returns '' when no task was
 * requested, so the no-task path stays byte-identical to pre-Phase-1 behavior.
 */
export function renderTaskSection(value: unknown): string {
  const profile = getTaskProfile(value);
  if (!profile) return '';
  return `\n${profile.instruction}`;
}

/** Public discovery payload for `list_tasks`. */
export function listTaskProfiles(): Array<Pick<TaskProfile, 'id' | 'label' | 'description' | 'categories'>> {
  return TASK_PROFILE_IDS.map((id) => {
    const p = TASK_PROFILES[id];
    return { id: p.id, label: p.label, description: p.description, categories: p.categories };
  });
}
