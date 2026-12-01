import { clamp, hash3 } from "./math.js";

/**
 * A discrete live entity fed into any background scene (e.g. an agent, ticket,
 * satellite, shepherd moon, or active hotspot).
 */
export interface SignalNode {
  id: string;
  /** Optional parent/group identifier (e.g., ticketId for an agent). */
  groupId?: string;
  /** Semantic role (e.g. "ticket", "worker", "reviewer", "advisor", "driver"). */
  role?: string;
  /** Per-node load / fill level, 0..1. */
  load?: number;
  /** Per-node activity / brightness weight, 0..1. */
  activity?: number;
  /** Whether this node is actively surging / compacting / pulsing. */
  pulsing?: boolean;
}

/**
 * Universal dynamic state that drives ANY glyphfield background.
 * Apps can feed the same BackgroundSignals object to any scene and get
 * world-native reactivity (e.g. Meadow spawns lamps & moths, Black Hole
 * intensifies accretion turbulence & orbiting plasma knots).
 */
export interface BackgroundSignals {
  /** Overall energy / speed / turbulence, 0..1. */
  intensity?: number;
  /** Overall density / cloud cover / disk mass / context fill, 0..1. */
  load?: number;
  /** Normalized focal coordinates (0..1) or a focused node id. */
  focus?: { x: number; y: number } | string | null;
  /** Live discrete entities in the system. */
  nodes?: SignalNode[];
  /** Optional scene-specific extra payload (e.g. full MeadowScene or weather). */
  meta?: Record<string, unknown>;
}

export interface TriggerPayload {
  /** Burst amplitude, 0..2 (default 1). */
  strength?: number;
  /** Optional normalized screen x, 0..1 (default 0.5). */
  x?: number;
  /** Optional normalized screen y, 0..1 (default 0.5). */
  y?: number;
  /** Optional related node id. */
  nodeId?: string;
}

export interface TrackedNode {
  id: string;
  groupId?: string;
  role: string;
  /** Stable deterministic seed in [0, 1) derived from id. */
  seed: number;
  /** Smoothly eased presence 0 -> 1 on enter, 1 -> 0 on exit. */
  presence: number;
  /** Smoothly eased load 0..1. */
  load: number;
  /** Smoothly eased activity 0..1. */
  activity: number;
  /** Smoothly eased pulse 0..1. */
  pulse: number;
  leaving: boolean;
}

export interface ResolvedSignals {
  /** Smoothly eased intensity 0..1. */
  intensity: number;
  /** Smoothly eased load 0..1. */
  load: number;
  /** Decaying burst impulse 0..1.5 (triggered via engine.trigger). */
  burst: number;
  /** Time since last burst in seconds (for expanding shockwaves). */
  burstAge: number;
  /** Last burst normalized origin. */
  burstOrigin: { x: number; y: number };
  /** Pointer normalized position & smoothed presence 0..1. */
  pointer: { x: number; y: number; active: number };
  /** Normalized focal point (defaults to 0.5, 0.5). */
  focus: { x: number; y: number; id: string | null };
  /** Smoothly reconciled active/leaving nodes. */
  nodes: readonly TrackedNode[];
  /** Raw latest signals passed by the caller. */
  raw: BackgroundSignals;
}

function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return hash3(h & 0xffff, (h >>> 16) & 0xffff, s.length);
}

/**
 * Maintains smoothly eased continuous signals, decaying event bursts, and
 * enter/exit lifecycles for discrete nodes.
 */
export class SignalController {
  private targetIntensity = 0.25;
  private targetLoad = 0.35;
  private targetFocus: { x: number; y: number; id: string | null } = { x: 0.5, y: 0.5, id: null };
  private pointerTarget = { x: 0.5, y: 0.5, active: false };
  private raw: BackgroundSignals = {};
  private tracked: TrackedNode[] = [];

  readonly state: ResolvedSignals;

  constructor(initial?: BackgroundSignals) {
    this.state = {
      intensity: this.targetIntensity,
      load: this.targetLoad,
      burst: 0,
      burstAge: 99,
      burstOrigin: { x: 0.5, y: 0.5 },
      pointer: { x: 0.5, y: 0.5, active: 0 },
      focus: { x: 0.5, y: 0.5, id: null },
      nodes: this.tracked,
      raw: this.raw,
    };
    if (initial) {
      this.set(initial, true);
    }
  }

  set(signals: BackgroundSignals, immediate = false): void {
    this.raw = signals;
    this.state.raw = signals;

    if (typeof signals.intensity === "number") {
      this.targetIntensity = clamp(signals.intensity, 0, 1);
      if (immediate) this.state.intensity = this.targetIntensity;
    }
    if (typeof signals.load === "number") {
      this.targetLoad = clamp(signals.load, 0, 1);
      if (immediate) this.state.load = this.targetLoad;
    }

    if (signals.focus === null) {
      this.targetFocus = { x: 0.5, y: 0.5, id: null };
    } else if (typeof signals.focus === "string") {
      this.targetFocus = { ...this.targetFocus, id: signals.focus };
    } else if (signals.focus) {
      this.targetFocus = {
        x: clamp(signals.focus.x, 0, 1),
        y: clamp(signals.focus.y, 0, 1),
        id: null,
      };
    }

    if (signals.nodes) {
      this.reconcileNodes(signals.nodes, immediate);
    }
  }

  setPointer(x: number, y: number, active: boolean): void {
    this.pointerTarget.x = clamp(x, 0, 1);
    this.pointerTarget.y = clamp(y, 0, 1);
    this.pointerTarget.active = active;
  }

  trigger(event: string, payload: TriggerPayload = {}): void {
    const strength = clamp(payload.strength ?? 1, 0, 2);
    if (event === "burst" || event === "compact" || event === "pulse" || event === "flare") {
      this.state.burst = Math.min(1.5, Math.max(this.state.burst, strength));
      this.state.burstAge = 0;
      this.state.burstOrigin.x = clamp(payload.x ?? 0.5, 0, 1);
      this.state.burstOrigin.y = clamp(payload.y ?? 0.5, 0, 1);
      if (payload.nodeId) {
        const node = this.tracked.find((n) => n.id === payload.nodeId);
        if (node) node.pulse = 1;
      }
    }
  }

  step(dt: number): void {
    const s = this.state;
    const ease = 1 - Math.exp(-dt * 2.8);
    const fast = 1 - Math.exp(-dt * 8);

    s.intensity += (this.targetIntensity - s.intensity) * ease;
    s.load += (this.targetLoad - s.load) * ease;

    s.burst *= Math.exp(-dt * 1.15);
    if (s.burst < 0.002) s.burst = 0;
    s.burstAge = Math.min(99, s.burstAge + dt);

    s.pointer.x += (this.pointerTarget.x - s.pointer.x) * fast;
    s.pointer.y += (this.pointerTarget.y - s.pointer.y) * fast;
    const pTarget = this.pointerTarget.active ? 1 : 0;
    s.pointer.active += (pTarget - s.pointer.active) * (1 - Math.exp(-dt * 5));

    s.focus.x += (this.targetFocus.x - s.focus.x) * ease;
    s.focus.y += (this.targetFocus.y - s.focus.y) * ease;
    s.focus.id = this.targetFocus.id;

    // Step tracked nodes
    let write = 0;
    for (let i = 0; i < this.tracked.length; i++) {
      const n = this.tracked[i];
      if (n.leaving) {
        n.presence = Math.max(0, n.presence - dt * 0.9);
      } else {
        n.presence = Math.min(1, n.presence + dt * 1.1);
      }
      if (!n.leaving || n.presence > 0.001) {
        this.tracked[write++] = n;
      }
    }
    this.tracked.length = write;
  }

  private reconcileNodes(incoming: SignalNode[], immediate: boolean): void {
    const seen = new Set<string>();
    for (const item of incoming) {
      seen.add(item.id);
      let node = this.tracked.find((n) => n.id === item.id);
      const load = clamp(item.load ?? 0.3, 0, 1);
      const activity = clamp(item.activity ?? 0.6, 0, 1);
      const pulse = item.pulsing ? 1 : 0;

      if (!node) {
        node = {
          id: item.id,
          groupId: item.groupId,
          role: item.role ?? "node",
          seed: hashString(item.id),
          presence: immediate ? 1 : 0.01,
          load,
          activity,
          pulse,
          leaving: false,
        };
        this.tracked.push(node);
      } else {
        node.groupId = item.groupId;
        node.role = item.role ?? node.role;
        node.leaving = false;
        node.load += (load - node.load) * (immediate ? 1 : 0.35);
        node.activity += (activity - node.activity) * (immediate ? 1 : 0.35);
        node.pulse += (pulse - node.pulse) * (immediate ? 1 : 0.35);
      }
    }
    for (const node of this.tracked) {
      if (!seen.has(node.id)) {
        node.leaving = true;
      }
    }
  }
}
