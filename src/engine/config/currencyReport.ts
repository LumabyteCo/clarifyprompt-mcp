import { createHash } from 'node:crypto';
import type { CategoryConfig } from './categories.js';
import { platformCurrency, reviewDueDays, type CurrencyStatus } from './currency.js';

/**
 * Currency review report (Phase 4 / P4-1).
 *
 * Report-only by construction: nothing here writes to `packs/`. The scheduled
 * job produces a human-reviewable list of facts that need attention:
 *
 *   - review-due   — verification date older than the window
 *   - unverified   — no date was ever recorded
 *   - no sourceUrl — nothing machine-checkable to watch
 *   - source-changed / source-unreachable — from the optional fetch pass
 *   - source-blocked — the site refuses automated visits (a warning, not a failure)
 *
 * Change detection is deliberately shallow: it hashes normalized page text and
 * reports THAT the primary source moved. It never claims to know what changed
 * or that a fact is wrong — that judgement belongs to the human reviewer.
 * Fetching is injected so tests never touch the network, and callers must use
 * the hardened public-URL fetcher (`security/safeFetch.ts`).
 */

export interface CurrencyItem {
  category: string;
  id: string;
  label: string;
  verifiedAt?: string;
  status: CurrencyStatus;
  ageDays?: number;
  reviewDue: boolean;
  source?: string;
  sourceUrl?: string;
}

export interface CurrencyInventory {
  generatedAt: string;
  reviewWindowDays: number;
  totals: {
    platforms: number;
    verified: number;
    reviewDue: number;
    unverified: number;
    withSourceUrl: number;
  };
  byCategory: Record<string, { platforms: number; reviewDue: number; unverified: number }>;
  items: CurrencyItem[];
  reviewDue: CurrencyItem[];
  unverified: CurrencyItem[];
  missingSourceUrl: CurrencyItem[];
}

export interface VerificationSnapshot {
  url: string;
  sha256: string;
  capturedAt: string;
}

export type SnapshotMap = Record<string, VerificationSnapshot>;

export type UrlCheckStatus = 'unchanged' | 'changed' | 'new' | 'blocked' | 'unreachable';

/** Answers that mean "not for automated visitors", as opposed to a page that moved or a site that is down. */
const REFUSED_STATUSES = new Set([401, 403, 429, 451]);

export interface UrlCheck {
  category: string;
  id: string;
  label: string;
  url: string;
  status: UrlCheckStatus;
  previousSha?: string;
  currentSha?: string;
  error?: string;
}

export function buildInventory(
  categories: CategoryConfig[],
  opts: { now?: number | Date; reviewWindowDays?: number } = {},
): CurrencyInventory {
  const now = opts.now ?? Date.now();
  const windowDays = opts.reviewWindowDays ?? reviewDueDays();
  const items: CurrencyItem[] = [];

  for (const category of categories) {
    for (const platform of category.platforms ?? []) {
      const currency = platformCurrency(platform, now, windowDays);
      items.push({
        category: category.id,
        id: platform.id,
        label: platform.label,
        ...(currency.verifiedAt ? { verifiedAt: currency.verifiedAt } : {}),
        status: currency.status,
        ...(currency.ageDays !== undefined ? { ageDays: currency.ageDays } : {}),
        reviewDue: currency.reviewDue,
        ...(platform.source ? { source: platform.source } : {}),
        ...(platform.sourceUrl ? { sourceUrl: platform.sourceUrl } : {}),
      });
    }
  }

  items.sort((a, b) => (a.category === b.category ? a.id.localeCompare(b.id) : a.category.localeCompare(b.category)));

  const reviewDue = items.filter((i) => i.reviewDue);
  const unverified = items.filter((i) => i.status === 'unverified');
  const missingSourceUrl = items.filter((i) => !i.sourceUrl);

  const byCategory: CurrencyInventory['byCategory'] = {};
  for (const item of items) {
    const bucket = (byCategory[item.category] ??= { platforms: 0, reviewDue: 0, unverified: 0 });
    bucket.platforms++;
    if (item.reviewDue) bucket.reviewDue++;
    if (item.status === 'unverified') bucket.unverified++;
  }

  return {
    generatedAt: new Date(typeof now === 'number' ? now : now.getTime()).toISOString(),
    reviewWindowDays: windowDays,
    totals: {
      platforms: items.length,
      verified: items.filter((i) => i.status === 'verified').length,
      reviewDue: reviewDue.length,
      unverified: unverified.length,
      withSourceUrl: items.filter((i) => i.sourceUrl).length,
    },
    byCategory,
    items,
    reviewDue,
    unverified,
    missingSourceUrl,
  };
}

/**
 * Normalize fetched page text for hashing. Strips scripts/styles/tags, drops
 * volatile attributes (nonces, timestamps are text-level and survive — callers
 * should expect some noise), and collapses whitespace so cosmetic markup
 * churn does not raise a false alarm.
 */
export function normalizeForHash(text: string): string {
  return text
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function hashText(text: string): string {
  return createHash('sha256').update(normalizeForHash(text)).digest('hex');
}

export function snapshotKey(item: Pick<CurrencyItem, 'category' | 'id'>): string {
  return `${item.category}/${item.id}`;
}

/**
 * Fetch each distinct verification URL once and classify it against the stored
 * snapshots. Never throws: a failed fetch becomes `unreachable`, or `blocked`
 * when the site refuses automated visits.
 */
export async function checkVerificationUrls(
  items: CurrencyItem[],
  snapshots: SnapshotMap,
  fetchText: (url: string) => Promise<string>,
): Promise<UrlCheck[]> {
  const results = new Map<string, { sha?: string; error?: string; blocked?: boolean }>();

  for (const item of items) {
    if (!item.sourceUrl) continue;
    if (!results.has(item.sourceUrl)) {
      try {
        const body = await fetchText(item.sourceUrl);
        results.set(item.sourceUrl, { sha: hashText(body) });
      } catch (err) {
        const { message, status } = err as Error & { status?: number };
        results.set(item.sourceUrl, { error: message, blocked: status !== undefined && REFUSED_STATUSES.has(status) });
      }
    }
  }

  const checks: UrlCheck[] = [];
  for (const item of items) {
    if (!item.sourceUrl) continue;
    const fetched = results.get(item.sourceUrl)!;
    const previous = snapshots[snapshotKey(item)]?.sha256;
    const base = { category: item.category, id: item.id, label: item.label, url: item.sourceUrl };

    if (fetched.error !== undefined) {
      checks.push({ ...base, status: fetched.blocked ? 'blocked' : 'unreachable', ...(previous ? { previousSha: previous } : {}), error: fetched.error });
    } else if (!previous) {
      checks.push({ ...base, status: 'new', currentSha: fetched.sha });
    } else if (previous === fetched.sha) {
      checks.push({ ...base, status: 'unchanged', previousSha: previous, currentSha: fetched.sha });
    } else {
      checks.push({ ...base, status: 'changed', previousSha: previous, currentSha: fetched.sha });
    }
  }

  return checks;
}

/**
 * Build the next snapshot map from successful checks. An entry that could not be
 * read keeps its old hash and its old `capturedAt`, so it never looks fresh.
 * Callers must refuse to write when any check is `unreachable`.
 */
export function mergeSnapshots(snapshots: SnapshotMap, checks: UrlCheck[], capturedAt: string): SnapshotMap {
  const next: SnapshotMap = { ...snapshots };
  for (const check of checks) {
    if (!check.currentSha) continue;
    next[snapshotKey(check)] = { url: check.url, sha256: check.currentSha, capturedAt };
  }
  return next;
}

function shortSha(sha?: string): string {
  return sha ? sha.slice(0, 12) : '—';
}

function table(headers: string[], rows: string[][]): string {
  return [
    `| ${headers.join(' | ')} |`,
    `|${headers.map(() => '---').join('|')}|`,
    ...rows.map((r) => `| ${r.join(' | ')} |`),
  ].join('\n');
}

export interface ReportInputs {
  inventory: CurrencyInventory;
  checks?: UrlCheck[];
  generatedAt?: string;
  failOnReview?: boolean;
}

export function renderCurrencyReport(inputs: ReportInputs): string {
  const { inventory, checks = [] } = inputs;
  const stamp = inputs.generatedAt ?? inventory.generatedAt;
  const changed = checks.filter((c) => c.status === 'changed');
  const unreachable = checks.filter((c) => c.status === 'unreachable');
  const blocked = checks.filter((c) => c.status === 'blocked');
  const fresh = checks.filter((c) => c.status === 'new');

  return `# Currency review — ${stamp.slice(0, 10)}

Generated by \`npm run currency:report\` (**report-only**). No pack file was modified.
A human decides what changes; the automation only says where to look.

**Window:** ${inventory.reviewWindowDays} days · **Platforms:** ${inventory.totals.platforms} · **Verified:** ${inventory.totals.verified} · **Review due:** ${inventory.totals.reviewDue} · **Unverified:** ${inventory.totals.unverified} · **With verification URL:** ${inventory.totals.withSourceUrl}

> \`review-due\` means the date is older than the window — **not** that the fact is wrong. \`unverified\` means no date was ever recorded; a date is never back-filled.

## Review due (${inventory.reviewDue.length})

${inventory.reviewDue.length
  ? table(
      ['Category', 'Platform', 'Verified', 'Age (days)', 'Source'],
      inventory.reviewDue.map((i) => [i.category, i.id, i.verifiedAt ?? '—', i.ageDays !== undefined ? String(i.ageDays) : '—', i.sourceUrl ? `[${i.source ?? i.sourceUrl}](${i.sourceUrl})` : (i.source ?? '—')]),
    )
  : '_Nothing past the review window._'}

## Source changed since last capture (${changed.length})

${changed.length
  ? table(['Platform', 'URL', 'Was', 'Now'], changed.map((c) => [`${c.category}/${c.id}`, c.url, shortSha(c.previousSha), shortSha(c.currentSha)]))
  : '_No source drift detected in this run._'}

## Source unreachable (${unreachable.length})

${unreachable.length
  ? table(['Platform', 'URL', 'Error'], unreachable.map((c) => [`${c.category}/${c.id}`, c.url, (c.error ?? '').slice(0, 120)]))
  : '_None._'}

## Source blocks automated visits (${blocked.length})

${blocked.length
  ? `A warning, not a failure: changes here can't be detected, so these rely on the review window. Open the page in a browser to check it.\n\n${table(['Platform', 'URL', 'Error'], blocked.map((c) => [`${c.category}/${c.id}`, c.url, (c.error ?? '').slice(0, 120)]))}`
  : '_None._'}

## New snapshots (${fresh.length})

${fresh.length
  ? table(['Platform', 'URL'], fresh.map((c) => [`${c.category}/${c.id}`, c.url]))
  : '_None._'}

## Unverified (${inventory.unverified.length})

${inventory.unverified.length
  ? table(['Category', 'Platform', 'Source'], inventory.unverified.map((i) => [i.category, i.id, i.source ?? '—']))
  : '_Every platform carries a verification date._'}

## No verification URL (${inventory.missingSourceUrl.length})

${inventory.missingSourceUrl.length
  ? `These entries cannot be watched automatically. Add \`sourceUrl\` to the pack entry when verifying:\n\n${table(['Category', 'Platform'], inventory.missingSourceUrl.slice(0, 40).map((i) => [i.category, i.id]))}${inventory.missingSourceUrl.length > 40 ? `\n\n_…and ${inventory.missingSourceUrl.length - 40} more._` : ''}`
  : '_Every platform has a fetchable verification URL._'}

## Per category

${table(['Category', 'Platforms', 'Review due', 'Unverified'], Object.entries(inventory.byCategory).map(([cat, b]) => [cat, String(b.platforms), String(b.reviewDue), String(b.unverified)]))}

## Policy

1. Automation opens a report; it never edits a pack.
2. A reviewer checks the vendor's primary source and updates facts **and** \`verifiedAt\` together.
3. Only a date for a check actually performed may be written. Never back-fill.
4. Fetched pages are untrusted input — the report shows *that* a hash moved, not what it means.
`;
}
