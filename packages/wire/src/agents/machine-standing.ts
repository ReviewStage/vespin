import { Schema as EffectSchema } from "effect";

export const MACHINE_COMMAND_MODE = {
  NEVER: "never",
  ASK: "ask",
  ALWAYS: "always",
} as const;

export type MachineCommandMode = (typeof MACHINE_COMMAND_MODE)[keyof typeof MACHINE_COMMAND_MODE];

export const MACHINE_COMMAND_MODE_LIST: readonly MachineCommandMode[] =
  Object.values(MACHINE_COMMAND_MODE);

export const machineCommandModeSchema = EffectSchema.Literals(MACHINE_COMMAND_MODE_LIST);

export const MACHINE_USAGE_BOUNDS = { MIN_PERCENT: 0, MAX_PERCENT: 100 } as const;

const usagePercent = EffectSchema.Int.check(
  EffectSchema.isBetween({
    minimum: MACHINE_USAGE_BOUNDS.MIN_PERCENT,
    maximum: MACHINE_USAGE_BOUNDS.MAX_PERCENT,
  }),
);

export const machineUsageSchema = EffectSchema.Struct({
  cpu: usagePercent,
  memory: usagePercent,
});

export type MachineUsage = typeof machineUsageSchema.Type;
