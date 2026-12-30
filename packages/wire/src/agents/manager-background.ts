import { Schema as EffectSchema } from "effect";
import { itemKind } from "../lenient-read.js";

export const MANAGER_BACKGROUND_KIND = {
  WASH: "wash",
  AURORA: "aurora",
} as const;

export const managerBackgroundSchema = EffectSchema.Struct({
  kind: itemKind(EffectSchema.Literals(Object.values(MANAGER_BACKGROUND_KIND))),
});

export type ManagerBackground = typeof managerBackgroundSchema.Type;
