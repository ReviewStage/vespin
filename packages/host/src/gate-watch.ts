import { Context } from "effect";

export const GATE_STEP = {
  ACCESS: "access",
  LOCAL: "local",
  LAID: "laid",
  TASKS: "tasks",
  WORKSPACES: "workspaces",
  AGENTS: "agents",
  OPEN: "open",
} as const;

export type GateStep = (typeof GATE_STEP)[keyof typeof GATE_STEP];

export type WatchGate = (step: GateStep) => void;

export const GateWatch = Context.Reference<WatchGate>("@repo/host/GateWatch", {
  defaultValue: () => () => undefined,
});
