import { Schema as EffectSchema } from "effect";
import { wireUuidSchema } from "../wire-uuid.js";

export const AGENT_MACHINE = {
  VERCEL: "vercel",
  DEVICE: "device",
} as const;

export type AgentMachineKind = (typeof AGENT_MACHINE)[keyof typeof AGENT_MACHINE];

export const agentRunsOnRequestSchema = EffectSchema.Union([
  EffectSchema.Struct({ machine: EffectSchema.Literal(AGENT_MACHINE.VERCEL) }),
  EffectSchema.Struct({
    machine: EffectSchema.Literal(AGENT_MACHINE.DEVICE),
    deviceId: wireUuidSchema,
  }),
]);

export type AgentRunsOnRequest = typeof agentRunsOnRequestSchema.Type;
