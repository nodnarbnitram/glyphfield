export { GlyphfieldEngine, createGlyphfield } from "./core/engine.js";
export {
  PALETTES,
  resolvePalette,
  type ColorMode,
  type Palette,
  type PaletteInput,
  type PaletteName,
  type ResolvedPalette,
} from "./core/palette.js";
export {
  SignalController,
  type BackgroundSignals,
  type ResolvedSignals,
  type SignalNode,
  type TrackedNode,
  type TriggerPayload,
} from "./core/signals.js";
export {
  DEFAULT_STYLIZER,
  type GlyphfieldOptions,
  type GlyphfieldSnapshot,
  type RendererKind,
  type Scene,
  type SceneDescriptor,
  type SceneFactory,
  type SceneFrameContext,
  type StyleMode,
  type StylizerConfig,
} from "./core/types.js";
export {
  clamp,
  lerp,
  smoothstep,
  hash3,
  noise2D,
  fbm2D,
  hexToRgb,
  hexToRgbNorm,
  TAU,
} from "./core/math.js";
export {
  laneToSignals,
  laneFromCounts,
  EMPTY_LANE,
  type AgentRole,
  type LaneAgent,
  type LaneDriver,
  type LaneState,
  type LaneTicket,
} from "./adapters/lane.js";
