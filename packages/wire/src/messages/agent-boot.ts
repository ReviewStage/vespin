import { Schema as EffectSchema } from "effect";
import { countedNumber } from "../counted-number.js";
import { literalsReadingUnknown, optionalReadingUnknown } from "../lenient-read.js";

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

export const BOOT_FAILURE = {
  MACHINE_UNAVAILABLE: "machine-unavailable",
  CHECKOUT_FAILED: "checkout-failed",
  SANDBOX_REFUSED: "sandbox-refused",
  CREDENTIAL_MISSING: "credential-missing",
  MAC_AWAY: "mac-away",
  MAC_UNSTARTED: "mac-unstarted",
  NO_RESPONSE: "no-response",
} as const;

export type BootFailure = (typeof BOOT_FAILURE)[keyof typeof BOOT_FAILURE];

export const BOOT_STEP = {
  SANDBOX: "sandbox",
  SANDBOX_LIMIT: "sandbox-limit",
  IMAGE: "image",
  REPOSITORY: "repository",
  AGENT: "agent",
} as const;

export type BootStep = (typeof BOOT_STEP)[keyof typeof BOOT_STEP];

export const BOOT_STEPS: readonly BootStep[] = Object.values(BOOT_STEP);

export const agentBootSchema = EffectSchema.Struct({
  phase: literalsReadingUnknown(WIRE_BOOT_PHASES, BOOT_PHASE.STARTING),
  since: countedNumber,
  failure: optionalReadingUnknown(EffectSchema.Literals(Object.values(BOOT_FAILURE))),
  step: optionalReadingUnknown(EffectSchema.Literals(BOOT_STEPS)),
});

export type AgentBoot = typeof agentBootSchema.Type;
