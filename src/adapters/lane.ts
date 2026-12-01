import { clamp } from "../core/math.js";
import type { BackgroundSignals, SignalNode } from "../core/signals.js";

export type AgentRole = "worker" | "reviewer" | "advisor";

export interface LaneDriver {
  /** Share of the Driver's context window in use, 0..1. */
  context: number;
  compacting: boolean;
  /** The ticket the Driver is currently on; null lets it wander. */
  ticketId: string | null;
}

export interface LaneTicket {
  id: string;
  context: number;
  compacting: boolean;
}

export interface LaneAgent {
  id: string;
  role: AgentRole;
  ticketId: string;
}

/**
 * Domain state for a qip Lane (or any multi-agent ticket orchestrator).
 * Compatible with the original MeadowScene shape.
 */
export interface LaneState {
  driver: LaneDriver;
  tickets: LaneTicket[];
  agents: LaneAgent[];
}

export const EMPTY_LANE: LaneState = {
  driver: { context: 0.35, compacting: false, ticketId: null },
  tickets: [],
  agents: [],
};

/**
 * Translates a LaneState into universal BackgroundSignals so ANY glyphfield
 * scene (Meadow, Black Hole, Orbital Ring, Planetary Horizon, Ringed Planet,
 * or custom scenes) reacts natively to tickets, agents, context, and compactions.
 */
export function laneToSignals(lane: LaneState): BackgroundSignals {
  const tickets = lane.tickets;
  const agents = lane.agents;
  const driver = lane.driver;

  const avgTicketContext = tickets.length
    ? tickets.reduce((acc, t) => acc + clamp(t.context, 0, 1), 0) / tickets.length
    : 0;

  const anyCompacting = driver.compacting || tickets.some((t) => t.compacting);

  // Overall load blends driver context with active ticket context.
  const load = clamp(
    driver.context * 0.65 + avgTicketContext * 0.35 + (anyCompacting ? 0.12 : 0),
    0,
    1,
  );

  // Activity scales smoothly with concurrent agents & tickets + compaction surge.
  const agentFactor = clamp(agents.length / 8, 0, 1);
  const ticketFactor = clamp(tickets.length / 6, 0, 1);
  const intensity = clamp(
    0.18 + agentFactor * 0.45 + ticketFactor * 0.22 + (anyCompacting ? 0.25 : 0),
    0,
    1,
  );

  const nodes: SignalNode[] = [];
  for (const t of tickets) {
    nodes.push({
      id: t.id,
      role: "ticket",
      load: clamp(t.context, 0, 1),
      activity: clamp(
        0.35 + agents.filter((a) => a.ticketId === t.id).length * 0.2,
        0,
        1,
      ),
      pulsing: t.compacting,
    });
  }
  for (const a of agents) {
    nodes.push({
      id: a.id,
      groupId: a.ticketId,
      role: a.role,
      activity: a.role === "advisor" ? 0.9 : a.role === "worker" ? 0.75 : 0.6,
      pulsing: tickets.find((t) => t.id === a.ticketId)?.compacting ?? false,
    });
  }

  return {
    intensity,
    load,
    focus: driver.ticketId,
    nodes,
    meta: { lane },
  };
}

/** Build a demo LaneState from counts of tickets and workers per ticket. */
export function laneFromCounts(ticketCount: number, agentsPerTicket: number): LaneState {
  const tickets: LaneTicket[] = Array.from({ length: ticketCount }, (_, i) => ({
    id: `t${i}`,
    context: 0.25,
    compacting: false,
  }));
  const agents: LaneAgent[] = tickets.flatMap((t) =>
    Array.from({ length: agentsPerTicket }, (_, k) => ({
      id: `${t.id}-a${k}`,
      role: "worker" as const,
      ticketId: t.id,
    })),
  );
  return { driver: { context: 0.35, compacting: false, ticketId: null }, tickets, agents };
}
