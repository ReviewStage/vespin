import type { WireRecord } from "@repo/wire";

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
