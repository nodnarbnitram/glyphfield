# AGENTS.md — glyphfield

This repository contains **glyphfield**, a zero-dependency hybrid WebGL2 + 2D cell-grid ASCII & dithered animated background engine.

## Architecture Overview

1. **Core (`src/core/`)** — `GlyphfieldEngine` owns the fixed-timestep loop (`60Hz`), `ResizeObserver`, `IntersectionObserver`, `prefers-reduced-motion`, pointer tracking, palette resolution, and `SignalController` (smooth exponential easing + decaying `burst` impulses + node enter/exit lifecycle).
2. **WebGL2 Pipeline (`src/webgl/`)** — Two-pass pipeline:
   - Pass 1 runs a scene's GLSL ES 3.00 fragment shader (`shade(vec2 uv) -> vec4(lum, bloom, accent, stars)`) into an offscreen FBO.
   - Pass 2 (`src/webgl/stylizer.ts`) quantizes the FBO into `crosshatch`, `bayer`, `ascii` (procedural monospace glyph atlas), `halftone`, `braille`, or `raw`, adds radial bloom, palette mapping, vignette, and readability `dim`.
3. **2D Grid Pipeline (`src/grid/`)** — `GridCanvas` provides palette-indexed counting-sort batching so entity-driven ASCII worlds like `meadow` render 15,000+ cells at 60fps in Canvas 2D.
4. **Scenes (`src/scenes/`)** — All built-in scenes implement the unified `Scene` interface and respond natively to `BackgroundSignals`.
5. **Adapters (`src/adapters/`)** — `laneToSignals(lane)` translates domain telemetry (`LaneState`: driver, tickets, agents, context, compactions) into `BackgroundSignals`.

## Commands

- `pnpm typecheck` — Strict TypeScript check (`tsc --noEmit`)
- `pnpm build` — Build ESM bundles + `.d.ts` declarations to `dist/` via `tsup`
- `pnpm dev` — Launch the interactive Studio Playground (`http://localhost:5179`)
- `pnpm build:playground` — Build the static playground bundle to `dist-playground/`

## Conventions

- Keep **zero runtime dependencies** in `package.json`. React is an optional peer dependency only.
- When adding a new scene, register it in `src/scenes/index.ts` (`SCENE_CATALOG`) and document its `signalMap` in its `SceneDescriptor`.
- Always pass `dim`, `mode` (`dark`/`light`), and `prefers-reduced-motion` cleanly so backgrounds remain readable behind foreground UI.
- See `llms.txt` for the concise public API reference.
