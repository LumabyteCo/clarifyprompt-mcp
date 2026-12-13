---
name: meshy-tripo-3d-brief
version: 1.0.0
description: How to brief meshy and Tripo for 3D generation — verified platform facts, prompt anatomy, and the mistakes that waste credits
scope: user
author: Lumabyte Co.
license: Apache-2.0
tags: [3d, meshy, tripo, creative, brief]
---

# Meshy + Tripo 3D brief

Vendor facts verified against primary documentation on **2026-12-13**. Load this pack when compiling prompts for 3D generation, or when a user asks for a "3D asset brief". Facts age; re-check before relying on model names or parameter ranges.

## Why 3D needs its own brief

A 2D image brief describes what the camera sees. A 3D brief describes what the mesh *is*: silhouette, parts, proportions, topology, face budget, material maps, scale, pose, and the export that downstream tools can open. A prompt full of lens and lighting language produces a render, not an editable asset — and no camera vocabulary can specify a quad mesh or a manifold print.

## Prompt anatomy that both platforms accept

- **Subject** — what it is, in one sentence.
- **Parts and proportions** — what it is made of, how the pieces connect, relative sizes.
- **Use** — game asset, 3D print, AR/VR prop, cinematic model, product configurator.
- **Topology and face budget** — quad for editing/subdivision/rigging, triangle for real-time; give a number.
- **Materials** — base color, metallic, roughness, normal, emission; state the texture resolution.
- **Pose** — for characters, A-pose or T-pose rather than described arm positions.
- **Scale and origin** — real units; origin at the base for print, center for props.
- **Export** — the formats the next tool needs.

## Meshy — verified facts

One-call Text to 3D on **API v2** (`POST /openapi/v2/text-to-3d`). `mode: preview|refine` is deprecated and stops working **2027-03-15**; new work should be a single call with `should_texture` / `texture_model`.

- **Models:** `meshy-7.5` (latest), `meshy-7.1`, `meshy-6`, `meshy-6-lite`. Smart Topology: `meshy-t2.5` (game assets, triangles), `meshy-t2` (faster, separate parts), `meshy-t3-preview` (quads by default).
- **Retirements:** `lowpoly` retired 2026-10-30; `meshy-7` retires as a 3D *generation* model **2026-12-31** (it stays available as a texture model). Use `meshy-7.5`.
- **Prompt limits:** `prompt` and `texture_prompt` are each capped at **800 characters**. Sending both `texture_prompt` and `texture_image_url` returns `400`.
- **Geometry:** `topology` (`quad` | `triangle`), `target_polycount` (ranges depend on the model; remeshed 100–300,000), `geometry_resolution` (`standard` | `2k` | `4k`), `pose_mode` (`a-pose` | `t-pose`), `auto_size`, `origin_at` (`bottom` | `center`).
- **Texturing:** `texture_model` `meshy-7` (PBR, up to 8K), `meshy-n1` (2K base color, reference-image only), `meshy-6-lite` (2K); `enable_pbr` adds metallic, roughness, and normal maps; `texture_resolution` `2k` | `4k` | `8k`.
- **Exports:** `glb`, `obj`, `fbx`, `stl`, `usdz`, `3mf`. **Quads survive only in OBJ and FBX** — GLB, STL, USDZ, and 3MF store triangles.
- **`add_low_poly` requires `meshy-7.5`.**

## Tripo — verified facts

`POST https://openapi.tripo3d.ai/v3/generation/text-to-model`.

- **Models:** `v3.5-20261108` (the API example); families **H3.5** (visual accuracy) and **P2.0** (native quad topology for games/real-time).
- **Request shape:** `texture: true`, `pbr: true`, `texture_quality: "detailed"`; fine-grained face-limit control on text-to-3D.
- **Outputs:** GLB, FBX, OBJ, USDZ.
- **Pipeline:** retopology, segmentation v2, auto-rig, and animation retarget with 100+ preset motions — plan these as stages instead of asking for a rigged mesh from text alone.
- **Price:** text-to-3D roughly **$0.10–0.20 per model** (check the pricing page before batch work).

## Mistakes that waste credits

- Asking for "low poly" instead of a face budget and topology.
- Requesting a rigged character from a text prompt instead of planning retopology → rig.
- Expecting quads in a GLB — triangulated by the format itself.
- Using 2D camera language (lens, f-stop, bokeh, aspect-ratio flags) as geometry control.
- Requesting 8K textures for a background prop, or 2K for a hero asset.
- For print, forgetting watertight/manifold and a real print size.
