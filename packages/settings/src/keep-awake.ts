import type { UnparsedWireValue } from "@repo/wire";
import { Schema } from "effect";

export const KEEP_AWAKE = {
  NEVER: "never",
  WORKING: "working",
  PLUGGED_IN: "pluggedIn",
} as const;

export type KeepAwake = (typeof KEEP_AWAKE)[keyof typeof KEEP_AWAKE];

export const KEEP_AWAKE_LIST: readonly KeepAwake[] = Object.values(KEEP_AWAKE);

export const KEEP_AWAKE_DEFAULT: KeepAwake = KEEP_AWAKE.WORKING;

export const KEEP_AWAKE_LABEL = "Keep this Mac awake while agents are running";

export const KEEP_AWAKE_OPTION_LABEL = {
  [KEEP_AWAKE.NEVER]: "Never",
  [KEEP_AWAKE.WORKING]: "While agents work",
  [KEEP_AWAKE.PLUGGED_IN]: "While plugged in",
} as const satisfies Record<KeepAwake, string>;

const readsKeepAwake = Schema.is(Schema.Literals(KEEP_AWAKE_LIST));

export function isKeepAwake(value: UnparsedWireValue): value is KeepAwake {
  return readsKeepAwake(value);
}
