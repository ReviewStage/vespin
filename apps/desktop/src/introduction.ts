import type { MarkTarget } from "@repo/ui/daybreak";

export const INTRODUCTION = {
  PREPARE: "introduction:prepare",
  TARGET: "introduction:target",
  FADE: "introduction:fade",
} as const;

export interface IntroductionBridge {
  start: (play: (target: MarkTarget) => void) => void;
  fade: (opacity: number) => void;
}
