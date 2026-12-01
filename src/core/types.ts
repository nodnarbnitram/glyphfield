import type { ColorMode, PaletteInput, ResolvedPalette } from "./palette.js";
import type { BackgroundSignals, ResolvedSignals, TriggerPayload } from "./signals.js";

export type StyleMode = "crosshatch" | "bayer" | "ascii" | "halftone" | "braille" | "raw";

export type RendererKind = "webgl2" | "2d";

export interface StylizerConfig {
  /** Quantization / dithering / ASCII style mode. Default: "crosshatch". */
  style: StyleMode;
  /** Cell size in CSS pixels (3..16). Default: 4. */
  cellSize: number;
  /** Bloom halo strength 0..1. Default: 0.45. */
  bloom: number;
  /** Dimming overlay toward background 0..1 for UI text legibility. Default: 0. */
  dim: number;
  /** Contrast multiplier (0.5..2.0). Default: 1.05. */
  contrast: number;
  /** Subtle vignette strength 0..1. Default: 0.25. */
  vignette: number;
  /** Optional custom ASCII character ramp (dark -> bright) when style === "ascii". */
  asciiRamp: string;
}

export const DEFAULT_STYLIZER: StylizerConfig = {
  style: "crosshatch",
  cellSize: 4,
  bloom: 0.48,
  dim: 0,
  contrast: 1.08,
  vignette: 0.22,
  asciiRamp: " .:-=+*#%@",
};

export interface SceneDescriptor {
  id: string;
  name: string;
  description: string;
  renderer: RendererKind;
  /** Recommended default stylizer overrides for this scene. */
  defaults?: Partial<StylizerConfig> & { palette?: PaletteInput };
  /** Human/agent-readable description of how signals drive this scene. */
  signalMap: {
    intensity: string;
    load: string;
    nodes: string;
    burst: string;
  };
}

export interface SceneFrameContext {
  width: number;
  height: number;
  dpr: number;
  time: number;
  dt: number;
  palette: ResolvedPalette;
  mode: ColorMode;
  stylizer: StylizerConfig;
  signals: ResolvedSignals;
  fontFamily: string;
}

export interface Scene {
  readonly descriptor: SceneDescriptor;
  mount(canvas: HTMLCanvasElement): void;
  resize(width: number, height: number, dpr: number): void;
  step(dt: number, signals: ResolvedSignals): void;
  render(ctx: SceneFrameContext): void;
  onTrigger?(event: string, payload: TriggerPayload): void;
  setOptions?(options: Record<string, unknown>): void;
  destroy(): void;
}

export type SceneFactory<TOptions = Record<string, unknown>> = (options?: TOptions) => Scene;

export interface GlyphfieldOptions {
  /** Initial scene instance. */
  scene: Scene;
  /** Palette name or custom Palette object. */
  palette?: PaletteInput;
  /** Color mode override ("dark" | "light"). */
  mode?: ColorMode;
  /** Stylizer configuration overrides. */
  style?: Partial<StylizerConfig> | StyleMode;
  /** Initial dynamic signals. */
  signals?: BackgroundSignals;
  /** Enable pointer tracking (default true). */
  interactive?: boolean;
  /** Max device pixel ratio (default 2). */
  maxDpr?: number;
  /** Respect prefers-reduced-motion (default true). */
  respectReducedMotion?: boolean;
}

/**
 * Machine-readable state snapshot for debugging, studio UI, and AI agents
 * (inspired by @ui-sdk/core introspection).
 */
export interface GlyphfieldSnapshot {
  scene: SceneDescriptor;
  running: boolean;
  reducedMotion: boolean;
  size: { width: number; height: number; dpr: number };
  mode: ColorMode;
  palette: string;
  stylizer: StylizerConfig;
  signals: {
    intensity: number;
    load: number;
    burst: number;
    nodeCount: number;
    focus: { x: number; y: number; id: string | null };
  };
}
