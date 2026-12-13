/**
 * Platform knowledge-pack currency.
 *
 * `verifiedAt` records the date a platform entry's facts were checked against a
 * primary source. It is a REVIEW signal, not an expiry date: an old date means
 * "a human should look at this", never "this fact is wrong". Nothing in this
 * module mutates pack content — add-on automation must present a reviewable
 * diff, never rewrite facts on a timer.
 *
 * Vocabulary (deliberately three states, no "stale"):
 *   verified    — has a valid verification date, inside the review window
 *   review-due  — has a valid date, outside the review window
 *   unverified  — no date was ever recorded
 */

export type CurrencyStatus = 'verified' | 'review-due' | 'unverified';

export const DEFAULT_REVIEW_DUE_DAYS = 180;

function envReviewDueDays(): number | undefined {
  const raw = process.env.CLARIFYPROMPT_REVIEW_DUE_DAYS;
  if (!raw) return undefined;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

/** Review window in days. Configurable so a maintainer can widen it locally. */
export function reviewDueDays(): number {
  return envReviewDueDays() ?? DEFAULT_REVIEW_DUE_DAYS;
}

/**
 * Validate and normalize a `verifiedAt` value. Returns `undefined` for
 * anything that is not a real `YYYY-MM-DD` calendar date — impossible dates
 * like `2026-02-31` are rejected rather than silently rolled over.
 */
export function normalizeVerifiedAt(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const s = value.trim();
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return undefined;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const t = Date.UTC(year, month - 1, day);
  const d = new Date(t);
  if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) {
    return undefined;
  }
  return s;
}

export interface PlatformCurrency {
  status: CurrencyStatus;
  /** The recorded verification date, when valid. */
  verifiedAt?: string;
  /** Whole days since verification. Absent when unverified. */
  ageDays?: number;
  /** True when the entry is past the review window. Never implies "wrong". */
  reviewDue: boolean;
}

/**
 * Derive the currency signal for a platform entry. `now` is injectable so
 * tests don't depend on the wall clock.
 */
export function platformCurrency(
  entry: { verifiedAt?: string },
  now: number | Date = Date.now(),
  windowDays: number = reviewDueDays(),
): PlatformCurrency {
  const verifiedAt = normalizeVerifiedAt(entry.verifiedAt);
  if (!verifiedAt) return { status: 'unverified', reviewDue: false };

  const nowMs = typeof now === 'number' ? now : now.getTime();
  const thenMs = Date.parse(`${verifiedAt}T00:00:00Z`);
  const ageDays = Math.max(0, Math.floor((nowMs - thenMs) / 86_400_000));
  const due = ageDays > windowDays;

  return {
    status: due ? 'review-due' : 'verified',
    verifiedAt,
    ageDays,
    reviewDue: due,
  };
}
