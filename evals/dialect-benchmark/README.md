# Dialect-currency benchmark

Measures **the models, not the engine**: each model is asked each platform question
unprompted (raw), then the same asks with the verified pack facts injected (grounded).
The delta is the product thesis — models don't know current dialects; a maintained
knowledge layer makes them execute.

Published results: [`RESULTS.md`](./RESULTS.md) (2026-10) and [`RESULTS-2026-12.md`](./RESULTS-2026-12.md) (fresh roster). Raw audits live in [`out/`](./out/).

Render a capture from its two audits (verifies totals before writing):

```bash
node evals/dialect-benchmark/render-capture.mjs --roster 2026-12
```

## Rosters are versioned

A roster is frozen evidence, not a live list:

```
roster-YYYY-MM.yaml   # id, capturedAt, source, models[tag,label,inPerM,outPerM,status,note]
```

- **Never edit a roster after a published run** — add a new dated file. Editing would
  falsify the run it produced.
- Every result JSON records `rosterId`, `rosterFile`, `rosterCapturedAt`, and each
  model's `status`, so a result can always be traced to the exact models and prices.
- Retired models stay in their roster for reproducibility. A live run will surface their
  4xx; the [`2026-10` roster](./roster-2026-10.yaml) keeps `qwen3.5:397b-cloud` marked
  retired on 2026-09-25 for exactly that reason.

## Commands

```bash
npm run bench:plan                     # validate + print the matrix, no network
npm run bench:plan -- --roster 2026-10
npm run bench:dialect -- --roster 2026-10

BENCH_GROUNDED=1 npm run bench:dialect -- --roster 2026-10   # grounded condition
BENCH_BUDGET_USD=1 BENCH_FILTER=midjourney-version npm run bench:dialect
BENCH_MODELS=glm-5.3:cloud,kimi-k3:cloud npm run bench:plan  # subset of a roster
```

Env: `LLM_API_URL` / `LLM_API_KEY` (Ollama Cloud), `BENCH_TIMEOUT_MS`,
`BENCH_BUDGET_USD`, `BENCH_FILTER`, `BENCH_MODELS`, `BENCH_ROSTER`.

## Informative, never a release gate

The benchmark costs real money and depends on external model availability, so it is
**manual only** (`.github/workflows/dialect-benchmark.yml`, `workflow_dispatch`). It is
not scheduled, not referenced by CI, and cannot block `npm publish`. Deterministic
coverage of the harness itself lives in `npm run test:bench` (roster schema, dry-run,
unknown-roster errors, retirement handling, no-release-coupling guard).

## Reading a result

Grades per fact: `current`, `stale`, `mixed`, `none` (generic advice, no version
evidence), `unknown` (explicit hedge), `empty`, `error`. `current + stale` is the
signal; `none` is not a win. A model that errors is an availability finding, not a
quality result.
