import { registerShortcut } from "@ui-sdk/core/shortcuts";
import { bind } from "@ui-sdk/core/renderer";
import {
  laneToSignals,
  PALETTES,
  type AgentRole,
  type ColorMode,
  type LaneState,
  type PaletteName,
  type StyleMode,
} from "../src/index.js";
import {
  MAX_LAMPS,
  type BuiltinSceneId,
  type CloudStyle,
  type MeadowWeather,
  type RainStyle,
} from "../src/scenes/index.js";
import {
  createGlyphfieldAgent,
  glyphfieldPrimitive,
} from "../src/ui-sdk/index.js";

// 1. Initialize @ui-sdk/core agent bridge BEFORE primitives mount so it discovers them live.
const { agent } = createGlyphfieldAgent({ registerWebMCP: true });

const SCENE_IDS: { id: BuiltinSceneId; label: string }[] = [
  { id: "orbital-ring", label: "Orbital Ring" },
  { id: "black-hole", label: "Black Hole" },
  { id: "planet-horizon", label: "Planet Horizon" },
  { id: "ringed-planet", label: "Ringed Planet" },
  { id: "meadow", label: "Night Meadow" },
];

const STYLES: StyleMode[] = ["crosshatch", "bayer", "ascii", "halftone", "braille", "raw"];
const PALETTE_NAMES = Object.keys(PALETTES) as PaletteName[];
const MODES: ColorMode[] = ["dark", "light"];
const CLOUDS: CloudStyle[] = ["cover", "front", "deck"];
const RAINS: RainStyle[] = ["shower", "drizzle", "storm"];
const ROLES: AgentRole[] = ["worker", "reviewer", "advisor"];
type SnippetTab = "react" | "vanilla" | "ui-sdk";

const params = new URLSearchParams(location.search);
function pick<T extends string>(key: string, valid: readonly T[], fallback: T): T {
  const v = params.get(key);
  return valid.find((item) => item === v) ?? fallback;
}

const initialScene = pick(
  "scene",
  SCENE_IDS.map((s) => s.id),
  "black-hole",
);
const initialStyle = pick("style", STYLES, "crosshatch");
const initialPalette = pick("palette", PALETTE_NAMES, "emerald");
const initialMode = pick("mode", MODES, "dark");
const initialCell = Number(params.get("cell")) || 4;
const initialBloom = params.has("bloom") ? Number(params.get("bloom")) : 0.34;
const initialDim = params.has("dim") ? Number(params.get("dim")) : 0;

let contrast = 1.06;
let weather: MeadowWeather = {
  clouds: pick("clouds", CLOUDS, "cover"),
  rain: pick("rain", RAINS, "shower"),
};
let simulating = false;
let copyFeedback = "";
let snippetTab: SnippetTab = "react";
let nextTicket = 216;
let nextAgent = 1;

// Live Lane state — drives EVERY scene through laneToSignals()
const lane: LaneState = {
  driver: { context: 0.42, compacting: false, ticketId: null },
  tickets: [
    { id: "QAN-212", context: 0.55, compacting: false },
    { id: "QAN-214", context: 0.32, compacting: false },
    { id: "QAN-215", context: 0.16, compacting: false },
  ],
  agents: [],
};

const addAgent = (ticketId: string, role: AgentRole) =>
  lane.agents.push({ id: `${role}-${nextAgent++}`, role, ticketId });

addAgent("QAN-212", "worker");
addAgent("QAN-212", "reviewer");
addAgent("QAN-214", "worker");
addAgent("QAN-214", "advisor");
addAgent("QAN-215", "worker");

let manualIntensity: number | null = null;
let manualLoad: number | null = null;

function buildSignals() {
  const base = laneToSignals(lane);
  if (manualIntensity !== null) base.intensity = manualIntensity;
  if (manualLoad !== null) base.load = manualLoad;
  return base;
}

const stage = document.getElementById("stage")!;
const drawer = document.getElementById("drawer")!;
const openBtn = document.getElementById("open-drawer")!;
const mockUi = document.getElementById("mock-ui")!;
const mockAgents = document.getElementById("mock-agents")!;
const mockLoad = document.getElementById("mock-load")!;
const mockRenderer = document.getElementById("mock-renderer")!;
const hudScene = document.getElementById("hud-scene")!;

// 2. Mount the background through @ui-sdk/core's glyphfieldPrimitive!
const bg = glyphfieldPrimitive({
  id: "studio-bg",
  defaultScene: initialScene,
  defaultStyle: initialStyle,
  defaultPalette: initialPalette,
  defaultMode: initialMode,
  defaultCellSize: initialCell,
  defaultBloom: initialBloom,
  defaultDim: initialDim,
  signals: buildSignals(),
  sceneOptions: { weather },
});

const rootPart = bg.part("root");
bind(rootPart, stage);

// Expose both the engine and the @ui-sdk/core agent bridge for console/agent inspection
(window as unknown as Record<string, unknown>).__glyphfield = bg.api;
(window as unknown as Record<string, unknown>).__glyphfieldAgent = agent;

// Keep DOM theme, URL, HUD, and Studio UI in sync whenever state changes (from UI OR agent!)
function syncChrome() {
  const st = bg.get();
  document.documentElement.dataset.mode = st.mode;
  const label = SCENE_IDS.find((s) => s.id === st.scene)?.label ?? st.scene;
  hudScene.textContent = label;
  mockRenderer.textContent = st.renderer.toUpperCase();

  params.set("scene", st.scene);
  params.set("style", st.style);
  params.set("palette", st.palette);
  params.set("mode", st.mode);
  params.set("cell", String(st.cellSize));
  params.set("bloom", st.bloom.toFixed(2));
  if (st.dim > 0) params.set("dim", st.dim.toFixed(2));
  else params.delete("dim");
  history.replaceState(null, "", `?${params}`);
}

bg.subscribe(() => {
  syncChrome();
  renderDrawer();
});

if (params.get("ui") === "0") {
  drawer.hidden = true;
  openBtn.hidden = false;
}

openBtn.addEventListener("click", () => {
  drawer.hidden = false;
  openBtn.hidden = true;
});

// 3. Register global keyboard shortcuts via @ui-sdk/core/shortcuts
SCENE_IDS.forEach((s, idx) => {
  registerShortcut(String(idx + 1), () => {
    bg.api.setScene(s.id);
    if (s.id === "meadow") bg.api.setSceneOptions({ weather });
    pushSignals();
  });
});
registerShortcut("space", () => bg.api.triggerBurst(1.15));
registerShortcut("h", () => {
  const nextHidden = !drawer.hidden;
  drawer.hidden = nextHidden;
  openBtn.hidden = !nextHidden;
});
registerShortcut("m", () => {
  mockUi.hidden = !mockUi.hidden;
  renderDrawer();
});
registerShortcut("d", () => {
  bg.api.setMode(bg.api.mode() === "dark" ? "light" : "dark");
});

function pushSignals() {
  const sig = buildSignals();
  bg.api.setSignals(sig);
  mockAgents.textContent = String(lane.agents.length);
  mockLoad.textContent = `${Math.round((sig.load ?? 0) * 100)}%`;
}

function compact(target: { context: number; compacting: boolean }) {
  if (target.compacting) return;
  target.compacting = true;
  bg.api.triggerBurst(1.15);
  pushSignals();
  renderDrawer();
  setTimeout(() => {
    target.context = Math.max(0.08, target.context * 0.25);
    target.compacting = false;
    pushSignals();
    renderDrawer();
  }, 3600);
}

function generateSnippet(): string {
  const st = bg.get();
  if (snippetTab === "vanilla") {
    return `import { createGlyphfield, laneToSignals } from "glyphfield";
import { createScene } from "glyphfield/scenes";

const engine = createGlyphfield(document.getElementById("bg")!, {
  scene: createScene("${st.scene}"),
  palette: "${st.palette}",
  mode: "${st.mode}",
  style: { style: "${st.style}", cellSize: ${st.cellSize}, bloom: ${st.bloom.toFixed(2)}, dim: ${st.dim.toFixed(2)} },
  signals: laneToSignals(lane),
});`;
  }
  if (snippetTab === "ui-sdk") {
    return `import { createParts } from "@ui-sdk/react";
import { glyphfieldPrimitive, createGlyphfieldAgent } from "glyphfield/ui-sdk";
import { laneToSignals } from "glyphfield";

const { agent } = createGlyphfieldAgent({ registerWebMCP: true });
const Glyphfield = createParts(glyphfieldPrimitive, { root: "div", overlay: "div" });

export function Background({ lane }) {
  return (
    <Glyphfield.Root
      defaultScene="${st.scene}"
      defaultPalette="${st.palette}"
      defaultStyle="${st.style}"
      defaultMode="${st.mode}"
      signals={laneToSignals(lane)}
    />
  );
}`;
  }
  return `import { Glyphfield } from "glyphfield/react";
import { laneToSignals } from "glyphfield";

export function Background({ lane }) {
  return (
    <Glyphfield
      scene="${st.scene}"
      palette="${st.palette}"
      mode="${st.mode}"
      stylizer={{ style: "${st.style}", cellSize: ${st.cellSize}, bloom: ${st.bloom.toFixed(2)} }}
      dim={${st.dim.toFixed(2)}}
      signals={laneToSignals(lane)}
    />
  );
}`;
}

const pct = (v: number) => `${Math.round(v * 100)}%`;

function renderDrawer() {
  const st = bg.get();
  const snap = bg.api.snapshot();
  const isWebGL = st.renderer === "webgl2";
  const sig = buildSignals();
  const curIntensity = sig.intensity ?? 0.3;
  const curLoad = sig.load ?? 0.35;

  const ticketCards = lane.tickets
    .map((t) => {
      const agents = lane.agents.filter((a) => a.ticketId === t.id);
      return `
        <div class="ticket-card">
          <div class="ticket-head">
            <span>${t.id}${t.compacting ? " · surge" : ""}</span>
            <div>
              <button data-act="compact-ticket" data-id="${t.id}" ${t.compacting ? "disabled" : ""}>compact</button>
              <button data-act="merge-ticket" data-id="${t.id}">merge</button>
            </div>
          </div>
          <div class="row">
            <label>context</label>
            <input type="range" min="0" max="100" value="${Math.round(t.context * 100)}" data-ticket-ctx="${t.id}" />
            <output>${pct(t.context)}</output>
          </div>
          <div class="ticket-agents">
            ${agents.map((a) => `<span class="chip">${a.role}</span>`).join("")}
            ${ROLES.map((r) => `<button data-act="add-agent" data-id="${t.id}" data-val="${r}">+${r[0]}</button>`).join("")}
            <button data-act="rm-agent" data-id="${t.id}" ${agents.length ? "" : "disabled"}>−</button>
          </div>
        </div>
      `;
    })
    .join("");

  drawer.innerHTML = `
    <div class="drawer-head">
      <div class="brand">
        <strong>glyphfield</strong>
        <span class="agent-badge">ui-sdk</span>
      </div>
      <div style="display:flex;gap:4px">
        <button data-act="mock" aria-pressed="${!mockUi.hidden}">mock ui</button>
        <button data-act="hide">hide</button>
      </div>
    </div>

    <div class="section">
      <div class="section-title"><span>Scene</span><span>keys 1–5</span></div>
      <div class="scene-grid">
        ${SCENE_IDS.map(
          (s) => `<button data-act="scene" data-val="${s.id}" aria-pressed="${s.id === st.scene}">${s.label}</button>`,
        ).join("")}
      </div>
    </div>

    ${
      isWebGL
        ? `
      <div class="section">
        <div class="section-title"><span>ASCII / Dither Stylizer</span></div>
        <div class="seg">
          ${STYLES.map((s) => `<button data-act="style" data-val="${s}" aria-pressed="${s === st.style}">${s}</button>`).join("")}
        </div>
        <div class="row">
          <label>cell size</label>
          <input type="range" min="2" max="14" step="1" value="${st.cellSize}" data-slider="cellSize" />
          <output>${st.cellSize}px</output>
        </div>
        <div class="row">
          <label>bloom</label>
          <input type="range" min="0" max="120" value="${Math.round(st.bloom * 100)}" data-slider="bloom" />
          <output>${pct(st.bloom)}</output>
        </div>
        <div class="row">
          <label>contrast</label>
          <input type="range" min="60" max="160" value="${Math.round(contrast * 100)}" data-slider="contrast" />
          <output>${pct(contrast)}</output>
        </div>
      </div>
    `
        : `
      <div class="section">
        <div class="section-title"><span>Meadow Weather</span></div>
        <div class="row">
          <label>clouds</label>
          <div class="seg">
            ${CLOUDS.map((c) => `<button data-act="clouds" data-val="${c}" aria-pressed="${c === weather.clouds}">${c}</button>`).join("")}
          </div>
        </div>
        <div class="row">
          <label>rain</label>
          <div class="seg">
            ${RAINS.map((r) => `<button data-act="rain" data-val="${r}" aria-pressed="${r === weather.rain}">${r}</button>`).join("")}
          </div>
        </div>
      </div>
    `
    }

    <div class="section">
      <div class="section-title"><span>Palette &amp; Legibility</span></div>
      ${
        isWebGL
          ? `<div class="swatches">
              ${PALETTE_NAMES.map(
                (p) => `
                  <button class="swatch" data-act="palette" data-val="${p}" aria-pressed="${p === st.palette}">
                    <span class="swatch-dot" style="background:${PALETTES[p].accent ?? PALETTES[p].stops[2]}"></span>
                    <span>${p}</span>
                  </button>`,
              ).join("")}
            </div>`
          : ""
      }
      <div class="row">
        <label>mode</label>
        <div class="seg">
          ${MODES.map((m) => `<button data-act="mode" data-val="${m}" aria-pressed="${m === st.mode}">${m}</button>`).join("")}
        </div>
      </div>
      <div class="row">
        <label>dim</label>
        <input type="range" min="0" max="85" value="${Math.round(st.dim * 100)}" data-slider="dim" />
        <output>${pct(st.dim)}</output>
      </div>
    </div>

    <div class="section">
      <div class="section-title"><span>Dynamic Signals</span><span>space = burst</span></div>
      ${
        snap
          ? `<div class="signal-map">
              <b>intensity:</b> ${snap.scene.signalMap.intensity}<br/>
              <b>load:</b> ${snap.scene.signalMap.load}<br/>
              <b>nodes:</b> ${snap.scene.signalMap.nodes}<br/>
              <b>burst:</b> ${snap.scene.signalMap.burst}
            </div>`
          : ""
      }
      <div class="row">
        <label>intensity</label>
        <input type="range" min="0" max="100" value="${Math.round(curIntensity * 100)}" data-slider="intensity" />
        <output>${pct(curIntensity)}</output>
      </div>
      <div class="row">
        <label>load</label>
        <input type="range" min="0" max="100" value="${Math.round(curLoad * 100)}" data-slider="load" />
        <output>${pct(curLoad)}</output>
      </div>
      <div class="actions-row">
        <button class="btn-primary" data-act="burst">trigger burst</button>
        <button data-act="simulate" aria-pressed="${simulating}">${simulating ? "stop sim" : "simulate lane"}</button>
      </div>
    </div>

    <div class="section">
      <div class="section-title">
        <span>Lane Entities (${lane.tickets.length}/${MAX_LAMPS})</span>
        <button data-act="add-ticket" ${lane.tickets.length >= MAX_LAMPS ? "disabled" : ""}>+ ticket</button>
      </div>
      <div class="ticket-list">${ticketCards}</div>
    </div>

    <div class="section">
      <div class="section-title"><span>Export &amp; Share</span><span><a href="/llms.txt" target="_blank" style="color:var(--accent);text-decoration:none">llms.txt</a></span></div>
      <div class="code-tabs">
        ${(["react", "vanilla", "ui-sdk"] as const)
          .map((tab) => `<button data-act="tab" data-val="${tab}" aria-pressed="${tab === snippetTab}">${tab}</button>`)
          .join("")}
      </div>
      <div class="actions-row">
        <button data-act="copy" class="btn-primary">${copyFeedback === "code" ? "copied!" : `copy ${snippetTab}`}</button>
        <button data-act="share">${copyFeedback === "url" ? "url copied!" : "share url"}</button>
      </div>
    </div>
  `;
}

drawer.addEventListener("input", (e) => {
  const input = e.target;
  if (!(input instanceof HTMLInputElement)) return;
  const out = input.nextElementSibling;
  const val = Number(input.value);

  const slider = input.dataset.slider;
  if (slider === "cellSize") {
    if (out) out.textContent = `${val}px`;
    bg.api.setCellSize(val);
    return;
  }
  if (slider === "bloom") {
    if (out) out.textContent = pct(val / 100);
    bg.api.setBloom(val / 100);
    return;
  }
  if (slider === "contrast") {
    contrast = val / 100;
    if (out) out.textContent = pct(contrast);
    bg.api.engine()?.setStyle({ contrast });
    return;
  }
  if (slider === "dim") {
    if (out) out.textContent = pct(val / 100);
    bg.api.setDim(val / 100);
    return;
  }
  if (slider === "intensity") {
    manualIntensity = val / 100;
    if (out) out.textContent = pct(manualIntensity);
    pushSignals();
    return;
  }
  if (slider === "load") {
    manualLoad = val / 100;
    lane.driver.context = manualLoad;
    if (out) out.textContent = pct(manualLoad);
    pushSignals();
    return;
  }
  const ticketId = input.dataset.ticketCtx;
  if (ticketId) {
    const t = lane.tickets.find((x) => x.id === ticketId);
    if (t) {
      t.context = val / 100;
      if (out) out.textContent = pct(t.context);
      manualLoad = null;
      pushSignals();
    }
  }
});

drawer.addEventListener("click", (e) => {
  const btn = e.target instanceof Element ? e.target.closest("button") : null;
  if (!btn) return;
  const { act, val = "", id = "" } = btn.dataset;

  if (act === "scene") {
    bg.api.setScene(val as BuiltinSceneId);
    if (val === "meadow") bg.api.setSceneOptions({ weather });
    pushSignals();
    return;
  }
  if (act === "style") {
    bg.api.setStyle(val as StyleMode);
    return;
  }
  if (act === "palette") {
    const p = val as PaletteName;
    bg.api.setPalette(p);
    bg.api.setMode(PALETTES[p].mode);
    return;
  }
  if (act === "mode") {
    bg.api.setMode(val as ColorMode);
    return;
  }
  if (act === "clouds") {
    weather = { ...weather, clouds: val as CloudStyle };
    bg.api.setSceneOptions({ weather });
  } else if (act === "rain") {
    weather = { ...weather, rain: val as RainStyle };
    bg.api.setSceneOptions({ weather });
  } else if (act === "burst") {
    bg.api.triggerBurst(1.15);
    return;
  } else if (act === "simulate") {
    simulating = !simulating;
    if (simulating) {
      manualIntensity = null;
      manualLoad = null;
    }
  } else if (act === "mock") {
    mockUi.hidden = !mockUi.hidden;
  } else if (act === "hide") {
    drawer.hidden = true;
    openBtn.hidden = false;
    return;
  } else if (act === "tab") {
    snippetTab = val as SnippetTab;
  } else if (act === "add-ticket") {
    if (lane.tickets.length < MAX_LAMPS) {
      const tid = `QAN-${nextTicket++}`;
      lane.tickets.push({ id: tid, context: 0.1, compacting: false });
      addAgent(tid, "worker");
      manualIntensity = null;
      pushSignals();
    }
  } else if (act === "merge-ticket") {
    lane.tickets = lane.tickets.filter((t) => t.id !== id);
    lane.agents = lane.agents.filter((a) => a.ticketId !== id);
    if (lane.driver.ticketId === id) lane.driver.ticketId = null;
    manualIntensity = null;
    pushSignals();
  } else if (act === "compact-ticket") {
    const t = lane.tickets.find((x) => x.id === id);
    if (t) compact(t);
    return;
  } else if (act === "add-agent") {
    addAgent(id, val as AgentRole);
    manualIntensity = null;
    pushSignals();
  } else if (act === "rm-agent") {
    const idx = lane.agents.map((a) => a.ticketId).lastIndexOf(id);
    if (idx >= 0) lane.agents.splice(idx, 1);
    manualIntensity = null;
    pushSignals();
  } else if (act === "copy") {
    navigator.clipboard?.writeText(generateSnippet());
    copyFeedback = "code";
    renderDrawer();
    setTimeout(() => {
      copyFeedback = "";
      renderDrawer();
    }, 1800);
    return;
  } else if (act === "share") {
    navigator.clipboard?.writeText(location.href);
    copyFeedback = "url";
    renderDrawer();
    setTimeout(() => {
      copyFeedback = "";
      renderDrawer();
    }, 1800);
    return;
  }

  renderDrawer();
});

// Live Lane simulation loop
setInterval(() => {
  if (!simulating) return;
  let dirty = false;
  if (!lane.driver.compacting) {
    lane.driver.context = Math.min(1, lane.driver.context + 0.015 + Math.random() * 0.015);
  }
  if (lane.driver.context > 0.92) compact(lane.driver);
  for (const t of lane.tickets) {
    if (t.compacting || !lane.agents.some((a) => a.ticketId === t.id)) continue;
    t.context = Math.min(1, t.context + 0.018 + Math.random() * 0.02);
    if (t.context > 0.9) compact(t);
  }
  const roll = Math.random();
  const pickTicket = lane.tickets[Math.floor(Math.random() * lane.tickets.length)];
  if (pickTicket && roll < 0.14) {
    const revs = lane.agents.filter((a) => a.ticketId === pickTicket.id && a.role === "reviewer");
    if (revs.length < 2) addAgent(pickTicket.id, "reviewer");
    else lane.agents = lane.agents.filter((a) => a !== revs[0]);
    dirty = true;
  } else if (pickTicket && roll < 0.22 && lane.tickets.length > 1) {
    lane.tickets = lane.tickets.filter((t) => t.id !== pickTicket.id);
    lane.agents = lane.agents.filter((a) => a.ticketId !== pickTicket.id);
    setTimeout(() => {
      if (lane.tickets.length < MAX_LAMPS) {
        const tid = `QAN-${nextTicket++}`;
        lane.tickets.push({ id: tid, context: 0.08, compacting: false });
        addAgent(tid, "worker");
        pushSignals();
        renderDrawer();
      }
    }, 2200);
    dirty = true;
  }
  pushSignals();
  if (dirty) renderDrawer();
}, 1000);

syncChrome();
pushSignals();
renderDrawer();
