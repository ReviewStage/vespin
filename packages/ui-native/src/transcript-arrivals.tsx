import {
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Animated } from "react-native";
import { useReduceMotion } from "./accessibility.js";
import { useKept } from "./kept.js";
import { SPACE } from "./tokens/space.js";
import { arrivedSince, replyArrived } from "./transcript-arrivals-model.js";
import type { ChatThreadMark, TranscriptItem } from "./transcript-model.js";

const LIFT_SPRING = { toValue: 1, stiffness: 320, damping: 32, mass: 1, useNativeDriver: true };

const NUDGED_FROM = 0.5;

export type Lifts = ReadonlyMap<string, Animated.Value>;

interface Arrivals {
  readonly items: readonly TranscriptItem[];
  readonly lifts: Lifts;
  readonly fresh: readonly Animated.Value[];
  readonly count: number;
}

const NO_LIFTS: Lifts = new Map();

const NONE_FRESH: readonly Animated.Value[] = [];

export function useArrivals(
  items: readonly TranscriptItem[],
  follows: boolean,
): Pick<Arrivals, "lifts" | "count"> {
  const reduceMotion = useReduceMotion();
  const animates = follows && !reduceMotion;
  const [openedAt] = useState(Date.now);

  const built = useMemo(
    (): Arrivals => ({ items, lifts: NO_LIFTS, fresh: NONE_FRESH, count: 0 }),
    [items],
  );

  const keep = useCallback(
    (held: Arrivals, next: Arrivals): Arrivals => {
      if (held.items === next.items) return held;
      const { rows, grew } = arrivedSince(held.items, next.items, { openedAt, animates });

      if (!grew) return { ...held, items: next.items };
      const risen = rows.map(({ place }) => [place.row, new Animated.Value(0)] as const);

      return {
        items: next.items,
        lifts: risen.length === 0 ? held.lifts : new Map([...held.lifts, ...risen]),
        fresh: risen.map(([, lift]) => lift),
        count: held.count + 1,
      };
    },
    [animates, openedAt],
  );

  const { lifts, fresh, count } = useKept(built, keep);

  useEffect(() => {
    for (const lift of fresh) Animated.spring(lift, LIFT_SPRING).start();
  }, [fresh]);

  return { lifts, count };
}

export function useReplyLift(thread: ChatThreadMark): Animated.Value {
  const reduceMotion = useReduceMotion();
  const [openedAt] = useState(Date.now);
  const [lift] = useState(() => new Animated.Value(1));
  const { root, replies, repliedAt } = thread;
  const seen = useRef({ root, replies });
  const rising = useRef(false);

  useLayoutEffect(() => {
    const was = seen.current;
    seen.current = { root, replies };

    if (was.root !== root) {
      if (rising.current) {
        rising.current = false;
        lift.setValue(1);
      }

      return;
    }

    if (reduceMotion) return;

    if (!replyArrived(was.replies, { replies, repliedAt }, openedAt)) return;
    lift.setValue(was.replies === 0 ? 0 : NUDGED_FROM);
    rising.current = true;
    Animated.spring(lift, LIFT_SPRING).start(({ finished }) => {
      if (finished) rising.current = false;
    });
  }, [root, replies, repliedAt, openedAt, reduceMotion, lift]);

  return lift;
}

export function Lifted({
  lift,
  children,
}: {
  readonly lift: Animated.Value;
  readonly children: ReactNode;
}) {
  const [style] = useState(() => ({
    opacity: lift,
    transform: [
      { translateY: lift.interpolate({ inputRange: [0, 1], outputRange: [SPACE.S4, 0] }) },
    ],
  }));

  return <Animated.View style={style}>{children}</Animated.View>;
}
