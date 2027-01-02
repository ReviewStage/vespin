import type * as Modifiers from "@expo/ui/swift-ui/modifiers";

export const Text = "NativeText";

export const createModifier: typeof Modifiers.createModifier = (type, params) => ({
  $type: type,
  ...params,
});

export const createModifierWithEventListener: typeof Modifiers.createModifierWithEventListener = (
  type,
  eventListener,
  params,
) => ({ $type: type, ...params, eventListener });

export const scrollEdgeEffectStyle: typeof Modifiers.scrollEdgeEffectStyle = (style, edges) =>
  createModifier("scrollEdgeEffectStyle", { style, edges });
