# Built-in platform packs

This directory holds the **declarative source of truth** for the 60+ built-in platforms ClarifyPrompt ships with. Each YAML file represents one category (`chat`, `code`, `document`, `image`, `music`, `video`, `voice`) and lists every platform in that category along with its label, description, syntax hints, and — where the facts have been checked — the date and source of that verification.

## Contributing a new platform

To add a platform:

1. Open the relevant category file (e.g. `image.yaml` for an image-gen platform).
2. Append a new entry under `platforms:` following the existing schema:

   ```yaml
   - id: my-platform                  # lowercase, hyphenated, unique within the category
     label: My Platform                # human-readable name
     description: One-liner            # what makes this platform interesting
     verifiedAt: "2026-12-13"          # date you checked the facts below against a primary source
     source: docs.my-platform.com      # the primary source you checked
     syntaxHints:                      # platform-specific tokens / parameters / conventions
       - some hint
       - another hint
   ```

3. Run `npm run gen:packs && npm run test:packs` to verify the new platform loads and the
   generated fallback snapshot is current.
4. Optionally add an eval fixture under `evals/fixtures/` covering your platform.
5. Open a PR.

## Schema

Each YAML file has two top-level keys:

```yaml
category:
  id: <CategoryId>          # one of: chat, code, document, image, music, video, voice
  label: <string>            # display name (e.g. "Image")
  description: <string>      # one-line category description
  defaultPlatform: <id>      # which platform.id is used when the user doesn't specify
  defaultMode: <Mode>        # default output mode (e.g. "detailed")

platforms:
  - id: <string>             # unique within this category
    label: <string>
    description: <string>
    syntaxHints: [<string>]  # array of strings; rendered as a comma-separated list
                             # in the system prompt. Quote any value that contains :,
                             # #, or starts with a special character — unquoted
                             # `key: value` parses as a mapping and is dropped.
    verifiedAt: "YYYY-MM-DD" # optional: when the facts were last checked
    source: <string>         # optional: primary source for verifiedAt
    sources: [<string>]      # optional: extra sources
    instructions: |          # optional: longer vendor guidance (multi-line)
      ...
    instructionsFile: <path> # optional: guidance loaded from a file
```

## Currency metadata

`verifiedAt` is a **review signal, not an expiry date**. Three states are exposed at runtime
(`list_platforms`, `clarifyprompt://platforms/{category}/{id}`):

| State | Meaning |
|---|---|
| `verified` | Has a date, inside the review window (default 180 days) |
| `review-due` | Has a date, outside the window — **a human should re-check it**, not "it is wrong" |
| `unverified` | No date was ever recorded |

Rules:

- **Never back-fill a date.** Only write `verifiedAt` for facts you actually checked against a
  primary source on that date. An honest `unverified` beats a fake date.
- Override the review window locally with `CLARIFYPROMPT_REVIEW_DUE_DAYS`.
- Automatic checks may open a **reviewable report or PR** showing old vs new facts. They must
  never rewrite built-in packs on a timer; a human approves content changes.

## Scheduled review

A report-only job (`npm run currency:check`, weekly in CI) lists entries past the review window, entries with no `verifiedAt`, and watched `sourceUrl`s whose page hash moved. It never edits a pack: a human checks the vendor's primary source and updates facts **and** `verifiedAt` together. `sourceUrl` is only fetched when it is an explicit `http(s)` URL — a bare `source` domain is never guessed into one. See [`evals/currency/README.md`](../../evals/currency/README.md).

## Generated fallback

`src/engine/config/platformFallback.generated.ts` is generated from these files by
`scripts/gen-platform-fallback.mjs` (runs in `npm run build`). It keeps a broken or missing
pack directory bootable with current facts. **Do not edit it by hand** — edit the YAML.
`npm run check:packs` fails when the snapshot is stale, and `npm run test:packs` enforces it.

## Why YAML, not TypeScript?

Pre-1.5 the platform list lived in `src/engine/config/categories.ts` as TypeScript const arrays. That meant adding a platform required a TypeScript edit, a build, and a deploy. As of 1.5, the data is purely declarative — the TypeScript layer is just a loader. Same runtime API; cleaner contribution path.

The runtime falls back to the generated snapshot if any YAML file is missing or unparseable, so a malformed pack never bricks the server (you'll see a one-line stderr warning instead).

## Custom platforms (runtime, not build-time)

If you want to add a platform **just for your own install** without contributing it upstream, use the `register_platform` MCP tool — it writes to `~/.clarifyprompt/config.json` and persists across restarts. The YAML files here are for **built-in** platforms shipped with the package.
