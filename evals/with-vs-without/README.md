# With and without ClarifyPrompt

The same short request goes to the same model twice:

- **Sent straight to chat:** the request as typed. No system prompt.
- **Through ClarifyPrompt:** `optimize_prompt` first, then the same model answers what it returns. No system prompt either. For the Midjourney request, what it returns *is* the deliverable.

Every reply is scored by fixed pass/fail checks written in [`run.mjs`](./run.mjs). [`results.json`](./results.json) holds every input, every prompt ClarifyPrompt sent to the model, every reply and every check.

<picture>
  <source media="(prefers-color-scheme: light)" srcset="../../docs/screenshots/with-vs-without-light.png">
  <img alt="Scoreboard: 10 of 90 checks passed when sent straight to chat, 89 of 90 through ClarifyPrompt." src="../../docs/screenshots/with-vs-without.png" width="880">
</picture>

## What is compared

| Request, exactly as typed | What only ClarifyPrompt has | Checks |
|---|---|---|
| `write a function that applies a discount code to an order total` | the project's [`CLAUDE.md`](./shop-api/CLAUDE.md), found through `cwd` | TypeScript, money in whole cents, the project's `AppError`, the project's logger, named export, type-checks in the project |
| `write a Midjourney prompt for a dragon flying over a castle at sunset` | its dated notes on the platform (`platform: "midjourney"`) | asks for the current version (V8) |
| `summarize this blog post`, followed by [`post.md`](./post.md) on both sides | three facts saved once with `memory_remember` | 80 words or fewer, opens with "Bottom line:", names the biggest downside with its number, no number that is not in the post |
| `make me a budget spreadsheet for our marketing team` | three facts saved once with `memory_remember` | euros, a year that starts in April, totals as formulas, one CSV block |

## Results

Run on 2026-12-27 with ClarifyPrompt 1.20.0 on Ollama 0.40.26, local: `gemma4:31b-mlx`, `qwen3.8:27b-mlx`. Six runs per request (three on each model). **89 of 90 checks passed through ClarifyPrompt, 10 of 90 straight to chat.**

| Request | Check | Straight to chat | Through ClarifyPrompt |
|---|---|---|---|
| Code | TypeScript | 0/6 | 6/6 |
| Code | Money in whole cents | 0/6 | 6/6 |
| Code | The project's AppError | 0/6 | 6/6 |
| Code | The project's logger | 0/6 | 6/6 |
| Code | Named export | 0/6 | 6/6 |
| Code | Type-checks in the project | 0/6 | 6/6 |
| Image prompt | Current Midjourney version (V8) | 0/6 | 6/6 |
| Blog summary | 80 words or fewer | 0/6 | 6/6 |
| Blog summary | Opens with "Bottom line:" | 0/6 | 6/6 |
| Blog summary | Names the downside, with its number | 4/6 | 6/6 |
| Blog summary | No number that is not in the post | 6/6 | 6/6 |
| Spreadsheet | In euros | 0/6 | 5/6 |
| Spreadsheet | Year starts in April | 0/6 | 6/6 |
| Spreadsheet | Totals are formulas | 0/6 | 6/6 |
| Spreadsheet | Ready to paste (CSV) | 0/6 | 6/6 |

## By model

| Request | Model | Checks, straight | Checks, with |
|---|---|---|---|
| Code | `gemma4:31b-mlx` | 0/18 | 18/18 |
| Code | `qwen3.8:27b-mlx` | 0/18 | 18/18 |
| Image prompt | `gemma4:31b-mlx` | 0/3 | 3/3 |
| Image prompt | `qwen3.8:27b-mlx` | 0/3 | 3/3 |
| Blog summary | `gemma4:31b-mlx` | 4/12 | 12/12 |
| Blog summary | `qwen3.8:27b-mlx` | 6/12 | 12/12 |
| Spreadsheet | `gemma4:31b-mlx` | 0/12 | 11/12 |
| Spreadsheet | `qwen3.8:27b-mlx` | 0/12 | 12/12 |

ClarifyPrompt makes model calls of its own before the answer is written: one to classify the request and one to build the prompt, plus a clean-up call in 4 of the 24 runs. On local Ollama models that allow it, those calls run with thinking off; `LLM_REASONING_EFFORT` turns it back on. For the image prompt, what `optimize_prompt` returns is the deliverable, so there is no second model call.

## Where it fell short

- **One spreadsheet came back with no currency.** The compiled prompt asked for euros (EUR), and `gemma4:31b-mlx` returned bare numbers in one of its three runs.
- **The image request is one check.** It shows that the current Midjourney version is named, not that the picture is better.

## Read this before quoting the numbers

- **ClarifyPrompt knows things the plain chat does not.** That is the point of it: rules, facts and platform notes go into the prompt without you retyping them. Paste the same information into the chat yourself and the plain chat has it too.
- **At most three saved facts reach one prompt.** These scenarios save exactly three.
- **Small and narrow.** Four requests we chose, two local models, three runs each. No hosted frontier model was tested.
- **The checks are patterns, not judges.** "Money in whole cents" looks for `…cents` names; it does not prove the arithmetic. Read the replies.
- **Checker fixes.** Trial runs on a model that is not scored showed three checks reading text wrongly ("Marketing" matched as March, "euros" not matched, list numbers counted as invented figures). They were fixed before the scored runs. A fourth was found after an earlier scored run: the euros check read the cell reference `$O$31` as a dollar amount. It was fixed before this run.
- **One run was thrown out.** In the first scored run the harness's logging relay did not pass through ClarifyPrompt's question to Ollama about whether the model is a thinking model, so every request began with a wasted call that a real install would not make. The relay was fixed and everything was run again.
- **The model is reloaded before each of the four requests**, so that memory does not pile up on the test machine. ClarifyPrompt itself does not reload anything.

## Run it yourself

```bash
npm run build
```

```bash
node evals/with-vs-without/run.mjs
```

```bash
python3 evals/with-vs-without/render.py
```

`run.mjs` takes `--models a,b`, `--runs 3`, `--only spreadsheet`, `--provider NAME` and `--out file.json`, and reads `LLM_API_URL` / `LLM_API_KEY` for another OpenAI-compatible endpoint. `render.py` needs Python Playwright and `ffmpeg`, and writes a dark and a light GIF, the stills and an MP4. Set `BRAND_FONTS` to a folder with `jetbrains-mono-variable.woff2` and `instrument-sans-variable.woff2` to get the brand type.

The default models are large. Ollama reserves memory for its context length times its parallel slots, so check `ollama ps` before pointing this at a long-context model.

To try it in the chat app instead of a script, see [the Claude Desktop steps](./claude-desktop.md).
