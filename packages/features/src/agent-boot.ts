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

export function wireBootOf(phase: BootPhase): {
  readonly phase: WireBootPhase;
  readonly building: boolean;
} {
  return phase === BOOT_PHASE.BUILDING
    ? { phase: BOOT_PHASE.STARTING, building: true }
    : { phase, building: false };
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
  BUILDING_DEADLINE_MS: 15 * 60 * 1000,
} as const;

export const agentBootSchema = EffectSchema.Struct({
  phase: literalsReadingUnknown(WIRE_BOOT_PHASES, BOOT_PHASE.STARTING),
  since: countedNumber,
  building: EffectSchema.optionalKey(EffectSchema.Literal(true)),
  failure: optionalReadingUnknown(EffectSchema.Literals(Object.values(BOOT_FAILURE))),
});

export type AgentBoot = typeof agentBootSchema.Type;
