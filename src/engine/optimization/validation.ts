/**
 * Deterministic output checks for compiled prompts.
 *
 * Two rules matter for a compiled prompt to be usable as-is:
 *   1. No bracketed placeholders or fill-in slots. An email that says
 *      "Dear [Landlord Name]" is not a finished artifact; the compiler should
 *      write a natural generic form or leave the unknown detail out.
 *   2. A length budget so short requests do not turn into multi-thousand
 *      character specifications. Explicit detail is still allowed up to the
 *      cap, and a long original prompt raises the cap so nothing the user
 *      actually wrote gets dropped.
 *
 * Everything here is pure and deterministic.
 */

import type { Category, Mode } from '../config/categories.js';

export type PromptValidationIssueCode = 'bracket_placeholder' | 'length_budget';

export interface PromptValidationIssue {
  code: PromptValidationIssueCode;
  message: string;
  matches?: string[];
  budgetChars?: number;
  actualChars?: number;
}

export interface PromptValidation {
  ok: boolean;
  issues: PromptValidationIssue[];
}

/** Concise/simple requests get the tightest budget (chars, not tokens). */
export const CONCISE_CHAR_BUDGET = 500;
/** Image / video / voice / music prompts get a medium budget. */
export const MEDIA_CHAR_BUDGET = 800;
/** Detailed / technical / structured text prompts. */
export const DEFAULT_CHAR_BUDGET = 1200;
/** Headroom added to the original prompt length so long prompts are preserved. */
export const RAW_PROMPT_ALLOWANCE = 250;

const MEDIA_CATEGORIES: ReadonlySet<Category> = new Set(['image', 'video', 'voice', 'music']);

export function isMediaCategory(category: Category): boolean {
  return MEDIA_CATEGORIES.has(category);
}

/**
 * Maximum characters for a compiled prompt. The base cap is selected from the
 * mode/category; `max(cap, originalPromptChars + 250)` keeps long source
 * prompts from being truncated.
 */
export function promptCharBudget(mode: Mode, category: Category, originalPromptChars = 0): number {
  const base =
    mode === 'concise' || mode === 'simple'
      ? CONCISE_CHAR_BUDGET
      : isMediaCategory(category)
        ? MEDIA_CHAR_BUDGET
        : DEFAULT_CHAR_BUDGET;
  return Math.max(base, Math.max(0, originalPromptChars) + RAW_PROMPT_ALLOWANCE);
}

const PLACEHOLDER_KEYWORDS = new Set([
  'name', 'names', 'full name', 'first name', 'last name', 'your name', 'my name',
  'landlord', 'landlord name', 'tenant', 'tenant name', 'property manager',
  'date', 'today', 'time', 'deadline', 'email', 'e-mail', 'email address',
  'address', 'street', 'street address', 'city', 'state', 'zip', 'zip code', 'postal code', 'country',
  'phone', 'phone number', 'company', 'company name', 'brand', 'brand name',
  'product', 'product name', 'client', 'client name', 'customer', 'customer name',
  'recipient', 'recipient name', 'sender', 'user', 'author', 'title', 'subject', 'topic', 'industry',
  'audience', 'link', 'url', 'website', 'amount', 'price', 'total', 'number', 'id',
  'username', 'password', 'value', 'text', 'insert', 'insert here', 'insert name', 'insert date',
  'placeholder', 'optional', 'signature', 'attachment', 'goal', 'budget', 'duration', 'resolution',
  'aspect ratio', 'language', 'platform', 'location', 'venue', 'role', 'tag', 'tags', 'keyword',
  'keywords', 'todo', 'tbd', 'xxx',
]);

const PLACEHOLDER_PREFIXES: RegExp[] = [
  /^(insert|enter|add|your|my|recipient|client|customer|landlord|tenant|company|brand|product)\b/i,
];

/** Structural XML-ish section tags a compiled prompt may legitimately use. */
const STRUCTURAL_TAGS = new Set([
  'context', 'task', 'format', 'style', 'requirements', 'output', 'role', 'instructions',
  'constraints', 'persona', 'example', 'examples', 'goal', 'rules', 'input', 'deliverable',
  'deliverables', 'audience', 'tone', 'scope', 'background', 'objective', 'summary', 'notes',
]);

/** Patterns that look like code (regex classes, numeric arrays, checkboxes). */
function looksLikeCodeBracket(inner: string): boolean {
  if (!inner) return true;
  if (/^[ xX]$/.test(inner)) return true;                               // markdown checkbox
  if (/^[\d\s,.;:+*=<>%$€£¥|&!-]+$/.test(inner)) return true;            // numbers / operators
  if (/^["'`].*["'`]$/.test(inner)) return true;                          // quoted literal
  if (/^(?:a-z|A-Z|0-9)(?:[a-zA-Z0-9_-]*)$/.test(inner)) return true;     // a-z, a-zA-Z0-9_, A-Z
  if (inner.includes('\\')) return true;                                   // escaped regex class
  if (/^\^/.test(inner)) return true;                                      // negated class / footnote marker
  if (/(?:a-z|A-Z|0-9)/.test(inner) && /^[a-zA-Z0-9_-]+$/.test(inner)) return true; // full char class
  return false;
}

function isPlaceholderInner(inner: string): boolean {
  if (inner === '...' || inner === '…') return true;
  if (/\s/.test(inner)) return true;                       // "your name", "date of birth"
  if (/[_/]/.test(inner)) return true;                     // "your_name", "first/last name"
  if (/\.\.\.|…/.test(inner)) return true;
  if (/^[A-Z][A-Z0-9 _-]*[A-Z0-9]$/.test(inner)) return true; // ALL CAPS or Title-Case words
  if (/^[A-Z][a-z]+$/.test(inner)) return true;            // "Landlord", "Company"
  if (PLACEHOLDER_KEYWORDS.has(inner.toLowerCase())) return true;
  if (PLACEHOLDER_PREFIXES.some((re) => re.test(inner))) return true;
  return false;
}

/**
 * Find bracketed placeholders in a prompt: square-bracket labels
 * ("[Your Name]"), curly-brace template slots ("{{name}}") and angle-bracket
 * fill-ins ("<date>", "<your name>"). Structural tags (<context>, </task>),
 * markdown links, regex classes, array indexes and checkboxes are ignored.
 */
export function findBracketPlaceholders(text: string): string[] {
  if (!text) return [];
  const matches: string[] = [];

  // Square brackets
  const sq = /\[([^\[\]\n]{0,80})\]/g;
  let m: RegExpExecArray | null;
  while ((m = sq.exec(text)) !== null) {
    const inner = (m[1] ?? '').trim();
    const start = m.index;
    const end = sq.lastIndex;
    const prev = start > 0 ? text[start - 1] : '';
    const next = end < text.length ? text[end] : '';
    if (!inner) continue;
    if (next === '(') continue;                         // markdown link [text](url)
    if (next === '[') continue;
    if (prev && /[A-Za-z0-9_)\].\\]/.test(prev)) continue; // index access / escaped bracket
    if (looksLikeCodeBracket(inner)) continue;
    if (isPlaceholderInner(inner)) matches.push(m[0]);
  }

  // Curly-brace template slots
  const curly = /\{\{\s*([^{}\n]{0,80}?)\s*\}\}/g;
  while ((m = curly.exec(text)) !== null) {
    const inner = (m[1] ?? '').trim();
    if (!inner) continue;
    if (/[A-Za-z]/.test(inner) || inner === '...' || inner === '…') matches.push(m[0]);
  }

  // Angle-bracket fill-ins (not XML/HTML tags, not generic type params)
  const angle = /<([^<>\n]{1,80})>/g;
  while ((m = angle.exec(text)) !== null) {
    const inner = (m[1] ?? '').trim();
    const start = m.index;
    const prev = start > 0 ? text[start - 1] : '';
    if (!inner) continue;
    if (/^[/!?]/.test(inner) || inner.endsWith('/')) continue; // closing tag, comment, self-closing
    if (inner.includes('=')) continue;                         // HTML/JSX attribute
    if (prev && /[A-Za-z0-9_)\]$]/.test(prev)) continue;       // generic type / comparison
    const lower = inner.toLowerCase();
    if (STRUCTURAL_TAGS.has(lower)) continue;                  // <context>, <Task>, <Format>…
    const hasSpace = /\s/.test(inner);
    const keyword = PLACEHOLDER_KEYWORDS.has(lower);
    const allCaps = /^[A-Z][A-Z0-9 _-]+$/.test(inner);
    if (keyword || hasSpace || /\.\.\.|…/.test(inner) || allCaps) {
      matches.push(m[0]);
    }
  }

  return matches;
}

export interface PromptValidationOptions {
  budgetChars?: number;
}

export function validateOptimizedPrompt(
  prompt: string,
  opts: PromptValidationOptions = {},
): PromptValidation {
  const issues: PromptValidationIssue[] = [];
  const matches = findBracketPlaceholders(prompt);
  if (matches.length) {
    issues.push({
      code: 'bracket_placeholder',
      message: `Compiled prompt contains ${matches.length} bracketed placeholder(s): ${matches.slice(0, 5).join(', ')}${matches.length > 5 ? ', …' : ''}`,
      matches,
    });
  }
  if (opts.budgetChars !== undefined && prompt.length > opts.budgetChars) {
    issues.push({
      code: 'length_budget',
      message: `Compiled prompt is ${prompt.length} characters, over the ${opts.budgetChars}-character budget.`,
      budgetChars: opts.budgetChars,
      actualChars: prompt.length,
    });
  }
  return { ok: issues.length === 0, issues };
}

/**
 * Deterministic last-resort trim when an LLM still overshoots the budget after
 * a tightening pass. Cuts at the last sentence boundary in the second half of
 * the budget, else at the last word boundary.
 */
export function trimToCharBudget(text: string, budget: number): string {
  if (text.length <= budget) return text;
  const limit = Math.max(1, Math.floor(budget));
  const slice = text.slice(0, limit);
  const half = Math.floor(slice.length * 0.5);
  for (let i = slice.length - 1; i >= half; i--) {
    const ch = slice[i];
    const boundary =
      ch === '\n' ||
      ((ch === '.' || ch === '!' || ch === '?' || ch === ';') &&
        (i + 1 === slice.length || /\s/.test(slice[i + 1])));
    if (boundary) {
      const cut = slice.slice(0, i + 1).trimEnd();
      if (cut.length >= half) return cut;
    }
  }
  const space = slice.lastIndexOf(' ');
  if (space > 0) return slice.slice(0, space).trimEnd();
  return slice.trimEnd();
}
