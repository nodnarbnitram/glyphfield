import {
  createChange,
  createController,
  definePrimitive,
  type ChangeDetails,
  type Named,
} from "@ui-sdk/core";
import { createAgent, registerTools } from "@ui-sdk/core/agent";
import { GlyphfieldEngine } from "../core/engine.js";
import { clamp } from "../core/math.js";
import type { ColorMode, PaletteName } from "../core/palette.js";
import type { BackgroundSignals } from "../core/signals.js";
import type { GlyphfieldSnapshot, RendererKind, StyleMode } from "../core/types.js";
import { createScene, type BuiltinSceneId } from "../scenes/index.js";

export type GlyphfieldChangeReason = "imperative" | "agent" | "user";

export interface GlyphfieldPrimitiveOptions {
  /** Controlled active scene id. */
  scene?: BuiltinSceneId;
  /** Uncontrolled initial scene id. Default: "black-hole". */
  defaultScene?: BuiltinSceneId;
  onSceneChange?: (scene: BuiltinSceneId, details: ChangeDetails<GlyphfieldChangeReason>) => void;

  /** Controlled stylizer mode. */
  style?: StyleMode;
  defaultStyle?: StyleMode;
  onStyleChange?: (style: StyleMode, details: ChangeDetails<GlyphfieldChangeReason>) => void;

  /** Controlled palette preset name. */
  palette?: PaletteName;
  defaultPalette?: PaletteName;
  onPaletteChange?: (palette: PaletteName, details: ChangeDetails<GlyphfieldChangeReason>) => void;

  /** Controlled color mode ("dark" | "light"). */
  mode?: ColorMode;
  defaultMode?: ColorMode;
  onModeChange?: (mode: ColorMode, details: ChangeDetails<GlyphfieldChangeReason>) => void;

  /** Controlled cell size in px (2..24). */
  cellSize?: number;
  defaultCellSize?: number;
  onCellSizeChange?: (cellSize: number, details: ChangeDetails<GlyphfieldChangeReason>) => void;

  /** Controlled bloom amount (0..1.5). */
  bloom?: number;
  defaultBloom?: number;
  onBloomChange?: (bloom: number, details: ChangeDetails<GlyphfieldChangeReason>) => void;

  /** Controlled UI-legibility dim (0..1). */
  dim?: number;
  defaultDim?: number;
  onDimChange?: (dim: number, details: ChangeDetails<GlyphfieldChangeReason>) => void;

  /** Reactive signals passed into the active scene. */
  signals?: BackgroundSignals;
  /** Scene-specific options (e.g. Meadow weather). */
  sceneOptions?: Record<string, unknown>;
  /** Enable pointer interactivity. Default: true. */
  interactive?: boolean;
  /** Respect prefers-reduced-motion. Default: true. */
  respectReducedMotion?: boolean;
  /** Optional @ui-sdk/core controller ref. */
  controller?: ReturnType<typeof createGlyphfieldController>;
}

export interface GlyphfieldPrimitiveState {
  scene: BuiltinSceneId;
  style: StyleMode;
  palette: PaletteName;
  mode: ColorMode;
  cellSize: number;
  bloom: number;
  dim: number;
  paused: boolean;
  renderer: RendererKind;
}

export interface GlyphfieldPrimitiveApi {
  scene: () => BuiltinSceneId;
  style: () => StyleMode;
  palette: () => PaletteName;
  mode: () => ColorMode;
  cellSize: () => number;
  bloom: () => number;
  dim: () => number;
  isPaused: () => boolean;
  setScene: (scene: BuiltinSceneId) => boolean;
  setStyle: (style: StyleMode) => boolean;
  setPalette: (palette: PaletteName) => boolean;
  setMode: (mode: ColorMode) => boolean;
  setCellSize: (size: number) => boolean;
  setBloom: (bloom: number) => boolean;
  setDim: (dim: number) => boolean;
  setSignals: (signals: BackgroundSignals) => void;
  setSceneOptions: (options: Record<string, unknown>) => void;
  triggerBurst: (strength?: number) => void;
  pause: () => void;
  resume: () => void;
  snapshot: () => GlyphfieldSnapshot | null;
  engine: () => GlyphfieldEngine | null;
  internal: {
    mount: (el: HTMLElement) => () => void;
  };
}

export function createGlyphfieldController() {
  return createController<GlyphfieldPrimitiveApi>();
}

const VALID_SCENES = new Set<BuiltinSceneId>([
  "orbital-ring",
  "black-hole",
  "planet-horizon",
  "ringed-planet",
  "meadow",
]);

const VALID_STYLES = new Set<StyleMode>([
  "crosshatch",
  "bayer",
  "ascii",
  "halftone",
  "braille",
  "raw",
]);

const rendererForScene = (id: BuiltinSceneId): RendererKind =>
  id === "meadow" ? "2d" : "webgl2";

const glyphfieldPrimitiveDef = /* @__PURE__ */ definePrimitive({
  name: "glyphfield",
  options: {
    scene: "string",
    defaultScene: "string",
    onSceneChange: "callback",
    style: "string",
    defaultStyle: "string",
    onStyleChange: "callback",
    palette: "string",
    defaultPalette: "string",
    onPaletteChange: "callback",
    mode: "string",
    defaultMode: "string",
    onModeChange: "callback",
    cellSize: "number",
    defaultCellSize: "number",
    onCellSizeChange: "callback",
    bloom: "number",
    defaultBloom: "number",
    onBloomChange: "callback",
    dim: "number",
    defaultDim: "number",
    onDimChange: "callback",
    signals: "value",
    sceneOptions: "value",
    interactive: "boolean",
    respectReducedMotion: "boolean",
    controller: "value",
  },
  controlled: ["scene", "style", "palette", "mode", "cellSize", "bloom", "dim"],
  state: (options: GlyphfieldPrimitiveOptions): GlyphfieldPrimitiveState => {
    const scene = options.scene ?? options.defaultScene ?? "black-hole";
    return {
      scene,
      style: options.style ?? options.defaultStyle ?? "crosshatch",
      palette: options.palette ?? options.defaultPalette ?? "emerald",
      mode: options.mode ?? options.defaultMode ?? "dark",
      cellSize: options.cellSize ?? options.defaultCellSize ?? 4,
      bloom: options.bloom ?? options.defaultBloom ?? 0.34,
      dim: options.dim ?? options.defaultDim ?? 0,
      paused: false,
      renderer: rendererForScene(scene),
    };
  },
  sync: (options: GlyphfieldPrimitiveOptions): Partial<GlyphfieldPrimitiveState> => ({
    ...(options.scene !== undefined
      ? { scene: options.scene, renderer: rendererForScene(options.scene) }
      : {}),
    ...(options.style !== undefined ? { style: options.style } : {}),
    ...(options.palette !== undefined ? { palette: options.palette } : {}),
    ...(options.mode !== undefined ? { mode: options.mode } : {}),
    ...(options.cellSize !== undefined ? { cellSize: options.cellSize } : {}),
    ...(options.bloom !== undefined ? { bloom: options.bloom } : {}),
    ...(options.dim !== undefined ? { dim: options.dim } : {}),
  }),
  api: (context): GlyphfieldPrimitiveApi => {
    const { store, options } = context;
    const change = createChange(context);
    let instance: GlyphfieldEngine | null = null;
    let mountedScene: BuiltinSceneId | null = null;

    function syncEngineFromState() {
      if (!instance) return;
      const st = store.get();
      if (mountedScene !== st.scene) {
        mountedScene = st.scene;
        instance.setScene(createScene(st.scene), false);
        const sOpts = options().sceneOptions;
        if (sOpts) instance.setSceneOptions(sOpts);
      }
      instance.setPalette(st.palette);
      instance.setMode(st.mode);
      instance.setStyle({
        style: st.style,
        cellSize: st.cellSize,
        bloom: st.bloom,
        dim: st.dim,
      });
      if (st.paused) instance.pause();
      else instance.resume();
    }

    context.onOptions((opts) => {
      if (!instance) return;
      if (opts.signals) instance.setSignals(opts.signals);
      if (opts.sceneOptions) instance.setSceneOptions(opts.sceneOptions);
      syncEngineFromState();
    });

    const api: GlyphfieldPrimitiveApi = {
      scene: () => store.get().scene,
      style: () => store.get().style,
      palette: () => store.get().palette,
      mode: () => store.get().mode,
      cellSize: () => store.get().cellSize,
      bloom: () => store.get().bloom,
      dim: () => store.get().dim,
      isPaused: () => store.get().paused,

      setScene(scene) {
        if (!VALID_SCENES.has(scene)) return false;
        const ok = change("scene", scene, { reason: "imperative" });
        if (ok) {
          store.set({ renderer: rendererForScene(scene) });
          syncEngineFromState();
        }
        return ok;
      },

      setStyle(style) {
        if (!VALID_STYLES.has(style)) return false;
        const ok = change("style", style, { reason: "imperative" });
        if (ok) syncEngineFromState();
        return ok;
      },

      setPalette(palette) {
        const ok = change("palette", palette, { reason: "imperative" });
        if (ok) syncEngineFromState();
        return ok;
      },

      setMode(mode) {
        if (mode !== "dark" && mode !== "light") return false;
        const ok = change("mode", mode, { reason: "imperative" });
        if (ok) syncEngineFromState();
        return ok;
      },

      setCellSize(size) {
        const clamped = clamp(Math.round(Number(size)), 2, 24);
        if (!Number.isFinite(clamped)) return false;
        const ok = change("cellSize", clamped, { reason: "imperative" });
        if (ok) syncEngineFromState();
        return ok;
      },

      setBloom(bloom) {
        const clamped = clamp(Number(bloom), 0, 1.5);
        if (!Number.isFinite(clamped)) return false;
        const ok = change("bloom", clamped, { reason: "imperative" });
        if (ok) syncEngineFromState();
        return ok;
      },

      setDim(dim) {
        const clamped = clamp(Number(dim), 0, 1);
        if (!Number.isFinite(clamped)) return false;
        const ok = change("dim", clamped, { reason: "imperative" });
        if (ok) syncEngineFromState();
        return ok;
      },

      setSignals(signals) {
        instance?.setSignals(signals);
      },

      setSceneOptions(nextOpts) {
        instance?.setSceneOptions(nextOpts);
      },

      triggerBurst(strength = 1.0) {
        instance?.trigger("burst", { strength });
      },

      pause() {
        store.set({ paused: true });
        instance?.pause();
      },

      resume() {
        store.set({ paused: false });
        instance?.resume();
      },

      snapshot: () => instance?.snapshot() ?? null,
      engine: () => instance,

      internal: {
        mount(el: HTMLElement) {
          const st = store.get();
          const opts = options();
          mountedScene = st.scene;
          instance = new GlyphfieldEngine(el, {
            scene: createScene(st.scene),
            palette: st.palette,
            mode: st.mode,
            style: {
              style: st.style,
              cellSize: st.cellSize,
              bloom: st.bloom,
              dim: st.dim,
            },
            signals: opts.signals,
            interactive: opts.interactive ?? true,
            respectReducedMotion: opts.respectReducedMotion ?? true,
          });
          if (opts.sceneOptions) instance.setSceneOptions(opts.sceneOptions);
          if (st.paused) instance.pause();

          const unsub = store.subscribe(() => syncEngineFromState());
          return () => {
            unsub();
            instance?.destroy();
            instance = null;
            mountedScene = null;
          };
        },
      },
    };

    return api;
  },
  slots: (slot) => ({
    root: slot({
      state: (state) => ({
        scene: state.scene,
        style: state.style,
        palette: state.palette,
        mode: state.mode,
        cellSize: state.cellSize,
        bloom: state.bloom,
        dim: state.dim,
        paused: state.paused,
        renderer: state.renderer,
      }),
      attrs: (state) => ({
        "data-scene": state.scene,
        "data-style": state.style,
        "data-palette": state.palette,
        "data-mode": state.mode,
        "data-renderer": state.renderer,
        "data-paused": state.paused ? "" : undefined,
      }),
      bind: (el, { api }) => api.internal.mount(el),
    }),
    overlay: slot({
      state: (state) => ({
        mode: state.mode,
        dim: state.dim,
      }),
      attrs: (state) => ({
        "data-mode": state.mode,
      }),
    }),
  }),
  agent: {
    actions: [
      "setScene",
      "setStyle",
      "setPalette",
      "setMode",
      "setCellSize",
      "setBloom",
      "setDim",
      "triggerBurst",
      "pause",
      "resume",
    ],
  },
});

export interface GlyphfieldPrimitive extends Named<typeof glyphfieldPrimitiveDef> {}
export const glyphfieldPrimitive: GlyphfieldPrimitive = glyphfieldPrimitiveDef;

/**
 * Convenience wrapper around `@ui-sdk/core/agent` that initializes the page-level
 * agent bridge and optionally registers WebMCP tools (`document.modelContext`).
 */
export function createGlyphfieldAgent(options?: {
  allow?: Parameters<typeof createAgent>[0] extends { allow?: infer A } ? A : never;
  registerWebMCP?: boolean;
}) {
  const agent = createAgent({ allow: options?.allow });
  let unregister: (() => void) | null = null;
  if (options?.registerWebMCP) {
    unregister = registerTools(agent, {
      allow: options.allow ?? (() => true),
    });
  }
  return {
    agent,
    destroy() {
      unregister?.();
    },
  };
}
