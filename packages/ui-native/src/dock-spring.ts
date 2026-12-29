import { Animation } from "@expo/ui/swift-ui/modifiers";
import { useLayoutEffect, useRef, useState } from "react";
import { Animated } from "react-native";
import { useReduceMotion } from "./accessibility.js";

const RESPONSE = 0.38;

const DAMPING = 0.86;

const TURN = 2 * Math.PI;

export const DOCK_SPRING = Animation.spring({ response: RESPONSE, dampingFraction: DAMPING });

export const DOCK_RISE = { riseDuration: RESPONSE, riseBounce: 1 - DAMPING } as const;

const VIEW_SPRING = {
  mass: 1,
  stiffness: (TURN / RESPONSE) ** 2,
  damping: (2 * DAMPING * TURN) / RESPONSE,
};

export function useDockSpring(
  to: number,
  { native, onRest }: { readonly native: boolean; readonly onRest?: (() => void) | undefined },
): Animated.Value {
  const reduceMotion = useReduceMotion();
  const [value] = useState(() => new Animated.Value(to));
  const target = useRef(to);
  const rest = useRef(onRest);

  useLayoutEffect(() => {
    rest.current = onRest;
  });

  useLayoutEffect(() => {
    if (target.current === to) return;
    target.current = to;

    if (reduceMotion) {
      value.setValue(to);
      rest.current?.();

      return;
    }

    Animated.spring(value, { ...VIEW_SPRING, toValue: to, useNativeDriver: native }).start(
      ({ finished }) => {
        if (finished) rest.current?.();
      },
    );
  }, [to, value, native, reduceMotion]);

  return value;
}
