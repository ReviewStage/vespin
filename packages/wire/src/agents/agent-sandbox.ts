import { Schema as EffectSchema } from "effect";
import { countedNumber } from "../counted-number.js";
import { literalsReadingUnknown } from "../lenient-read.js";

export const SANDBOX_STATE = {
  OFF: "off",
  BOOTING: "booting",
  RUNNING: "running",
} as const;

export type SandboxState = (typeof SANDBOX_STATE)[keyof typeof SANDBOX_STATE];

export const agentSandboxSchema = EffectSchema.Struct({
  state: literalsReadingUnknown(Object.values(SANDBOX_STATE), SANDBOX_STATE.OFF),
  stateAt: countedNumber,
  runsUntil: EffectSchema.NullOr(countedNumber),
});

export type AgentSandbox = typeof agentSandboxSchema.Type;
