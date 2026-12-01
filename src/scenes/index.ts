import { blackHole } from "./black-hole.js";
import { meadow, type MeadowSceneOptions } from "./meadow/index.js";
import { orbitalRing } from "./orbital-ring.js";
import { planetHorizon } from "./planet-horizon.js";
import { ringedPlanet } from "./ringed-planet.js";
import type { Scene } from "../core/types.js";

export { orbitalRing } from "./orbital-ring.js";
export { blackHole } from "./black-hole.js";
export { planetHorizon } from "./planet-horizon.js";
export { ringedPlanet } from "./ringed-planet.js";
export {
  meadow,
  MAX_LAMPS,
  MAX_MOTHS_PER_LAMP,
  DEFAULT_MEADOW_WEATHER,
  RAIN_PARAMS,
  type MeadowSceneOptions,
  type CloudStyle,
  type RainStyle,
  type MeadowWeather,
} from "./meadow/index.js";

export type BuiltinSceneId =
  | "orbital-ring"
  | "black-hole"
  | "planet-horizon"
  | "ringed-planet"
  | "meadow";

export const SCENE_CATALOG: Record<BuiltinSceneId, (options?: MeadowSceneOptions) => Scene> = {
  "orbital-ring": () => orbitalRing(),
  "black-hole": () => blackHole(),
  "planet-horizon": () => planetHorizon(),
  "ringed-planet": () => ringedPlanet(),
  meadow: (options?: MeadowSceneOptions) => meadow(options),
};

export function createScene(id: BuiltinSceneId, options?: MeadowSceneOptions): Scene {
  return SCENE_CATALOG[id](options);
}
