import { Schema as EffectSchema } from "effect";
import { actProcedure, exactInput } from "./base.js";
import { MAC_RESOURCES_ACT_KIND } from "./kinds.js";

export const MAC_PROCESS_KIND = {
  MAIN: "main",
  RENDERER: "renderer",
  GPU: "gpu",
  UTILITY: "utility",
  HOST: "host",
  CHILD: "child",
  COMMAND: "command",
} as const;

export type MacProcessKind = (typeof MAC_PROCESS_KIND)[keyof typeof MAC_PROCESS_KIND];

const pidSchema = EffectSchema.Int.check(EffectSchema.isGreaterThan(0));

const macProcessSchema = EffectSchema.Struct({
  pid: pidSchema,
  parent: EffectSchema.optionalKey(pidSchema),
  ppid: EffectSchema.Int.check(EffectSchema.isGreaterThanOrEqualTo(0)),
  command: EffectSchema.String,
  kind: EffectSchema.Literals(Object.values(MAC_PROCESS_KIND)),
  name: EffectSchema.String,
  cpu: EffectSchema.Number.check(EffectSchema.isGreaterThanOrEqualTo(0)),
  memory: EffectSchema.Number.check(EffectSchema.isGreaterThanOrEqualTo(0)),
});

export type MacProcess = typeof macProcessSchema.Type;

const macResourcesSchema = EffectSchema.Struct({
  processes: EffectSchema.Array(macProcessSchema),
});

export type MacResources = typeof macResourcesSchema.Type;

export const macResourcesActsContract = {
  [MAC_RESOURCES_ACT_KIND.MAC_RESOURCES_READ]: actProcedure("Could not read this Mac’s processes.")
    .input(exactInput(EffectSchema.Undefined))
    .output(macResourcesSchema),
};
