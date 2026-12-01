import {
  createGlyphfield,
  laneToSignals,
  PALETTES,
  type AgentRole,
  type ColorMode,
  type LaneState,
  type PaletteName,
  type StyleMode,
} from "../src";
import {
  createScene,
  MAX_LAMPS,
  type BuiltinSceneId,
  type CloudStyle,
  type MeadowWeather,
  type RainStyle,
} from "../src/scenes";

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

const params = new URLSearchParams(location.search);
function pick<T extends string>(key: string, valid: readonly T[], fallback: T): T {
  const v = params.get(key);
  return valid.find((item) => item === v) ?? fallback;
}

let sceneId: BuiltinSceneId = pick(
  "scene",
  SCENE_IDS.map((s) => s.id),
  "black-hole",
);
let styleMode: StyleMode = pick("style", STYLES, "crosshatch");
let paletteName: PaletteName = pick("palette", PALETTE_NAMES, "emerald");
let colorMode: ColorMode = pick("mode", MODES, "dark");
let cellSize = Number(params.get("cell")) || 4;
let bloom = params.has("bloom") ? Number(params.get("bloom")) : 0.34;
let contrast = 1.06;
let dim = params.has("dim") ? Number(params.get("dim")) : 0;
let weather: MeadowWeather = {
  clouds: pick("clouds", CLOUDS, "cover"),
  rain: pick("rain", RAINS, "shower"),
};
let simulating = false;
let copyFeedback = false;
let nextTicket = 216;
let nextAgent = 1;

// Live Lane state — drives EVERY scene through laneToSignals()!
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

// Optional manual intensity/load boost on top of Lane telemetry
let manualIntensity: number | null = null;
let manualLoad: number | null = null;

function buildSignals() {
  const base = laneToSignals(lane);
  if (manualIntensity !== null) base.intensity = manualIntensity;
  if (manualLoad !== null) base.load = manualLoad;
  return base;
}

document.documentElement.dataset.mode = colorMode;

const stage = document.getElementById("stage")!;
const drawer = document.getElementById("drawer")!;
const openBtn = document.getElementById("open-drawer")!;
const mockUi = document.getElementById("mock-ui")!;
const mockAgents = document.getElementById("mock-agents")!;
const mockLoad = document.getElementById("mock-load")!;
const mockRenderer = document.getElementById("mock-renderer")!;

const engine = createGlyphfield(stage, {
  scene: createScene(sceneId, { weather }),
  palette: paletteName,
  mode: colorMode,
  style: { style: styleMode, cellSize, bloom, contrast, dim },
  signals: buildSignals(),
});

// Expose for inspection / headless verification
(window as unknown as Record<string, unknown>).__glyphfield = engine;

if (params.get("ui") === "0") {
  drawer.hidden = true;
  openBtn.hidden = false;
}

openBtn.addEventListener("click", () => {
  drawer.hidden = false;
  openBtn.hidden = true;
});

function saveUrl() {
  params.set("scene", sceneId);
  params.set("style", styleMode);
  params.set("palette", paletteName);
  params.set("mode", colorMode);
  params.set("cell", String(cellSize));
  params.set("bloom", bloom.toFixed(2));
  if (dim > 0) params.set("dim", dim.toFixed(2));
  else params.delete("dim");
  history.replaceState(null, "", `?${params}`);
}

function pushSignals() {
  const sig = buildSignals();
  engine.setSignals(sig);
  mockAgents.textContent = String(lane.agents.length);
  mockLoad.textContent = `${Math.round((sig.load ?? 0) * 100)}%`;
  mockRenderer.textContent = engine.snapshot().scene.renderer.toUpperCase();
}

function compact(target: { context: number; compacting: boolean }) {
  if (target.compacting) return;
  target.compacting = true;
  engine.trigger("burst", { strength: 1.15 });
  pushSignals();
  renderDrawer();
  setTimeout(() => {
    target.context = Math.max(0.08, target.context * 0.25);
    target.compacting = false;
    pushSignals();
    renderDrawer();
  }, 3600);
}

function switchScene(nextId: BuiltinSceneId) {
  sceneId = nextId;
  engine.setScene(createScene(sceneId, { weather }), false);
  if (sceneId === "meadow") {
    engine.setSceneOptions({ weather });
  }
  pushSignals();
  saveUrl();
  renderDrawer();
}

function generateSnippet(): string {
  return `import { Glyphfield } from "glyphfield/react";
import { laneToSignals } from "glyphfield";

export function Background({ lane }) {
  return (
    <Glyphfield
      scene="${sceneId}"
      palette="${paletteName}"
      mode="${colorMode}"
      stylizer={{ style: "${styleMode}", cellSize: ${cellSize}, bloom: ${bloom.toFixed(2)} }}
      dim={${dim.toFixed(2)}}
      signals={laneToSignals(lane)}
    />
  );
}`;
}

const pct = (v: number) => `${Math.round(v * 100)}%`;

function renderDrawer() {
  const snap = engine.snapshot();
  const isWebGL = snap.scene.renderer === "webgl2";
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
        <span>${snap.scene.renderer}</span>
      </div>
      <div style="display:flex;gap:4px">
        <button data-act="mock" aria-pressed="${!mockUi.hidden}">mock ui</button>
        <button data-act="hide">hide</button>
      </div>
    </div>

    <div class="section">
      <div class="section-title"><span>Scene</span><span>5 built-in</span></div>
      <div class="scene-grid">
        ${SCENE_IDS.map(
          (s) => `<button data-act="scene" data-val="${s.id}" aria-pressed="${s.id === sceneId}">${s.label}</button>`,
        ).join("")}
      </div>
    </div>

    ${
      isWebGL
        ? `
      <div class="section">
        <div class="section-title"><span>ASCII / Dither Stylizer</span></div>
        <div class="seg">
          ${STYLES.map((st) => `<button data-act="style" data-val="${st}" aria-pressed="${st === styleMode}">${st}</button>`).join("")}
        </div>
        <div class="row">
          <label>cell size</label>
          <input type="range" min="2" max="14" step="1" value="${cellSize}" data-slider="cellSize" />
          <output>${cellSize}px</output>
        </div>
        <div class="row">
          <label>bloom</label>
          <input type="range" min="0" max="120" value="${Math.round(bloom * 100)}" data-slider="bloom" />
          <output>${pct(bloom)}</output>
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
                  <button class="swatch" data-act="palette" data-val="${p}" aria-pressed="${p === paletteName}">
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
          ${MODES.map((m) => `<button data-act="mode" data-val="${m}" aria-pressed="${m === colorMode}">${m}</button>`).join("")}
        </div>
      </div>
      <div class="row">
        <label>dim</label>
        <input type="range" min="0" max="85" value="${Math.round(dim * 100)}" data-slider="dim" />
        <output>${pct(dim)}</output>
      </div>
    </div>

    <div class="section">
      <div class="section-title"><span>Dynamic Signals</span><span>live bus</span></div>
      <div class="signal-map">
        <b>intensity:</b> ${snap.scene.signalMap.intensity}<br/>
        <b>load:</b> ${snap.scene.signalMap.load}<br/>
        <b>nodes:</b> ${snap.scene.signalMap.nodes}<br/>
        <b>burst:</b> ${snap.scene.signalMap.burst}
      </div>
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
      <button data-act="copy" class="btn-primary">${copyFeedback ? "copied react snippet!" : "copy react snippet"}</button>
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
    cellSize = val;
    if (out) out.textContent = `${val}px`;
    engine.setStyle({ cellSize });
    saveUrl();
    return;
  }
  if (slider === "bloom") {
    bloom = val / 100;
    if (out) out.textContent = pct(bloom);
    engine.setStyle({ bloom });
    saveUrl();
    return;
  }
  if (slider === "contrast") {
    contrast = val / 100;
    if (out) out.textContent = pct(contrast);
    engine.setStyle({ contrast });
    return;
  }
  if (slider === "dim") {
    dim = val / 100;
    if (out) out.textContent = pct(dim);
    engine.setDim(dim);
    saveUrl();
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
    switchScene(val as BuiltinSceneId);
    return;
  }
  if (act === "style") {
    styleMode = val as StyleMode;
    engine.setStyle({ style: styleMode });
    saveUrl();
  } else if (act === "palette") {
    paletteName = val as PaletteName;
    colorMode = PALETTES[paletteName].mode;
    document.documentElement.dataset.mode = colorMode;
    engine.setPalette(paletteName);
    engine.setMode(colorMode);
    saveUrl();
  } else if (act === "mode") {
    colorMode = val as ColorMode;
    document.documentElement.dataset.mode = colorMode;
    engine.setMode(colorMode);
    saveUrl();
  } else if (act === "clouds") {
    weather = { ...weather, clouds: val as CloudStyle };
    engine.setSceneOptions({ weather });
  } else if (act === "rain") {
    weather = { ...weather, rain: val as RainStyle };
    engine.setSceneOptions({ weather });
  } else if (act === "burst") {
    engine.trigger("burst", { strength: 1.15 });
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
    copyFeedback = true;
    renderDrawer();
    setTimeout(() => {
      copyFeedback = false;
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

pushSignals();
renderDrawer();
