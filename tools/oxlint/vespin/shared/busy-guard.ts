import { type Baseline, readBaseline } from "./baseline.ts";
import { UI_PACKAGE } from "./repository-path.ts";

export const BUSY_GUARD_RULE = "vespin/async-press-needs-busy";

export const BUSY_BUTTONS: ReadonlySet<string> = new Set([
  "Button",
  "IconButton",
  "SplitButton",
  "FoldingButton",
  "ProviderButton",
]);

export const PRESS_PROPS: ReadonlySet<string> = new Set(["onClick", "onPress"]);

export const BUSY_PROP = "busy";

export const ACT_CALLS: ReadonlySet<string> = new Set([
  "pressAct",
  "askAct",
  "askActResult",
  "press",
  "act",
  "updateSetting",
]);

export const PROMISE_CHAIN: ReadonlySet<string> = new Set(["then", "catch", "finally"]);

export const HANDLER_HOOKS: ReadonlySet<string> = new Set(["useCallback", "useEffectEvent"]);

const UI_MODULE = /^@repo\/ui(?:\/|$)/u;

export function isUiModule(specifier: string, file: string): boolean {
  return UI_MODULE.test(specifier) || (file.startsWith(UI_PACKAGE) && specifier.startsWith("."));
}

export const BUSY_BASELINE: Baseline = readBaseline("busy-baseline.json");
