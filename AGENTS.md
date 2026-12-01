# AGENTS.md — glyphfield

This repository contains **glyphfield**, a zero-dependency hybrid WebGL2 + 2D cell-grid ASCII & dithered animated background engine with an optional `@ui-sdk/core` primitive and agent bridge.

## Architecture Overview

1. **Core (`src/core/`)** — `GlyphfieldEngine` owns the fixed-timestep loop (`60Hz`), `ResizeObserver`, `IntersectionObserver`, `prefers-reduced-motion`, pointer tracking, palette resolution, and `SignalController`.
2. **WebGL2 Pipeline (`src/webgl/`)** — Two-pass pipeline: scene fragment shader -> FBO -> `stylizer.ts` (`crosshatch`, `bayer`, `ascii`, `halftone`, `braille`, `raw`, radial bloom, palette ramp, vignette, `dim`).
3. **2D Grid Pipeline (`src/grid/`)** — `GridCanvas` provides palette-indexed counting-sort batching for entity-driven ASCII worlds like `meadow`.
4. **Scenes (`src/scenes/`)** — `orbital-ring`, `black-hole`, `planet-horizon`, `ringed-planet`, `meadow`.
5. **Adapters (`src/adapters/`)** — `laneToSignals(lane)` translates `LaneState` (driver, tickets, agents, context, compactions) into `BackgroundSignals`.
6. **UI SDK Primitive (`src/ui-sdk/`)** — `glyphfieldPrimitive` (`definePrimitive`), `createGlyphfieldController`, and `createGlyphfieldAgent` (`createAgent` + `registerTools` from `@ui-sdk/core/agent`).

## Commands

- `pnpm typecheck` — TypeScript check via `tsrs --noEmit`
- `pnpm build` — Emit clean ESM + `.d.ts` + `.d.ts.map` declarations to `dist/` directly via `tsrs -p tsconfig.build.json`
- `pnpm dev` — Launch the Studio site locally (`http://localhost:5179`)
- `pnpm build:site` — Build static hostable Studio site to `dist-site/`

## Conventions

- Keep **zero runtime dependencies** in `package.json`. `react` and `@ui-sdk/core` are optional peer dependencies.
- Keep `public/llms.txt` in sync with `llms.txt` so hosted deployments serve `/llms.txt` at the domain root.
- See `llms.txt` for the concise public API reference.
