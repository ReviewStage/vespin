import { literalsReadingUnknown, optionalReadingUnknown } from "@repo/wire";
import { Schema as EffectSchema } from "effect";
import { countedNumber } from "./service-wire.js";
import { TURN_DEADLINE } from "./turn-deadline.js";

export const BOOT_PHASE = {
  STARTING: "starting",
  BUILDING: "building",
  HANDING_OFF: "handing-off",
  READY: "ready",
  FAILED: "failed",
} as const;

export type BootPhase = (typeof BOOT_PHASE)[keyof typeof BOOT_PHASE];

export const WIRE_BOOT_PHASES = [
  BOOT_PHASE.STARTING,
  BOOT_PHASE.HANDING_OFF,
  BOOT_PHASE.READY,
  BOOT_PHASE.FAILED,
] as const satisfies readonly BootPhase[];

export type WireBootPhase = (typeof WIRE_BOOT_PHASES)[number];

/** A boot's phase as the wire says it: a boot an earlier build held for its workspace's drive (BUILDING), which nothing moves on, said as starting until the sweep fails it. */
export function wireBootOf(phase: BootPhase): WireBootPhase {
  return phase === BOOT_PHASE.BUILDING ? BOOT_PHASE.STARTING : phase;
}

export const BOOT_FAILURE = {
  MACHINE_UNAVAILABLE: "machine-unavailable",
  CHECKOUT_FAILED: "checkout-failed",
  CREDENTIAL_MISSING: "credential-missing",
  MAC_AWAY: "mac-away",
  MAC_UNSTARTED: "mac-unstarted",
  NO_RESPONSE: "no-response",
} as const;

export type BootFailure = (typeof BOOT_FAILURE)[keyof typeof BOOT_FAILURE];

export const BOOT_HOLD = {
  NONE: "none",
  DIVERT: "divert",
  DIVERT_AND_WAIT: "divert-and-wait",
} as const;

export type BootHold = (typeof BOOT_HOLD)[keyof typeof BOOT_HOLD];

const HOLD_OF_PHASE = {
  [BOOT_PHASE.STARTING]: BOOT_HOLD.DIVERT_AND_WAIT,
  [BOOT_PHASE.BUILDING]: BOOT_HOLD.DIVERT_AND_WAIT,
  [BOOT_PHASE.FAILED]: BOOT_HOLD.DIVERT_AND_WAIT,
  [BOOT_PHASE.HANDING_OFF]: BOOT_HOLD.DIVERT,
  [BOOT_PHASE.READY]: BOOT_HOLD.NONE,
} as const satisfies Record<BootPhase, BootHold>;

export function bootHold(phase: BootPhase | null | undefined): BootHold {
  return phase === null || phase === undefined ? BOOT_HOLD.NONE : HOLD_OF_PHASE[phase];
}

export function bootHolds(phase: BootPhase | null | undefined): boolean {
  return bootHold(phase) !== BOOT_HOLD.NONE;
}

export const BOOTING_PHASES: readonly BootPhase[] = [BOOT_PHASE.STARTING];

export const BOOT_BOUNDS = {
  DEADLINE_MS: TURN_DEADLINE.PICKUP_MS,
} as const;

export const agentBootSchema = EffectSchema.Struct({
  phase: literalsReadingUnknown(WIRE_BOOT_PHASES, BOOT_PHASE.STARTING),
  since: countedNumber,
  failure: optionalReadingUnknown(EffectSchema.Literals(Object.values(BOOT_FAILURE))),
});

export type AgentBoot = typeof agentBootSchema.Type;

/** The longest an agent's background repository copy runs before it is ended with what it had not copied counted failed, past which no page says it copies. */
export const REPOSITORY_COPY_SHOWN_MS = 6 * 60 * 60 * 1000;

/** An agent's background copy of its workspace's repositories into its sandbox while it runs: how many it copies, and how many landed and failed so far. */
export const agentRepositoryCopySchema = EffectSchema.Struct({
  total: countedNumber,
  landed: countedNumber,
  failed: countedNumber,
  since: countedNumber,
});

export type AgentRepositoryCopy = typeof agentRepositoryCopySchema.Type;
