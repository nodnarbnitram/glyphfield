import type { AgentRole, LaneState } from "../../adapters/lane.js";
import { clamp, hash3, noise2D, smoothstep } from "../../core/math.js";
import type { ColorMode } from "../../core/palette.js";
import type { ResolvedSignals } from "../../core/signals.js";
import type { Scene, SceneDescriptor, SceneFrameContext } from "../../core/types.js";
import { createGlowSprite, GridCanvas } from "../../grid/grid-canvas.js";
import { CloudField } from "./clouds.js";
import { BODY, LAMP_GLYPHS, LANTERN_V, lampPart } from "./lamp-shape.js";
import {
  buildMeadowPalette,
  MEADOW_PALETTE_SIZE,
  MEADOW_THEMES,
  meadowTone,
  type MeadowTheme,
} from "./theme.js";
import { DEFAULT_MEADOW_WEATHER, RAIN_PARAMS, type MeadowWeather } from "./weather.js";
import {
  LAMP_HEIGHT,
  LANTERN_Y,
  MAX_LAMPS,
  MAX_MOTHS_PER_LAMP,
  MeadowWorld,
  WINGSPAN,
  type Lamp,
  type Moth,
} from "./world.js";

const wind = (x: number, t: number) =>
  0.6 * Math.sin(x * 0.006 - t * 1.1) + 0.4 * Math.sin(x * 0.017 - t * 2.3 + 1.3);

const MOTH_WIDE: [string, string, string][] = [
  ["\\", ":", "/"],
  ["-", ":", "-"],
  ["/", ":", "\\"],
  ["-", ":", "-"],
];
const MOTH_SMALL = ["v", "-", "^", "-"];

const MOTH_TINT: Record<Moth["role"], [number, number, number]> = {
  driver: [0.94, 0.12, 0.42],
  worker: [0.84, 0.08, 0.24],
  reviewer: [0.7, 0, 0.18],
  advisor: [0.86, 0.5, 0.26],
};

const FAR_GRASS = ".,'`";
const MID_GRASS = ",;'\"|";
const NEAR_GRASS = "|\"'|;!,|";
const FLOWERS = "*+°*";
const TREE_EDGE = "m^n&";
const TREE_FILL = "#%&";

export interface MeadowSceneOptions {
  weather?: MeadowWeather;
  /** Optional initial LaneState if not driven solely through BackgroundSignals. */
  lane?: LaneState;
}

const DEFAULT_DEMO_LANE: LaneState = {
  driver: { context: 0.35, compacting: false, ticketId: null },
  tickets: [
    { id: "lamp-1", context: 0.45, compacting: false },
    { id: "lamp-2", context: 0.28, compacting: false },
    { id: "lamp-3", context: 0.14, compacting: false },
  ],
  agents: [
    { id: "moth-1", role: "worker", ticketId: "lamp-1" },
    { id: "moth-2", role: "reviewer", ticketId: "lamp-1" },
    { id: "moth-3", role: "worker", ticketId: "lamp-2" },
    { id: "moth-4", role: "advisor", ticketId: "lamp-2" },
    { id: "moth-5", role: "worker", ticketId: "lamp-3" },
  ],
};

const DESCRIPTOR: SceneDescriptor = {
  id: "meadow",
  name: "Night Meadow",
  description:
    "2D ASCII cell-grid meadow with Victorian lampposts, orbiting moths, drifting clouds, rain, and lightning.",
  renderer: "2d",
  defaults: {
    palette: "violet",
    cellSize: 9,
    dim: 0,
  },
  signalMap: {
    intensity: "Grass wind speed and ambient moth activity",
    load: "Sky cloud cover across the horizon",
    nodes: "Tickets rise as glowing lampposts; agents fly in as tinted moths orbiting their lamp",
    burst: "Triggers a sudden rain shower and lightning flash across the meadow",
  },
};

function laneFromSignals(signals: ResolvedSignals, fallback: LaneState): LaneState {
  const metaLane = signals.raw.meta?.lane as LaneState | undefined;
  if (metaLane && Array.isArray(metaLane.tickets)) return metaLane;

  const rawNodes = signals.raw.nodes;
  if (!rawNodes || rawNodes.length === 0) {
    // No explicit nodes supplied — keep default lamps and let load drive clouds
    return {
      ...fallback,
      driver: {
        ...fallback.driver,
        context: signals.load,
      },
    };
  }

  const tickets = rawNodes
    .filter((n) => n.role === "ticket" || !n.groupId)
    .slice(0, MAX_LAMPS)
    .map((n) => ({
      id: n.id,
      context: clamp(n.load ?? signals.load * 0.7, 0, 1),
      compacting: Boolean(n.pulsing),
    }));

  const validRoles = new Set<AgentRole>(["worker", "reviewer", "advisor"]);
  const agents = rawNodes
    .filter((n) => n.groupId && tickets.some((t) => t.id === n.groupId))
    .map((n) => ({
      id: n.id,
      role: (validRoles.has(n.role as AgentRole) ? n.role : "worker") as AgentRole,
      ticketId: n.groupId!,
    }));

  // If nodes were flat (no groupId), give each lamp a worker moth so the meadow stays alive
  if (agents.length === 0 && tickets.length > 0) {
    for (const t of tickets) {
      agents.push({ id: `${t.id}-moth`, role: "worker", ticketId: t.id });
    }
  }

  return {
    driver: {
      context: signals.load,
      compacting: false,
      ticketId: signals.focus.id,
    },
    tickets,
    agents,
  };
}

export function meadow(initialOptions: MeadowSceneOptions = {}): Scene {
  const world = new MeadowWorld();
  const grid = new GridCanvas(MEADOW_PALETTE_SIZE);
  const clouds = new CloudField();

  let ctx: CanvasRenderingContext2D | null = null;
  let bg: HTMLCanvasElement | null = null;
  let warmGlow: HTMLCanvasElement | null = null;
  let paleGlow: HTMLCanvasElement | null = null;

  let mode: ColorMode = "dark";
  let theme: MeadowTheme = MEADOW_THEMES.dark;
  let styles = buildMeadowPalette(theme);
  let frame = 0;
  let layoutSeen = -1;
  let lastRawRef: unknown = null;

  let fields: Float32Array[] = [];
  let fieldLights: number[] = [];
  let light = new Float32Array(0);
  let seed = new Float32Array(0);
  let flower: string[] = [];
  let hillTop = new Float32Array(0);
  let treeTop = new Float32Array(0);
  let stars = new Int32Array(0);
  const glows: number[] = [];
  const things: (Lamp | Moth)[] = [];
  const pt = { x: 0, y: 0 };
  const part = { hw: 0 };

  const fallbackLane = initialOptions.lane ?? DEFAULT_DEMO_LANE;
  world.setWeather(initialOptions.weather ?? DEFAULT_MEADOW_WEATHER);
  world.setScene(fallbackLane);

  function rebuildStatic() {
    layoutSeen = world.layout;
    const { cols, rows, cw, ch, width: W, height: H } = grid;
    const { horizon, focal: F } = world;

    for (let c = 0; c < cols; c++) {
      const x = (c + 0.5) * cw;
      const xf = x / W;
      hillTop[c] =
        horizon -
        H *
          (0.012 +
            0.024 * (0.5 + 0.5 * Math.sin(xf * 5.5 + 0.7)) +
            0.012 * (0.5 + 0.5 * Math.sin(xf * 13.1 + 2.1)));
      const edge = Math.max(1 - smoothstep(0.04, 0.3, xf), smoothstep(0.7, 0.97, xf));
      const canopy = edge * H * (0.022 + 0.03 * noise2D(x / (H * 0.03), 0.5, 3));
      treeTop[c] = canopy > ch * 0.6 ? horizon - canopy : Infinity;
    }

    fields = world.lamps.map((lamp) => {
      const field = new Float32Array(cols * rows);
      const s = world.project({ x: lamp.x, y: LANTERN_Y, z: lamp.z }, pt);
      const lx = pt.x;
      const ly = pt.y;
      const reach = s * LAMP_HEIGHT * 0.3;
      for (let r = 0; r < rows; r++) {
        const cy = (r + 0.5) * ch;
        const gz = cy > horizon + 1 ? F / (cy - horizon) : Infinity;
        for (let c = 0; c < cols; c++) {
          const cx = (c + 0.5) * cw;
          const d = Math.hypot(cx - lx, cy - ly) / reach;
          let v = d < 3 ? Math.exp(-d * d) * 0.9 : 0;
          if (gz < 60) {
            const gx = ((cx - W / 2) * gz) / F;
            const dg = Math.hypot(gx - lamp.x, gz - lamp.z) / 2.6;
            if (dg < 1) v = Math.max(v, (1 - dg) ** 2);
          }
          field[r * cols + c] = v;
        }
      }
      return field;
    });
    fieldLights = [];
    paintBackground();
    clouds.update(world);
  }

  function paintBackground() {
    if (!bg) return;
    const g = bg.getContext("2d");
    if (!g) return;
    const { width: W, height: H, dpr, cols, cw } = grid;
    const { horizon } = world;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);

    const sky = g.createLinearGradient(0, 0, 0, horizon);
    for (const [at, color] of theme.sky) sky.addColorStop(at, color);
    g.fillStyle = sky;
    g.fillRect(0, 0, W, horizon);
    const ground = g.createLinearGradient(0, horizon, 0, H);
    for (const [at, color] of theme.ground) ground.addColorStop(at, color);
    g.fillStyle = ground;
    g.fillRect(0, horizon, W, H - horizon);

    const silhouette = (tops: Float32Array, color: string) => {
      g.fillStyle = color;
      g.beginPath();
      g.moveTo(0, horizon + 1);
      for (let c = 0; c < cols; c++) g.lineTo((c + 0.5) * cw, Math.min(horizon + 1, tops[c]));
      g.lineTo(W, horizon + 1);
      g.closePath();
      g.fill();
    };
    silhouette(hillTop, theme.hills);
    silhouette(treeTop, theme.trees);
  }

  function mixLight() {
    const lamps = world.lamps;
    const same =
      lamps.length === fieldLights.length &&
      lamps.every((l, k) => Math.abs(l.light - fieldLights[k]) < 0.004);
    if (same) return;
    fieldLights = lamps.map((l) => l.light);
    light.fill(0);
    fields.forEach((field, k) => {
      const a = lamps[k]?.light ?? 0;
      if (a <= 0) return;
      for (let i = 0; i < light.length; i++) light[i] += field[i] * a;
    });
    for (let i = 0; i < light.length; i++) if (light[i] > 1) light[i] = 1;
  }

  function drawSky(t: number) {
    const { cols, rows, ch } = grid;
    const { density, owner } = clouds;
    const skyRows = Math.min(rows, Math.ceil(world.horizon / ch));
    const gloom = 1 - 0.3 * world.storm;
    const flash = world.rain.flash * 0.4;

    for (let k = 0; k < stars.length; k++) {
      const i = stars[k];
      const s = seed[i];
      if (i >= skyRows * cols || density[i] > -0.05 || s > theme.stars + 0.02) continue;
      const twinkle = 0.5 + 0.5 * Math.sin(t * (0.8 + s * 2.4) + s * 40);
      grid.put(i, s > 0.88 ? "+" : "·", meadowTone((0.45 + 0.5 * twinkle * (0.4 + s)) * gloom, 0));
    }

    for (let r = 0; r < skyRows; r++) {
      for (let c = 0; c < cols; c++) {
        const i = r * cols + c;
        const d = density[i];
        if (d <= 0) continue;
        const lamp = owner[i] ? world.lamps[owner[i] - 1] : undefined;
        const L = light[i];
        if (d < 0.035) {
          grid.put(i, d < 0.018 ? "." : ":", meadowTone((0.34 + 0.2 * L) * gloom + flash, 0.45 * L));
          continue;
        }
        const above = r > 0 ? density[i - cols] : -1;
        const left = c > 0 ? density[i - 1] : d;
        const lit = clamp(0.45 + (d - Math.max(above, -0.1)) * 7 + (d - left) * 2, 0, 1);
        const body = Math.min(1, d * 5);
        const own = lamp ? (1 - lit) * 0.35 * lamp.light : 0;
        const wet = lamp ? 1 - 0.35 * lamp.rain : 1;
        const b = (0.2 + 0.12 * body + 0.4 * lit * lit + 0.12 * L + own * 0.3) * gloom * wet + flash;
        const w = 0.22 * lit * lit + 0.45 * L + own;
        grid.putBlock(i, meadowTone(b, w));
        const g = lit > 0.75 ? "-" : lit > 0.5 ? "=" : lit > 0.3 ? "+" : body > 0.6 ? "%" : "*";
        grid.put(i, g, meadowTone(b + 0.09, w));
      }
    }
  }

  function drawLand(t: number, intensityBoost: number) {
    const { cols, rows, cw, ch, height: H } = grid;
    const horizon = world.horizon;
    const params = RAIN_PARAMS[world.weather.rain];

    for (let c = 0; c < cols; c++) {
      const hill = hillTop[c];
      const tree = treeTop[c];
      const slope = (hillTop[Math.min(cols - 1, c + 1)] - hillTop[Math.max(0, c - 1)]) / (2 * cw);
      for (let r = Math.max(0, Math.floor(Math.min(hill, tree) / ch)); r < rows; r++) {
        const cy = (r + 0.5) * ch;
        if (cy >= horizon) break;
        const i = r * cols + c;
        const L = light[i];
        const s = seed[i];
        if (cy >= tree) {
          if (cy - ch < tree) grid.put(i, TREE_EDGE[Math.floor(s * 40) % TREE_EDGE.length], meadowTone(0.2 + 0.3 * L, L));
          else if (s < 0.55) grid.put(i, TREE_FILL[Math.floor(s * 40) % TREE_FILL.length], meadowTone(0.09 + 0.3 * L, L));
        } else if (cy >= hill) {
          if (cy - ch < hill) grid.put(i, slope < -0.2 ? "/" : slope > 0.2 ? "\\" : "-", meadowTone(0.36 + 0.3 * L, L));
          else if (s < 0.3) grid.put(i, s < 0.15 ? "." : ":", meadowTone(0.2 + 0.3 * L, L));
        }
      }
    }

    const gustScale = 1 + params.gust * world.storm + intensityBoost * 0.35;
    const mist = params.mist * world.storm;
    const ground = H - horizon;
    for (let r = Math.floor(horizon / ch); r < rows; r++) {
      const cy = (r + 0.5) * ch;
      if (cy < horizon) continue;
      const n = (cy - horizon) / ground;
      const sway = (0.25 + 0.85 * n) * gustScale;
      const depthShade = 0.19 + 0.15 * (1 - smoothstep(0.15, 0.9, n));
      const misty = mist * (1 - smoothstep(0, 0.35, n));
      for (let c = 0; c < cols; c++) {
        const i = r * cols + c;
        const s = seed[i];
        const L = light[i];
        const gust = wind((c + 0.5) * cw, t * gustScale);
        const lean = gust * sway + (s - 0.5) * 0.7;
        if (misty > 0.05 && noise2D(c / 7 + t * 0.25, r / 1.5, 71) < misty) {
          grid.put(i, s < 0.5 ? "~" : "-", meadowTone(0.42 + 0.3 * L, L * 0.6));
          continue;
        }
        const fl = flower[i];
        if (fl && n > 0.3) {
          grid.put(i, fl, meadowTone(0.5 + 0.15 * s + 0.4 * L, L * 0.8));
          continue;
        }
        const tuft = noise2D(c / 2.6, r / 1.7, 29);
        let g: string;
        if (n < 0.1) {
          if (s < 0.25) continue;
          g = FAR_GRASS[Math.floor(s * 97) % FAR_GRASS.length];
        } else if (n < 0.4) {
          g = lean > 0.55 ? "/" : lean < -0.55 ? "\\" : MID_GRASS[Math.floor(s * 97) % MID_GRASS.length];
        } else {
          if (tuft < 0.3 || s < 0.08) continue;
          g = lean > 0.4 ? "/" : lean < -0.4 ? "\\" : NEAR_GRASS[Math.floor(s * 97) % NEAR_GRASS.length];
        }
        const b = depthShade * (0.55 + 0.7 * tuft) + 0.08 * s + 0.07 * Math.max(0, gust) + 0.6 * L;
        grid.put(i, g, meadowTone(b, Math.min(1, L * 1.4)));
      }
    }
  }

  function drawRain(near: boolean) {
    const { cols, ch } = grid;
    const params = RAIN_PARAMS[world.weather.rain];
    const [nearDrop, farDrop] = params.drop;
    for (const d of world.rain.drops) {
      if (d.near >= 0.5 !== near) continue;
      const i = grid.cellAt(d.x, d.y);
      if (i < 0) continue;
      const L = light[i];
      const g = d.near < 0.3 ? farDrop : nearDrop;
      grid.put(i, g, meadowTone(0.42 + 0.38 * d.near, L * 0.8));
      const tail = Math.round(params.streak * d.near);
      for (let k = 1; k <= tail; k++) {
        const j = grid.cellAt(d.x - (d.vx / d.vy) * ch * k, d.y - ch * k);
        if (j >= 0) grid.put(j, g, meadowTone(0.3 + 0.3 * d.near * (1 - k / (tail + 1)), L * 0.6));
      }
    }
    if (!near) return;
    for (const s of world.rain.splashes) {
      const i = grid.cellAt(s.x, s.y);
      if (i < 0) continue;
      const age = (world.time - s.born) / 0.22;
      grid.put(i, age < 0.45 ? "o" : ".", meadowTone(0.4 + 0.35 * s.near * (1 - age), light[i] * 0.8));
      if (age < 0.45 && s.near > 0.6 && i % cols > 0) grid.put(i - 1, ".", meadowTone(0.35, light[i] * 0.6));
    }
  }

  function drawDust() {
    for (const d of world.dust) {
      if (d.z < 0.5) continue;
      world.project(d, pt);
      const i = grid.cellAt(pt.x, pt.y);
      if (i < 0) continue;
      const age = (world.time - d.born) / 1.4;
      grid.put(i, age < 0.3 ? "*" : "·", meadowTone(0.75 * (1 - age) + 0.2, 0.5));
    }
  }

  function drawLamp(lamp: Lamp, t: number) {
    const { cw, ch, cols, rows } = grid;
    const s = world.project({ x: lamp.x, y: 0, z: lamp.z }, pt);
    const bx = (Math.floor(pt.x / cw) + 0.5) * cw;
    const ground = pt.y;
    const h = s * LAMP_HEIGHT;
    const by = ground + (1 - smoothstep(0, 1, lamp.rise)) * h;
    const lightUp = lamp.light;
    const flicker = 0.95 + 0.05 * Math.sin(t * 11 + lamp.z * 7) * Math.sin(t * 3.3 + lamp.xFrac * 20);

    const reach = Math.max(h * 0.1, cw);
    const c0 = Math.max(0, Math.floor((bx - reach) / cw));
    const c1 = Math.min(cols - 1, Math.floor((bx + reach) / cw));
    const r0 = Math.max(0, Math.floor((by - h) / ch));
    const r1 = Math.min(rows - 1, Math.floor(ground / ch));
    let glass = false;

    for (let r = r0; r <= r1; r++) {
      const cy = (r + 0.5) * ch;
      const v = (by - cy) / h;
      if (v < 0 || v > 1 || cy > ground) continue;
      const kind = lampPart(v, part);
      const hw = Math.max(part.hw * h, cw * 0.5);
      const lit = Math.max(Math.exp(-(((v - LANTERN_V) / 0.13) ** 2)), v < 0.12 ? 0.4 : 0) * lightUp;
      for (let c = c0; c <= c1; c++) {
        const du = (c + 0.5) * cw - bx;
        if (Math.abs(du) > hw) continue;
        const i = r * cols + c;
        if (v < 0.03 && seed[i] < 0.45) continue;
        const leftEdge = Math.abs(du - cw) > hw;
        const rightEdge = Math.abs(du + cw) > hw;
        const slot = leftEdge && rightEdge ? 3 : leftEdge ? 0 : rightEdge ? 2 : 1;

        if (kind === BODY && (slot === 1 || slot === 3)) {
          glass = true;
          const core = 1 - Math.abs(du) / hw;
          grid.putBlock(i, meadowTone(0.12 + (0.68 + 0.16 * core) * flicker * lightUp, 0.9 - 0.45 * core));
          const mullion = hw > cw * 2.6 && Math.abs(du) < cw * 0.5;
          if (mullion) grid.put(i, "|", meadowTone(0.2 + 0.25 * lightUp, 1));
          else grid.put(i, core > 0.5 ? "@" : "#", meadowTone(0.2 + 0.8 * flicker * lightUp, 0.3 + 0.4 * (1 - core)));
          continue;
        }
        grid.putBlock(i, meadowTone(0.02, 0));
        const g = LAMP_GLYPHS[kind][slot];
        if (g) grid.put(i, g, meadowTone((slot === 1 ? 0.08 : 0.14) + 0.5 * lit, lit));
      }
    }

    world.project({ x: lamp.x, y: world.lanternY(lamp), z: lamp.z }, pt);
    if (!glass && pt.y < ground) {
      const i = grid.cellAt(pt.x, pt.y);
      if (i >= 0) {
        grid.putBlock(i, meadowTone(0.12 + 0.78 * flicker * lightUp, 0.7));
        grid.put(i, "#", meadowTone(0.2 + 0.8 * flicker * lightUp, 0.3));
      }
    }
    if (lightUp > 0) {
      const a = flicker * lightUp * theme.glow;
      glows.push(pt.x, pt.y, h * 0.42, 0.42 * a, 1);
      glows.push(pt.x, pt.y, h * 1.1, 0.1 * a, 1);
    }
  }

  function drawMoth(m: Moth) {
    const { cw, cols, rows } = grid;
    if (m.z < 0.5) return;
    const s = world.project(m, pt);
    const i = grid.cellAt(pt.x, pt.y);
    if (i < 0) return;
    const span = s * WINGSPAN;
    const L = light[i];
    const [base, warm, glow] = MOTH_TINT[m.role];
    const color = meadowTone(base + (1 - base) * L, warm + 0.45 * L);
    const beat = Math.floor(m.flap * 4) % 4;
    const col = i % cols;

    if (span >= cw * 3.2 && col > 0 && col < cols - 1) {
      const wing = meadowTone(base + 0.04 + (0.96 - base) * L, warm + 0.4 * L);
      const vein = meadowTone(0.6 + 0.2 * L, warm + 0.1 + 0.4 * L);
      const below = i + cols < rows * cols ? i + cols : -1;
      if (beat === 0) {
        grid.putBlock(i - 1, wing);
        grid.putBlock(i + 1, wing);
        grid.put(i - 1, "\\", vein);
        grid.put(i, ":", color);
        grid.put(i + 1, "/", vein);
        if (below >= 0) {
          grid.put(below - 1, "'", color);
          grid.put(below + 1, "'", color);
        }
      } else if (beat === 2) {
        grid.putBlock(i, wing);
        grid.put(i, "|", vein);
      } else {
        const [l, body, r] = MOTH_WIDE[beat];
        grid.put(i - 1, l, color);
        grid.put(i, body, color);
        grid.put(i + 1, r, color);
      }
    } else if (span >= cw * 1.4 && col > 0 && col < cols - 1) {
      const [l, body, r] = MOTH_WIDE[beat];
      grid.put(i - 1, l, color);
      grid.put(i, body, color);
      grid.put(i + 1, r, color);
    } else if (span >= cw * 0.55 || m.role === "driver") {
      grid.put(i, MOTH_SMALL[beat], color);
    } else {
      grid.put(i, "·", color);
    }
    const r = Math.max(span * 1.3, cw * 1.2);
    glows.push(pt.x, pt.y, r, glow * theme.glow, m.role === "advisor" ? 1 : 0);
  }

  function overlay(rgb: string, alpha: number) {
    if (!ctx || alpha < 0.005) return;
    ctx.fillStyle = `rgba(${rgb},${alpha.toFixed(3)})`;
    ctx.fillRect(0, 0, grid.width, grid.height);
  }

  function drawPools() {
    if (!ctx) return;
    for (const lamp of world.lamps) {
      if (lamp.light <= 0) continue;
      const s = world.project({ x: lamp.x, y: 0, z: lamp.z }, pt);
      const rx = s * 2.6;
      const ry = Math.max(4, (world.focal * 2.6) / (lamp.z * lamp.z));
      ctx.save();
      ctx.translate(pt.x, pt.y);
      ctx.scale(1, ry / rx);
      const pool = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
      pool.addColorStop(0, `rgba(255,206,140,${(theme.pool * lamp.light).toFixed(3)})`);
      pool.addColorStop(1, "rgba(255,206,140,0)");
      ctx.fillStyle = pool;
      ctx.fillRect(-rx, -rx, rx * 2, rx * 2);
      ctx.restore();
    }
  }

  return {
    descriptor: DESCRIPTOR,

    mount(canvas: HTMLCanvasElement) {
      const c = canvas.getContext("2d", { alpha: false });
      if (!c) throw new Error("2D canvas unavailable for Meadow scene");
      ctx = c;
      bg = document.createElement("canvas");
      warmGlow = createGlowSprite("255,214,150");
      paleGlow = createGlowSprite("220,212,255");
    },

    resize(width: number, height: number, dpr: number) {
      const cw = clamp(Math.round(width / 150), 7, 11);
      const ch = Math.round(cw * 1.45);
      grid.resize(width, height, dpr, cw, ch);
      if (bg) {
        bg.width = Math.round(width * dpr);
        bg.height = Math.round(height * dpr);
      }

      const n = grid.cols * grid.rows;
      light = new Float32Array(n);
      seed = new Float32Array(n);
      flower = new Array<string>(n).fill("");
      hillTop = new Float32Array(grid.cols);
      treeTop = new Float32Array(grid.cols);
      clouds.resize(grid.cols, grid.rows, cw, ch);

      const starIdx: number[] = [];
      for (let i = 0; i < n; i++) {
        const c = i % grid.cols;
        const r = (i / grid.cols) | 0;
        seed[i] = hash3(c, r, 11);
        if (hash3(c, r, 5) < 0.012) starIdx.push(i);
        const f = hash3(c, r, 91);
        if (f < 0.05) flower[i] = FLOWERS[Math.floor(f * 80) % FLOWERS.length];
      }
      stars = Int32Array.from(starIdx);
      world.resize(width, height);
      layoutSeen = -1;
    },

    step(dt: number, signals: ResolvedSignals) {
      if (signals.raw !== lastRawRef) {
        lastRawRef = signals.raw;
        world.setScene(laneFromSignals(signals, fallbackLane));
      }
      world.step(dt);
    },

    onTrigger(event: string) {
      if (event === "burst" || event === "compact" || event === "flare") {
        world.triggerBurst();
      }
    },

    setOptions(opts: Record<string, unknown>) {
      if (opts.weather) world.setWeather(opts.weather as MeadowWeather);
      if (opts.lane) world.setScene(opts.lane as LaneState);
    },

    render(frameCtx: SceneFrameContext) {
      if (!ctx || !bg || !warmGlow || !paleGlow || grid.cols === 0 || world.width === 0) return;
      if (frameCtx.mode !== mode) {
        mode = frameCtx.mode;
        theme = MEADOW_THEMES[mode];
        styles = buildMeadowPalette(theme);
        layoutSeen = -1;
      }

      const t = world.time;
      if (layoutSeen !== world.layout) rebuildStatic();
      if (frame++ % 3 === 0) clouds.update(world);
      mixLight();

      grid.clear();
      glows.length = 0;

      drawSky(t);
      drawLand(t, frameCtx.signals.intensity);
      drawRain(false);
      drawDust();

      things.length = 0;
      for (const l of world.lamps) if (l.rise > 0) things.push(l);
      for (const m of world.moths) things.push(m);
      things.sort((a, b) => b.z - a.z);
      for (const th of things) {
        if ("vx" in th) drawMoth(th);
        else drawLamp(th, t);
      }

      drawRain(true);

      const { dpr } = grid;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(bg, 0, 0);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawPools();
      overlay(theme.gloom, RAIN_PARAMS[world.weather.rain].gloom * world.storm);

      grid.flushBlocks(ctx, styles);

      ctx.globalCompositeOperation = "lighter";
      for (let k = 0; k < glows.length; k += 5) {
        const r = glows[k + 2];
        ctx.globalAlpha = glows[k + 3];
        ctx.drawImage(glows[k + 4] ? warmGlow : paleGlow, glows[k] - r, glows[k + 1] - r, r * 2, r * 2);
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-over";

      grid.flushGlyphs(ctx, styles, frameCtx.fontFamily);
      overlay(theme.flash, world.rain.flash * 0.3);
      overlay(theme.dim, frameCtx.stylizer.dim);
    },

    destroy() {
      ctx = null;
      bg = null;
      warmGlow = null;
      paleGlow = null;
    },
  };
}

export { MAX_LAMPS, MAX_MOTHS_PER_LAMP };
export type { CloudStyle, RainStyle, MeadowWeather } from "./weather.js";
export { DEFAULT_MEADOW_WEATHER, RAIN_PARAMS } from "./weather.js";
