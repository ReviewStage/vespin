import {
  Animation,
  animation,
  contentTransition,
  type ModifierConfig,
} from "@expo/ui/swift-ui/modifiers";
import { useReduceMotion } from "./accessibility.js";

export function useRollingCount(value: number): readonly ModifierConfig[] {
  const reduceMotion = useReduceMotion();

  return reduceMotion
    ? []
    : [contentTransition("numericText"), animation(Animation.default, value)];
}
