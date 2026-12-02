// gate-watch.ts -- what hears each step of the account gate's opening as it ends, so a device can say which step a launch that never stood was still waiting on.

import { Context } from "effect";

/** The steps of the account gate's opening a device hears end, in the order they run (`compose-host.ts`'s `openCapabilities`). */
export const GATE_STEP = {
  /** The account's preferences reconciled and its access read. */
  ACCESS: "access",
  /** The account's local store opened, with its refused messages and waiting writes laid back. */
  LOCAL: "local",
  /** The small kept lists laid: the workspaces, the account's own asks, and the automations. */
  LAID: "laid",
  /** The task list opened: its kept rows stood and its follow begun. */
  TASKS: "tasks",
  /** The workspaces opened. */
  WORKSPACES: "workspaces",
  /** The agents opened: their reads begun, the Manager threads and the preferences among them. Note that the iPhone begins the Inbox's follow earlier (`inbox_sent` stamps it), so this step names it only where a host begins it here. */
  AGENTS: "agents",
  /** Every concern opened. */
  OPEN: "open",
} as const;

export type GateStep = (typeof GATE_STEP)[keyof typeof GATE_STEP];

/** Hears that the account gate's opening finished `step`. */
export type WatchGate = (step: GateStep) => void;

/** What hears each step of the account gate's opening as it ends; nothing where the device hears none. */
export const GateWatch = Context.Reference<WatchGate>("@repo/host/GateWatch", {
  defaultValue: () => () => undefined,
});
