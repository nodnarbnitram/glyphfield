export type CloudStyle = "cover" | "front" | "deck";
export type RainStyle = "shower" | "drizzle" | "storm";

export interface MeadowWeather {
  clouds: CloudStyle;
  rain: RainStyle;
}

export const DEFAULT_MEADOW_WEATHER: MeadowWeather = { clouds: "cover", rain: "shower" };

export interface RainParams {
  rate: number;
  speed: [number, number];
  slant: number;
  drop: [string, string];
  streak: number;
  splash: boolean;
  gust: number;
  lightning: boolean;
  mist: number;
  gloom: number;
  rampUp: number;
  rampDown: number;
}

export const RAIN_PARAMS: Record<RainStyle, RainParams> = {
  shower: {
    rate: 0.38,
    speed: [520, 1100],
    slant: 0.12,
    drop: ["|", "'"],
    streak: 2,
    splash: true,
    gust: 0.4,
    lightning: false,
    mist: 0.15,
    gloom: 0.28,
    rampUp: 1.6,
    rampDown: 2.5,
  },
  drizzle: {
    rate: 0.2,
    speed: [160, 320],
    slant: 0.05,
    drop: ["'", "."],
    streak: 0,
    splash: false,
    gust: 0.1,
    lightning: false,
    mist: 0.55,
    gloom: 0.16,
    rampUp: 2.5,
    rampDown: 4,
  },
  storm: {
    rate: 0.7,
    speed: [800, 1500],
    slant: 0.42,
    drop: ["\\", "'"],
    streak: 3,
    splash: true,
    gust: 1.3,
    lightning: true,
    mist: 0.25,
    gloom: 0.42,
    rampUp: 0.8,
    rampDown: 3,
  },
};
