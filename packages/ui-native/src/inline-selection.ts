import { Settings } from "react-native";

const INLINE_SELECTION = { DOUBLE: "double", HOLD: "hold" } as const;

const chosen: unknown = Settings.get("inlineSelection");

export const HOLD_SELECTS = chosen === INLINE_SELECTION.HOLD;

export const SELECTS_INLINE = HOLD_SELECTS || chosen === INLINE_SELECTION.DOUBLE;
