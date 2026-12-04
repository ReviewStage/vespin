import { literalsReadingUnknown, optionalReadingUnknown } from "@repo/wire";
import { Schema as EffectSchema } from "effect";
import { DEVICE_PLATFORM } from "./device-agent-wire.js";

export const RUN_ON_MAC_OFF = {
  MAC_AWAY: "mac-away",
} as const;

const runOnMacOwnerSchema = EffectSchema.Struct({
  userId: EffectSchema.String,
  name: EffectSchema.String,
});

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

const defaultMachineSchema = EffectSchema.Struct({
  id: EffectSchema.String,
  name: EffectSchema.String,
  owner: runOnMacOwnerSchema,
  platform: optionalReadingUnknown(EffectSchema.Literals(Object.values(DEVICE_PLATFORM))),
  online: EffectSchema.Boolean,
});

export type DefaultMachine = typeof defaultMachineSchema.Type;

export const workspaceToolsAnswerSchema = EffectSchema.Struct({
  runOnMac: EffectSchema.optionalKey(runOnMacStandingSchema),
  machines: EffectSchema.optionalKey(EffectSchema.Array(defaultMachineSchema)),
});

export const defaultMachineRequestSchema = EffectSchema.Struct({
  machineId: EffectSchema.String,
});

export const taskMachinesAnswerSchema = EffectSchema.Struct({
  machines: EffectSchema.Array(
    EffectSchema.Struct({ ...defaultMachineSchema.fields, lets: EffectSchema.Boolean }),
  ),
});

export type TaskMachinesAnswer = typeof taskMachinesAnswerSchema.Type;

export type WorkspaceToolsAnswer = typeof workspaceToolsAnswerSchema.Type;
