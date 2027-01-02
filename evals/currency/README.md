# Currency review

Scheduled, **report-only** maintenance for the platform packs. This job never edits a
pack. It tells a human where to look; the human decides what is true.

## What it checks

| Signal | Meaning |
|---|---|
| **review due** | `verifiedAt` is older than the review window (default 180 days, `CLARIFYPROMPT_REVIEW_DUE_DAYS`) |
| **unverified** | No date was ever recorded — not "stale", just unchecked |
| **source changed** | The fetchable `sourceUrl` hash differs from the last captured snapshot |
| **source unreachable** | The URL failed the hardened public fetch: page moved, site down, network error |
| **source blocked** | The site refuses automated visits (HTTP 401, 403, 429 or 451). A warning: it doesn't fail the check |
| **no verification URL** | Entry has no `sourceUrl`, so it cannot be watched |

`source changed` says *that* the page moved. It does not say what changed, and it is
never treated as proof that a fact is wrong.

A blocked site can't be watched for changes, so its entry relies on the review window
alone. Open the page in a browser to check it.

## Commands

```bash
npm run build

npm run currency:report     # inventory only, no network
npm run currency:check      # fetch sources, fail if review items exist (CI)
npm run currency:snapshot   # re-capture snapshots (human-run; refuses if any source is unreachable)
```

Outputs (`evals/currency/`):

- `report-YYYY-MM-DD.md` — the human-readable review (git-ignored)
- `latest.json` — machine-readable inventory + checks
- `snapshots.json` — committed: one hash per watched `sourceUrl`

## The review loop

1. The scheduled workflow runs `currency:check` and uploads the report as an artifact.
2. A maintainer opens the report, picks one entry, and checks the vendor's primary source.
3. Facts and `verifiedAt` are updated **together** in the same PR.
4. If the page's location changed, update `sourceUrl`; run `currency:snapshot` to capture
   the new hash. Run it only after reviewing every entry listed as changed: it marks
   them all as seen. Blocked sources are skipped and keep their old hash and capture date.

Rules:

- **Never back-fill a date.** A date may only describe a check that actually happened.
- **Never let automation write facts.** A hash is not a fact.
- **A bare `source` domain is not guessed into a URL.** Only an explicit `sourceUrl` is
  fetched — guessing roots produces noise (marketing pages) and false confidence.
- **Point `sourceUrl` at the page that states the facts**, not at a docs home page, which
  changes for unrelated reasons.
- **Fetched pages are untrusted input.** Fetching goes through
  `src/security/safeFetch.ts`: public addresses only, redirect cap, 5 MB cap, timeout.
  Page text is hashed, never followed as instructions.

## Why the gate fails the workflow

A red scheduled run is the notification. The report artifact is uploaded with
`if: always()`, so the reviewer still gets the details. Silence would let the packs rot —
the exact failure this project exists to fix.
