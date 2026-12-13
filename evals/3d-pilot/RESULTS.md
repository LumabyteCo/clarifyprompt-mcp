# 3D category pilot — 2026-12-13

**Model:** `qwen2.5-coder:7b-instruct-q4_K_M` · **Cases:** 4 · **Arms:** 3 · **Cost:** local, $0
**Decision rule:** KEEP category if mean(B) >= mean(A) + 0.15 AND no case regresses

| Arm | Description | Mean score | Raster cues | Platform-vocabulary hits (mean) |
|---|---|---|---|---|
| A | image + task | **0.825** | 0 | 0.25 |
| B | 3d-generation / meshy | **0.908** | 0 | 0 |
| C | 3d-generation / tripo | **0.783** | 0 | 0.25 |

| Case | A: image + task | B: 3d / meshy | C: 3d / tripo |
|---|---|---|---|
| game-crate | 0.67 | 1 | 0.5 |
| character | 0.83 | 0.83 | 0.83 |
| print | 0.8 | 0.8 | 0.8 |
| vague-sword | 1 | 1 | 1 |

**B − A lift:** +0.083 · **No case regressed:** yes
**Mechanical verdict:** **REJECT CATEGORY (keep task profile)**

## What each arm received

- **A** — `ImageStrategy` + the `3d-asset` task profile. `platform: "meshy"` is not a valid image platform, so no 2D dialect is injected; this isolates *category vs task*, it is not a Midjourney strawman.
- **B / C** — `ThreeDStrategy` + the pack's verified `instructions` for Meshy / Tripo + the same task profile.

## Caveats

- This measures **compiled-prompt quality**, not generated meshes (no vendor API keys were used).
- Rubric v2 (after v1 saturated at 1.0 on 6/9 cells): every case now also demands 3D-brief completeness — topology, texture resolution, origin/scale, material maps — plus a fourth, deliberately vague case (a cool 3D sword) where the compiler must add sensible 3D defaults. Fresh generations were used, not a rescore of the v1 outputs.
- Single run per cell; a rerun may move a case by one criterion.
- The rubric rewards preserving constraints the raw prompt already stated. It does not prove a renderer will honour them.

Full compiled prompts: `evals/3d-pilot/out/pilot-2026-12-13.json`.
