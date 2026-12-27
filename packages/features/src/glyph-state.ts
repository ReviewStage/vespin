import { agentAtWork, usageHoldOf } from "./agent-status.js";
import { AGENT_STATUS, type AgentStatus, type AgentSummary } from "./agent-wire.js";

export const GLYPH_STATE = {
  WORKING: "working",
  FAILED: "failed",
  REST: "rest",
} as const;

export type GlyphState = (typeof GLYPH_STATE)[keyof typeof GLYPH_STATE];

export const GLYPH_STATE_WORDS = {
  [GLYPH_STATE.WORKING]: "Working",
  [GLYPH_STATE.FAILED]: "Failed",
  [GLYPH_STATE.REST]: undefined,
} as const satisfies Record<GlyphState, string | undefined>;

export const STOPPED_WORDS = "Stopped";

export function glyphStateWords(state: GlyphState, stopped: boolean): string | undefined {
  return state === GLYPH_STATE.REST && stopped ? STOPPED_WORDS : GLYPH_STATE_WORDS[state];
}

export function agentGlyphState(status: AgentStatus): GlyphState {
  if (agentAtWork(status)) return GLYPH_STATE.WORKING;

  return status === AGENT_STATUS.FAILED ? GLYPH_STATE.FAILED : GLYPH_STATE.REST;
}

export function shownGlyphState(agent: Pick<AgentSummary, "status" | "turn">): GlyphState {
  return usageHoldOf(agent.turn) === undefined ? agentGlyphState(agent.status) : GLYPH_STATE.REST;
}

export function agentStateWords(status: AgentStatus): string | undefined {
  return glyphStateWords(agentGlyphState(status), status === AGENT_STATUS.CANCELED);
}
