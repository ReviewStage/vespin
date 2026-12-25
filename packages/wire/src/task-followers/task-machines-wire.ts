import { Schema as EffectSchema } from "effect";
import { DEVICE_PLATFORM } from "../agents/device.js";
import { optionalReadingUnknown } from "../lenient-read.js";

export const runOnMacOwnerSchema = EffectSchema.Struct({
  userId: EffectSchema.String,
  name: EffectSchema.String,
});

export const defaultMachineSchema = EffectSchema.Struct({
  id: EffectSchema.String,
  name: EffectSchema.String,
  owner: runOnMacOwnerSchema,
  platform: optionalReadingUnknown(EffectSchema.Literals(Object.values(DEVICE_PLATFORM))),
  online: EffectSchema.Boolean,
});

export type DefaultMachine = typeof defaultMachineSchema.Type;

export const taskMachinesAnswerSchema = EffectSchema.Struct({
  machines: EffectSchema.Array(
    EffectSchema.Struct({ ...defaultMachineSchema.fields, lets: EffectSchema.Boolean }),
  ),
});

export type TaskMachinesAnswer = typeof taskMachinesAnswerSchema.Type;
