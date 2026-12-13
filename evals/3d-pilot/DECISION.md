# Phase 2 decision — 3D category **rejected**

**Date:** 2026-12-13 · **Rule (pre-registered):** keep the category only if
`mean(B) ≥ mean(A) + 0.15` and no case regresses.

| Arm | Mean (rubric v2) |
|---|---|
| A — `image` + `task: 3d-asset` | 0.825 |
| B — `3d-generation` + `meshy` | 0.908 |
| C — `3d-generation` + `tripo` | 0.783 |

**Lift B−A:** +0.083 · **Regressions:** none · **Verdict:** reject.

## Why

The `3d-asset` task profile — not the category — carried the quality. It already
demands topology, a face budget, material maps, texture resolution, pose, scale,
origin, and export formats. Adding a category moved the mean by less than the
threshold and did not improve the deliberately vague case (`a cool 3D sword`),
where every arm scored 1.0. B beat A on one case (game crate) and tied on the
rest; C was worse on one.

An earlier rubric (v1) saturated at 1.0 on 6/9 cells, so the instrument was
upgraded to v2 before this run and **fresh generations** were used — this is not
a rescore of v1 outputs.

## What was kept

- **`task: 3d-asset`** — the part that measurably worked, usable from `image`,
  `chat`, and `code` (e.g. asking Claude or Cursor for a Meshy brief).
- **`packs/meshy-tripo-3d-brief.md`** — the verified vendor facts (Meshy API v2,
  Tripo v3) as a loadable knowledge pack, so the research is not lost.
- **This pilot** — `run.mjs` + `out/pilot-*.json` archived. The script now refuses cleanly because the category no longer exists; rerunning requires restoring the prototype from git history.

## What was removed

The `3d-generation` category, its strategy, and its platform pack. Re-admission
requires new evidence that an existing abstraction cannot express — not a bigger
prompt checklist.

## Caveats

- Compiled-prompt quality only; no vendor API keys, no rendered meshes.
- Four cases, one generation per cell. The margin is directional, not precise.
- Meshy/Tripo facts are dated 2026-12-13 and must be re-verified before reuse.
