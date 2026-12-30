import { BOOT_PHASE, type BootPhase, type WIRE_BOOT_PHASES } from "@repo/wire/messages";
import { TURN_DEADLINE } from "./turn-deadline.js";

export {
  type AgentBoot,
  BOOT_FAILURE,
  BOOT_PHASE,
  BOOT_STEP,
  BOOT_STEPS,
  type BootFailure,
  type BootPhase,
  type BootStep,
  WIRE_BOOT_PHASES,
} from "@repo/wire/messages";

export type WireBootPhase = (typeof WIRE_BOOT_PHASES)[number];

export function wireBootOf(phase: BootPhase): WireBootPhase {
  return phase === BOOT_PHASE.BUILDING ? BOOT_PHASE.STARTING : phase;
}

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

export const UNSETTLED_BOOT_PHASES: readonly BootPhase[] = [
  ...BOOTING_PHASES,
  BOOT_PHASE.BUILDING,
  BOOT_PHASE.HANDING_OFF,
];

export const BOOT_BOUNDS = {
  DEADLINE_MS: TURN_DEADLINE.PICKUP_MS,
  IMAGE_RECHECK_MS: 60_000,
} as const;
