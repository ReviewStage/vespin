import { PRODUCT_NAME } from "@repo/features/product-name";
import type { UnparsedWireValue } from "@repo/wire";
import { Schema } from "effect";

export const SOUND_WHEN = {
  OFF: "off",
  BACKGROUND: "background",
  ALWAYS: "always",
} as const;

export type SoundWhen = (typeof SOUND_WHEN)[keyof typeof SOUND_WHEN];

export const SOUND_WHEN_LIST: readonly SoundWhen[] = Object.values(SOUND_WHEN);

export const SOUND_WHEN_LABEL = {
  [SOUND_WHEN.OFF]: "Off",
  [SOUND_WHEN.BACKGROUND]: `When ${PRODUCT_NAME} is in the background`,
  [SOUND_WHEN.ALWAYS]: "Always",
} as const satisfies Record<SoundWhen, string>;

const readsSoundWhen = Schema.is(Schema.Literals(SOUND_WHEN_LIST));

export function isSoundWhen(value: UnparsedWireValue): value is SoundWhen {
  return readsSoundWhen(value);
}
