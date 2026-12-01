import { blackHole } from "./black-hole";
import { meadow, type MeadowSceneOptions } from "./meadow";
import { orbitalRing } from "./orbital-ring";
import { planetHorizon } from "./planet-horizon";
import { ringedPlanet } from "./ringed-planet";
import type { Scene } from "../core/types";

export { orbitalRing } from "./orbital-ring";
export { blackHole } from "./black-hole";
export { planetHorizon } from "./planet-horizon";
export { ringedPlanet } from "./ringed-planet";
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
} from "./meadow";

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
