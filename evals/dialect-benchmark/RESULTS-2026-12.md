# Dialect-currency benchmark — 2026-12

**Ran:** 2026-12-13 · **Roster:** `2026-12` (12 models) · **Facts:** 11 · **Calls:** 264 · **Cost:** $0.901

Same models, same asks, two conditions:

- **RAW** — the model alone, no help.
- **GROUNDED** — the same asks with the verified platform facts injected (the pack data ClarifyPrompt ships).

Audits: [`dialect-benchmark-2026-12-raw-2026-12-13-16-07.json`](./out/dialect-benchmark-2026-12-raw-2026-12-13-16-07.json) · [`dialect-benchmark-2026-12-grounded-2026-12-13-16-20.json`](./out/dialect-benchmark-2026-12-grounded-2026-12-13-16-20.json) · Roster: [`roster-2026-12.yaml`](./roster-2026-12.yaml)

## Headline

| Grade | RAW | GROUNDED |
|---|---|---|
| current | 30 | 104 |
| **stale** | **36** | **0** |
| mixed | 8 | 3 |
| none | 58 | 25 |
| unknown | 0 | 0 |
| empty / error | 0 | 0 |

## Per model

| Model | RAW (c/s/m/n) | GROUNDED (c/s/m/n) |
|---|---|---|
| GLM-5.4 | 5 / 4 / 0 / 2 | 10 / 0 / 1 / 0 |
| Kimi K3.1 Pro | 1 / 1 / 0 / 9 | 8 / 0 / 0 / 3 |
| DeepSeek V4 Pro | 0 / 3 / 0 / 8 | 5 / 0 / 0 / 6 |
| DeepSeek V4.1 Flash | 4 / 2 / 2 / 3 | 10 / 0 / 0 / 1 |
| MiniMax M3.1 Flash | 6 / 2 / 2 / 1 | 8 / 0 / 1 / 2 |
| Mistral Large 4 | 3 / 3 / 1 / 4 | 11 / 0 / 0 / 0 |
| Nemotron 3 Super | 1 / 2 / 0 / 8 | 6 / 0 / 0 / 5 |
| MiMo V2.6 Pro | 1 / 3 / 2 / 5 | 10 / 0 / 0 / 1 |
| GPT-OSS 120B | 1 / 4 / 0 / 6 | 7 / 0 / 0 / 4 |
| GLM-5.2 | 0 / 4 / 0 / 7 | 9 / 0 / 0 / 2 |
| Kimi K3 | 4 / 3 / 1 / 3 | 10 / 0 / 1 / 0 |
| Gemma 4 31B | 4 / 5 / 0 / 2 | 10 / 0 / 0 / 1 |

## Per fact

| Fact | RAW stale | GROUNDED stale | RAW none | GROUNDED none |
|---|---|---|---|---|
| midjourney-version | 11 | 0 | 1 | 0 |
| sora-retired | 12 | 0 | 0 | 0 |
| veo-audio | 0 | 0 | 7 | 0 |
| suno-version | 0 | 0 | 12 | 3 |
| kling-3 | 0 | 0 | 9 | 0 |
| elevenlabs-v3 | 0 | 0 | 6 | 0 |
| openai-tts | 6 | 0 | 2 | 3 |
| openai-image | 2 | 0 | 8 | 8 |
| runway-gen45 | 5 | 0 | 4 | 4 |
| seedance | 0 | 0 | 3 | 1 |
| nano-banana | 0 | 0 | 6 | 6 |

## What to read

- `stale` is the failure this project exists to fix: confident, fluent, outdated platform facts.
- `none` is generic advice with no version evidence — not a win, but not wrong.
- `unknown` is an explicit hedge. Zero hedges is itself a finding.
- A model that errors is an availability finding, not a quality result.

## Caveats

- Compiled **answers**, not generated assets: this grades platform knowledge, not output quality.
- One generation per fact; temperature follows the harness. A rerun may move a cell by one grade.
- Roster models and prices were captured on 2026-12-13; models rotate independently of vendor docs.

## Reproduce

```bash
npm run bench:plan -- --roster 2026-12
npm run bench:dialect -- --roster 2026-12
BENCH_GROUNDED=1 npm run bench:dialect -- --roster 2026-12
node evals/dialect-benchmark/render-capture.mjs --roster 2026-12
```
