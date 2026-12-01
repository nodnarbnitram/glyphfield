import type { AgentRole, LaneState } from "../../adapters/lane.js";
import { EMPTY_LANE } from "../../adapters/lane.js";
import { clamp, rand, smoothstep, TAU } from "../../core/math.js";
import { Rain, type RainSource } from "./rain.js";
import { DEFAULT_MEADOW_WEATHER, RAIN_PARAMS, type MeadowWeather } from "./weather.js";

export const LAMP_HEIGHT = 4;
export const LANTERN_Y = 3.18;
export const WINGSPAN = 0.42;
const TICKET_CLOUD_Y = LAMP_HEIGHT + 1.9;

const SLOTS: [number, number][] = [
  [0.83, 1.3],
  [0.19, 2.8],
  [0.42, 5],
  [0.66, 9],
  [0.29, 7],
  [0.71, 3.9],
  [0.53, 13],
  [0.07, 1.9],
];

export const MAX_LAMPS = SLOTS.length;
export const MAX_MOTHS_PER_LAMP = 12;

export interface Lamp {
  id: string;
  slot: number;
  x: number;
  z: number;
  xFrac: number;
  rise: number;
  light: number;
  leaving: boolean;
  context: number;
  contextTarget: number;
  compacting: boolean;
  rain: number;
}

export interface Point3 {
  x: number;
  y: number;
  z: number;
}

export interface Moth extends Point3 {
  id: string;
  role: AgentRole | "driver";
  vx: number;
  vy: number;
  vz: number;
  state: "orbit" | "travel" | "leave";
  home: Lamp | null;
  dest: Lamp | null;
  route: Point3[];
  radius: number;
  spin: 1 | -1;
  flap: number;
  flapRate: number;
  seed: number;
  timer: number;
}

export interface Dust extends Point3 {
  born: number;
}

export class MeadowWorld {
  width = 0;
  height = 0;
  horizon = 0;
  focal = 1;
  time = 0;
  lamps: Lamp[] = [];
  moths: Moth[] = [];
  dust: Dust[] = [];
  rain = new Rain();
  weather: MeadowWeather = DEFAULT_MEADOW_WEATHER;
  cover = 0.35;
  storm = 0;
  layout = 0;

  private scene: LaneState = EMPTY_LANE;
  private lastDust = 0;
  private wasCompacting = false;
  private burstStormUntil = -1;
  private pt = { x: 0, y: 0 };

  get driver() {
    return this.moths.find((m) => m.role === "driver");
  }

  resize(width: number, height: number): void {
    const first = this.width === 0;
    this.width = width;
    this.height = height;
    this.horizon = Math.round(height * 0.66);
    this.focal = 0.182 * Math.min(height, width);
    for (const lamp of this.lamps) {
      const x = this.slotX(lamp.xFrac, lamp.z);
      for (const m of this.moths) {
        if (m.home !== lamp) continue;
        m.x += x - lamp.x;
        for (const p of m.route) p.x += x - lamp.x;
      }
      lamp.x = x;
    }
    if (first) {
      this.cover = clamp(this.scene.driver.context, 0, 1);
      this.reconcile(true);
    }
    this.layout++;
  }

  setScene(scene: LaneState): void {
    this.scene = scene;
    if (this.width > 0) this.reconcile(false);
  }

  setWeather(weather: MeadowWeather): void {
    this.weather = weather;
  }

  triggerBurst(): void {
    this.burstStormUntil = this.time + 2.8;
    this.rain.strike(this.time);
  }

  project(p: Point3, out: { x: number; y: number }): number {
    const s = this.focal / p.z;
    out.x = this.width / 2 + p.x * s;
    out.y = this.horizon - (p.y - 1) * s;
    return s;
  }

  lanternY(lamp: Lamp): number {
    return LANTERN_Y - (1 - smoothstep(0, 1, lamp.rise)) * LAMP_HEIGHT;
  }

  lampCloud(lamp: Lamp, out: { x: number; y: number; rx: number; ry: number }): number {
    const s = this.project({ x: lamp.x, y: TICKET_CLOUD_Y, z: lamp.z }, out);
    out.rx =
      s * (0.35 + 2.6 * lamp.context) * smoothstep(0, 0.08, lamp.context) * smoothstep(0.4, 1, lamp.rise);
    out.ry = out.rx * 0.4;
    return s;
  }

  step(dt: number): void {
    this.time += dt;
    const params = RAIN_PARAMS[this.weather.rain];
    const driver = this.scene.driver;

    this.cover += (clamp(driver.context, 0, 1) - this.cover) * Math.min(1, dt * 0.8);
    const stormActive = driver.compacting || this.time < this.burstStormUntil;
    const stormTarget = stormActive ? 1 : 0;
    this.storm = clamp(
      this.storm + (stormTarget > this.storm ? dt / params.rampUp : -dt / params.rampDown),
      0,
      1,
    );
    if (driver.compacting && !this.wasCompacting && params.lightning) this.rain.strike(this.time);
    this.wasCompacting = driver.compacting;

    this.stepLamps(dt, params.rampUp, params.rampDown);
    for (const m of this.moths) {
      if (m.state === "travel") this.travel(m, dt);
      else if (m.state === "leave") this.leave(m, dt);
      else this.orbit(m, dt);
      m.flap += dt * m.flapRate;
    }
    this.moths = this.moths.filter(
      (m) => m.state !== "leave" || (this.time < m.timer && this.onScreen(m)),
    );

    const w = this.driver;
    if (w && w.state === "travel" && this.time - this.lastDust > 0.07) {
      this.lastDust = this.time;
      this.dust.push({ x: w.x, y: w.y, z: w.z, born: this.time });
    }
    while (this.dust.length && this.time - this.dust[0].born > 1.4) this.dust.shift();
    for (const d of this.dust) d.y -= dt * 0.18;

    this.rain.step(dt, this.time, params, this.rainSources());
  }

  private reconcile(first: boolean): void {
    const { tickets, agents, driver } = this.scene;
    const wanted = new Set(tickets.map((t) => t.id));
    let changed = false;
    for (const lamp of this.lamps) lamp.leaving = !wanted.has(lamp.id);
    for (const t of tickets) {
      let lamp = this.lamps.find((l) => l.id === t.id);
      if (!lamp) {
        const slot = this.freeSlot();
        if (slot < 0) continue;
        const [xFrac, z] = SLOTS[slot];
        lamp = {
          id: t.id,
          slot,
          xFrac,
          z,
          x: this.slotX(xFrac, z),
          rise: first ? 1 : 0,
          light: first ? 1 : 0,
          leaving: false,
          context: t.context,
          contextTarget: t.context,
          compacting: false,
          rain: 0,
        };
        this.lamps.push(lamp);
        changed = true;
      }
      lamp.contextTarget = clamp(t.context, 0, 1);
      lamp.compacting = t.compacting;
    }
    if (changed) this.layout++;

    const keep = new Set<string>();
    for (const a of agents) {
      keep.add(a.id);
      const lamp = this.liveLamp(a.ticketId);
      let m = this.moths.find((x) => x.id === a.id && x.state !== "leave");
      if (!m) {
        if (!lamp) continue;
        m = this.spawn(a.id, a.role, lamp, first);
        this.moths.push(m);
      }
      m.role = a.role;
      if (!lamp) this.startLeave(m);
      else if (m.home !== lamp && m.dest !== lamp) this.flyTo(m, lamp);
    }
    for (const m of this.moths) {
      if (m.role !== "driver" && !keep.has(m.id)) this.startLeave(m);
    }

    let d = this.driver;
    if (!d) {
      d = this.spawn("driver", "driver", this.lamps[0] ?? null, true);
      d.radius = 0.8;
      d.timer = this.time + rand(1.5, 3);
      this.moths.push(d);
    }
    const focus = driver.ticketId ? this.liveLamp(driver.ticketId) : null;
    if (focus && d.home !== focus && d.dest !== focus) this.flyTo(d, focus);
  }

  private liveLamp(id: string): Lamp | null {
    return this.lamps.find((l) => l.id === id && !l.leaving) ?? null;
  }

  private freeSlot(): number {
    for (let s = 0; s < SLOTS.length; s++) {
      if (!this.lamps.some((l) => l.slot === s)) return s;
    }
    return -1;
  }

  private slotX(xFrac: number, z: number): number {
    return ((xFrac - 0.5) * this.width * z) / this.focal;
  }

  private stepLamps(dt: number, rampUp: number, rampDown: number): void {
    const before = this.lamps.length;
    for (const lamp of this.lamps) {
      if (lamp.leaving) {
        if (lamp.light > 0) lamp.light = Math.max(0, lamp.light - dt / 0.9);
        else lamp.rise = Math.max(0, lamp.rise - dt / 1.3);
      } else if (lamp.rise < 1) {
        lamp.rise = Math.min(1, lamp.rise + dt / 1.3);
      } else {
        lamp.light = Math.min(1, lamp.light + dt / 0.9);
      }
      lamp.context += (lamp.contextTarget - lamp.context) * Math.min(1, dt * 0.8);
      const target = lamp.compacting && !lamp.leaving ? 1 : 0;
      lamp.rain = clamp(lamp.rain + (target > lamp.rain ? dt / rampUp : -dt / rampDown), 0, 1);
    }
    this.lamps = this.lamps.filter((l) => !(l.leaving && l.rise <= 0));
    if (this.lamps.length !== before) {
      for (const m of this.moths) {
        if (m.home && !this.lamps.includes(m.home)) m.home = null;
        if (m.dest && !this.lamps.includes(m.dest)) m.dest = null;
      }
      this.layout++;
    }
  }

  private rainSources(): RainSource[] {
    const { width: W, height: H, horizon } = this;
    const sources: RainSource[] = [
      { x0: -W * 0.2, x1: W, y0: 0, y1: H * 0.25, ground0: horizon, ground1: H, strength: this.storm },
    ];
    const c = { x: 0, y: 0, rx: 0, ry: 0 };
    for (const lamp of this.lamps) {
      if (lamp.rain < 0.01) continue;
      const s = this.lampCloud(lamp, c);
      const base = horizon + s;
      sources.push({
        x0: c.x - c.rx * 0.7,
        x1: c.x + c.rx * 0.7,
        y0: c.y,
        y1: c.y + c.ry * 0.4,
        ground0: base - s * 0.15,
        ground1: base + s * 0.4,
        strength: lamp.rain,
      });
    }
    return sources;
  }

  private spawn(id: string, role: Moth["role"], lamp: Lamp | null, inPlace: boolean): Moth {
    const radius = rand(0.5, 1.0);
    const spin: 1 | -1 = Math.random() < 0.5 ? 1 : -1;
    const m: Moth = {
      id,
      role,
      x: 0,
      y: LANTERN_Y,
      z: lamp?.z ?? 4,
      vx: 0,
      vy: 0,
      vz: 0,
      state: "orbit",
      home: lamp,
      dest: null,
      route: [],
      radius,
      spin,
      flap: rand(0, 1),
      flapRate: rand(5, 7),
      seed: rand(0, 100),
      timer: this.time + rand(5, 10),
    };
    if (lamp && inPlace) {
      const a = rand(0, TAU);
      m.x = lamp.x + Math.cos(a) * radius;
      m.y = LANTERN_Y + rand(-0.45, 0.5) * radius;
      m.z = lamp.z + Math.sin(a) * radius * 0.5;
      m.vx = -Math.sin(a) * spin;
      m.vz = Math.cos(a) * spin * 0.5;
    } else if (lamp) {
      m.x = this.slotX(lamp.xFrac < 0.5 ? -0.08 : 1.08, lamp.z);
      m.y = rand(2.6, 4.6);
      m.home = null;
      this.flyTo(m, lamp);
    } else {
      m.x = this.slotX(0.5, 4);
    }
    return m;
  }

  private flyTo(m: Moth, lamp: Lamp): void {
    m.state = "travel";
    m.dest = lamp;
    m.route = [];
    const span = Math.hypot(lamp.x - m.x, lamp.z - m.z);
    if (span > 2) {
      m.route.push({
        x: (m.x + lamp.x) / 2 + rand(-1, 1) * span * 0.15,
        y: LANTERN_Y + rand(0.5, 1.2) + span * 0.06,
        z: Math.max(1, (m.z + lamp.z) / 2 + rand(-0.6, 0.6)),
      });
    }
  }

  private startLeave(m: Moth): void {
    if (m.state === "leave") return;
    m.state = "leave";
    m.home = null;
    m.dest = null;
    this.project(m, this.pt);
    const right = this.pt.x > this.width / 2;
    m.route = [{ x: this.slotX(right ? 1.25 : -0.25, m.z), y: rand(5, 7), z: m.z + rand(0, 2) }];
    m.timer = this.time + 9;
  }

  private wander(m: Moth): void {
    const others = this.lamps.filter((l) => l !== m.home && !l.leaving && l.rise >= 1);
    if (others.length) {
      this.flyTo(m, others[Math.floor(Math.random() * others.length)]);
    } else if (m.home && !m.home.leaving) {
      const z = m.home.z + rand(0.8, 2.6);
      m.state = "travel";
      m.dest = m.home;
      m.route = [{ x: this.slotX(rand(0.2, 0.8), z), y: rand(2.2, 4.4), z }];
    } else {
      m.state = "orbit";
      m.home = null;
    }
  }

  private orbit(m: Moth, dt: number): void {
    const lamp = m.home;
    const t = this.time;
    if (!lamp) {
      const lit = m.role === "driver" ? this.lamps.find((l) => !l.leaving && l.rise >= 1) : undefined;
      if (lit) this.flyTo(m, lit);
      else if (m.role === "driver") this.drift(m, dt);
      else this.startLeave(m);
      return;
    }
    if (lamp.leaving) {
      if (m.role === "driver") this.wander(m);
      else this.startLeave(m);
      return;
    }
    const huddle = 1 - 0.45 * Math.max(this.storm, lamp.rain);
    const rx = m.x - lamp.x;
    const ry = m.y - this.lanternY(lamp);
    const rz = m.z - lamp.z;
    const d = Math.hypot(rx, ry, rz) || 1e-3;

    const pull = (m.radius * huddle - d) * 4;
    let ax = (rx / d) * pull;
    let ay = (ry / d) * pull;
    let az = (rz / d) * pull;
    const dh = Math.hypot(rx, rz) || 1e-3;
    ax += (-rz / dh) * m.spin * 2.4;
    az += (rx / dh) * m.spin * 2.4 - rz * 3;
    ax += this.wobbleX(m, t) * huddle;
    ay += (2.6 * Math.sin(t * 3.1 + m.seed * 2.3) + 1.2 * Math.sin(t * 7.3 + m.seed)) * huddle;
    az += 1.6 * Math.sin(t * 1.9 + m.seed * 3.1);

    if (d < 0.42) {
      const k = (0.42 - d) * 60;
      ax += (rx / d) * k;
      ay += (ry / d) * k;
      az += (rz / d) * k;
    }
    this.dart(m, dt);
    this.integrate(m, ax, ay, az, dt, 0.5, 2.6, 1.1);

    if (m.role === "driver" && !this.scene.driver.ticketId && t >= m.timer) this.wander(m);
  }

  private travel(m: Moth, dt: number): void {
    const lamp = m.dest;
    if (!lamp || lamp.leaving) {
      if (m.role !== "driver") return this.startLeave(m);
      m.state = "orbit";
      m.home = null;
      m.dest = null;
      return;
    }
    const goal = m.route[0] ?? { x: lamp.x, y: this.lanternY(lamp), z: lamp.z };
    const d = this.steer(m, goal, dt, 1);
    if (m.route.length && d < 0.9) {
      m.route.shift();
    } else if (!m.route.length && d < m.radius + 0.25) {
      m.state = "orbit";
      m.home = lamp;
      m.dest = null;
      m.timer = this.time + rand(5, 10);
    }
  }

  private leave(m: Moth, dt: number): void {
    const goal = m.route[0];
    if (goal) this.steer(m, goal, dt, 1.4);
    else this.drift(m, dt);
  }

  private steer(m: Moth, goal: Point3, dt: number, pace: number): number {
    const dx = goal.x - m.x;
    const dy = goal.y - m.y;
    const dz = goal.z - m.z;
    const d = Math.hypot(dx, dy, dz) || 1e-3;
    const cruise = (1.5 + 0.22 * m.z) * pace;
    const t = this.time;
    const ax = ((dx / d) * cruise - m.vx) * 2.5 + this.wobbleX(m, t) * 0.6;
    const ay = ((dy / d) * cruise - m.vy) * 2.5 + 1.8 * Math.sin(t * 3.1 + m.seed * 2.3);
    const az = ((dz / d) * cruise - m.vz) * 2.5;
    this.dart(m, dt);
    this.integrate(m, ax, ay, az, dt, 0.6, cruise * 1.6, 0.4);
    return d;
  }

  private drift(m: Moth, dt: number): void {
    const t = this.time;
    this.integrate(m, this.wobbleX(m, t), 2 * Math.sin(t * 2.1 + m.seed) + (3 - m.y), 0, dt, 0.3, 1.4, 1.2);
  }

  private onScreen(m: Moth): boolean {
    if (m.z < 0.5) return false;
    this.project(m, this.pt);
    return this.pt.x > -80 && this.pt.x < this.width + 80 && this.pt.y > -80;
  }

  private wobbleX(m: Moth, t: number): number {
    return 3.2 * Math.sin(t * 2.3 + m.seed) + 1.8 * Math.sin(t * 5.1 + m.seed * 1.7);
  }

  private dart(m: Moth, dt: number): void {
    if (Math.random() > dt * 2.2) return;
    const a = rand(0, TAU);
    const b = rand(-0.8, 0.8);
    m.vx += Math.cos(a) * Math.cos(b) * 1.3;
    m.vy += Math.sin(b) * 1.3;
    m.vz += Math.sin(a) * Math.cos(b) * 0.6;
  }

  private integrate(
    m: Moth,
    ax: number,
    ay: number,
    az: number,
    dt: number,
    minSpeed: number,
    maxSpeed: number,
    drag: number,
  ): void {
    if (m.y < 0.8) ay += (0.8 - m.y) * 10;
    if (m.y > LAMP_HEIGHT + 3 && m.state !== "leave") ay -= (m.y - LAMP_HEIGHT - 3) * 6;
    m.vx += ax * dt;
    m.vy += ay * dt;
    m.vz += az * dt;
    const damp = Math.exp(-dt * drag);
    m.vx *= damp;
    m.vy *= damp;
    m.vz *= damp;
    const s = Math.hypot(m.vx, m.vy, m.vz);
    if (s > maxSpeed) {
      const k = maxSpeed / s;
      m.vx *= k;
      m.vy *= k;
      m.vz *= k;
    } else if (s < minSpeed && s > 1e-4) {
      const k = minSpeed / s;
      m.vx *= k;
      m.vy *= k;
      m.vz *= k;
    }
    m.x += m.vx * dt;
    m.y += m.vy * dt;
    m.z = Math.max(0.75, m.z + m.vz * dt);
  }
}
