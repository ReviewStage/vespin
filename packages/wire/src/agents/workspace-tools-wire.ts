import { Schema as EffectSchema } from "effect";
import { literalsReadingUnknown } from "../lenient-read.js";
import { defaultMachineSchema, runOnMacOwnerSchema } from "../task-followers/task-machines-wire.js";

export const RUN_ON_MAC_OFF = {
  MAC_AWAY: "mac-away",
} as const;

const runOnMacMachineSchema = EffectSchema.Struct({
  id: EffectSchema.String,
  name: EffectSchema.String,
});

const runOnMacOnSchema = EffectSchema.Struct({
  on: EffectSchema.Literal(true),
  owner: runOnMacOwnerSchema,
  machine: EffectSchema.optionalKey(runOnMacMachineSchema),
});

const runOnMacOffSchema = EffectSchema.Struct({
  on: EffectSchema.Literal(false),
  reason: literalsReadingUnknown(Object.values(RUN_ON_MAC_OFF), RUN_ON_MAC_OFF.MAC_AWAY),
  owner: runOnMacOwnerSchema,
  machine: EffectSchema.optionalKey(runOnMacMachineSchema),
});

const runOnMacStandingSchema = EffectSchema.Union([runOnMacOnSchema, runOnMacOffSchema]);

export type RunOnMacStanding = typeof runOnMacStandingSchema.Type;

export const workspaceToolsAnswerSchema = EffectSchema.Struct({
  runOnMac: EffectSchema.optionalKey(runOnMacStandingSchema),
  machines: EffectSchema.optionalKey(EffectSchema.Array(defaultMachineSchema)),
});

export const defaultMachineRequestSchema = EffectSchema.Struct({
  machineId: EffectSchema.String,
});

export type WorkspaceToolsAnswer = typeof workspaceToolsAnswerSchema.Type;
