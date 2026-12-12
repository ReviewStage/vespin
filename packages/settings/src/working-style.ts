import type { UnparsedWireValue } from "@repo/wire";
import { Schema } from "effect";

export const WORKING_STYLE = {
  CHECK_WITH_ME: "check-with-me",
  BALANCED: "balanced",
  AUTONOMOUS: "autonomous",
} as const;

export type WorkingStyle = (typeof WORKING_STYLE)[keyof typeof WORKING_STYLE];

export const WORKING_STYLE_LIST: readonly WorkingStyle[] = [
  WORKING_STYLE.CHECK_WITH_ME,
  WORKING_STYLE.BALANCED,
  WORKING_STYLE.AUTONOMOUS,
];

export const WORKING_STYLE_DEFAULT = WORKING_STYLE.CHECK_WITH_ME;

export const WORKING_STYLE_DETAIL = "How much Managers decide and merge on their own.";

export const WORKING_STYLE_LABEL = {
  [WORKING_STYLE.CHECK_WITH_ME]: "Check with me",
  [WORKING_STYLE.BALANCED]: "Balanced",
  [WORKING_STYLE.AUTONOMOUS]: "Autonomous",
} as const satisfies Record<WorkingStyle, string>;

export const WORKING_STYLE_HINT = {
  [WORKING_STYLE.CHECK_WITH_ME]: "Every pull request waits for your approval",
  [WORKING_STYLE.BALANCED]: "Background changes merge on green; visible ones wait for you",
  [WORKING_STYLE.AUTONOMOUS]: "Merges on green, including small visible fixes",
} as const satisfies Record<WorkingStyle, string>;

const readsWorkingStyle = Schema.is(Schema.Literals(WORKING_STYLE_LIST));

export function isWorkingStyle(value: UnparsedWireValue): value is WorkingStyle {
  return readsWorkingStyle(value);
}

export function workingStyleFrom(value: UnparsedWireValue): WorkingStyle {
  return isWorkingStyle(value) ? value : WORKING_STYLE_DEFAULT;
}

export function isWorkingStyleLoosening(from: WorkingStyle, to: WorkingStyle): boolean {
  return WORKING_STYLE_LIST.indexOf(to) > WORKING_STYLE_LIST.indexOf(from);
}
