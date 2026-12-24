import type { WireRecord } from "@repo/wire";
import { Schema } from "effect";

export const ROLLOUT = {
  DESKTOP_RENDERER_CLIENT: "desktop-renderer-client",
} as const;

type Rollout = (typeof ROLLOUT)[keyof typeof ROLLOUT];

export type Rollouts = Readonly<Record<Rollout, boolean>>;

export const NO_ROLLOUTS: Rollouts = {
  [ROLLOUT.DESKTOP_RENDERER_CLIENT]: false,
};

export function rolloutsFrom(value: WireRecord): Rollouts {
  return {
    [ROLLOUT.DESKTOP_RENDERER_CLIENT]: value[ROLLOUT.DESKTOP_RENDERER_CLIENT] === true,
  };
}

export const rolloutsAnswerSchema = Schema.Struct({
  rollouts: Schema.optionalKey(Schema.Record(Schema.String, Schema.Boolean)),
});
