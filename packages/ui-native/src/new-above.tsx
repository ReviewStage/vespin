import {
  HStack,
  Image,
  type ScrollGeometry,
  type ScrollPhase,
  Button as SwiftUIButton,
} from "@expo/ui/swift-ui";
import * as SwiftModifiers from "@expo/ui/swift-ui/modifiers";
import {
  accessibilityHidden,
  accessibilityLabel,
  buttonStyle,
  controlSize,
  foregroundStyle,
  imageScale,
  lineLimit,
  type ModifierConfig,
  monospacedDigit,
  onScrollPhaseChange,
  padding,
  tint,
} from "@expo/ui/swift-ui/modifiers";
import {
  type HeldRows,
  type NewAboveCount,
  NO_NEW_ABOVE,
  newAboveCounted,
  rowsDrawn,
} from "@repo/features/new-above-model";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { BUTTON_LOOK, BUTTON_SIZE } from "./button.js";
import { font } from "./font.js";
import { GLYPH, glyphImage } from "./glyph.js";
import { BUZZ, buzz } from "./haptics.js";
import { useRollingCount } from "./rolling-count.js";
import { Text } from "./text.js";
import { useColors } from "./tokens/colors.js";
import { GLYPH_GAP, SPACE } from "./tokens/space.js";
import { TYPE_ROLE } from "./tokens/type.js";

const NO_KEYS: readonly string[] = [];

function newWords(count: number): string {
  return `${count} new`;
}

export const NEW_ITEMS_TOWARD = {
  UP: "up",
  DOWN: "down",
} as const;

export type NewItemsToward = (typeof NEW_ITEMS_TOWARD)[keyof typeof NEW_ITEMS_TOWARD];

function jumpLabel(count: number): string {
  return `Jump to ${count} new`;
}

export function NewItemsPill({
  toward,
  count,
  onShow,
}: {
  readonly toward: NewItemsToward;
  readonly count: number;
  readonly onShow: () => void;
}) {
  const colors = useColors();
  const rolling = useRollingCount(count);

  if (count === 0) return null;

  return (
    <SwiftUIButton
      onPress={() => {
        buzz(BUZZ.LIGHT);
        onShow();
      }}
      modifiers={[
        buttonStyle(BUTTON_LOOK.GLASS_PROMINENT),
        controlSize(BUTTON_SIZE.SMALL),
        SwiftModifiers.buttonBorderShape("capsule"),
        tint(colors.ATTENTION_FILL),
        foregroundStyle(colors.ON_ACCENT),
        ...(toward === NEW_ITEMS_TOWARD.DOWN ? [accessibilityLabel(jumpLabel(count))] : []),
      ]}
    >
      <HStack spacing={GLYPH_GAP.COMPACT}>
        <Image
          {...glyphImage(toward === NEW_ITEMS_TOWARD.UP ? GLYPH.NEW_ABOVE : GLYPH.JUMP_DOWN)}
          color={colors.ON_ACCENT}
          modifiers={[
            font({ textStyle: TYPE_ROLE.ROW_LINE, weight: "semibold" }),
            imageScale("small"),
            accessibilityHidden(),
          ]}
        />
        <Text
          modifiers={[
            font({ textStyle: TYPE_ROLE.ROW_LINE, weight: "semibold" }),
            foregroundStyle(colors.ON_ACCENT),
            monospacedDigit(),
            lineLimit(1),
            ...rolling,
          ]}
        >
          {newWords(count)}
        </Text>
      </HStack>
    </SwiftUIButton>
  );
}

export function NewAbovePill({ count, onShow }: Pick<ListNewAbove, "count" | "onShow">) {
  return (
    <HStack modifiers={[padding({ top: SPACE.S2 })]}>
      <NewItemsPill toward={NEW_ITEMS_TOWARD.UP} count={count} onShow={onShow} />
    </HStack>
  );
}

const LIST_AWAY = 40;

const RESTING = {
  IDLE: "idle",
  INTERACTING: "interacting",
} as const satisfies Record<string, ScrollPhase>;

export type ListNarrowing = readonly (string | boolean | undefined)[];

function sameNarrowing(a: ListNarrowing, b: ListNarrowing): boolean {
  return a.length === b.length && a.every((value, at) => value === b[at]);
}

export interface ListRest {
  readonly resting: () => boolean;
  readonly onRest: (heard: () => void) => () => void;
}

export const ALWAYS_RESTING: ListRest = {
  resting: () => true,
  onRest: () => () => undefined,
};

export interface ListMotion {
  readonly moving: () => boolean;
  readonly onMove: (heard: () => void) => () => void;
}

interface HeldRest {
  readonly rest: ListRest;
  readonly motion: ListMotion;
  readonly heard: (resting: boolean) => void;
  readonly still: () => void;
}

function heldRest(): HeldRest {
  const waiting = new Set<() => void>();
  const watching = new Set<() => void>();
  let resting = true;
  let moving = false;

  const moved = (now: boolean) => {
    if (moving === now) return;
    moving = now;
    [...watching].forEach((heard) => {
      heard();
    });
  };

  return {
    rest: {
      resting: () => resting,
      onRest: (heard) => {
        waiting.add(heard);

        return () => {
          waiting.delete(heard);
        };
      },
    },
    motion: {
      moving: () => moving,
      onMove: (heard) => {
        watching.add(heard);

        return () => {
          watching.delete(heard);
        };
      },
    },
    still: () => moved(false),
    heard: (now) => {
      const settled = now && !resting;
      resting = now;
      moved(!now);

      if (!settled) return;
      [...waiting].forEach((heard) => {
        heard();
      });
    },
  };
}

export interface ListNewAbove {
  readonly scroll: ModifierConfig;
  readonly count: number;
  readonly onShow: () => void;
  readonly drawn: number;
  readonly rest: ListRest;
  readonly motion: ListMotion;
}

export function useListNewAbove(
  keys: readonly string[] | undefined,
  narrowing: ListNarrowing,
  shown: readonly string[] | undefined,
  rising: readonly string[] = NO_KEYS,
): ListNewAbove {
  const [place, setPlace] = useState<{
    readonly away: boolean;
    readonly drags: number;
  }>({ away: false, drags: 0 });

  const { away } = place;
  const [count, setCount] = useState<NewAboveCount>(NO_NEW_ABOVE);
  const [drawn, setDrawn] = useState(0);
  const [held] = useState(heldRest);
  const before = useRef({ keys, narrowing });

  const scroll = useMemo(
    () =>
      onScrollPhaseChange((phase: ScrollPhase, at: ScrollGeometry) => {
        held.heard(phase === RESTING.IDLE);

        if (phase !== RESTING.IDLE && phase !== RESTING.INTERACTING) return;

        setPlace((was) => {
          const far =
            phase === RESTING.IDLE
              ? at.contentOffsetY + at.contentInsets.top > LIST_AWAY
              : was.away;

          const drags = phase === RESTING.INTERACTING ? was.drags + 1 : was.drags;

          return was.away === far && was.drags === drags ? was : { away: far, drags };
        });
      }),
    [held],
  );

  const [seen, setSeen] = useState<HeldRows | undefined>(undefined);
  const latest = useRef({ keys, narrowing, rising });

  useEffect(() => {
    latest.current = { keys, narrowing, rising };
  }, [keys, narrowing, rising]);

  const heldNow = (): HeldRows => ({
    keys: new Set(latest.current.keys),
    rising: new Set(latest.current.rising),
  });

  const { drags } = place;
  const leaving = useRef<HeldRows | undefined>(undefined);

  useEffect(() => {
    if (drags > 0 && !away) leaving.current = heldNow();
  }, [drags, away]);

  useEffect(() => {
    setSeen(away ? (leaving.current ?? heldNow()) : undefined);
    setCount(NO_NEW_ABOVE);
  }, [away]);

  useEffect(() => {
    const was = before.current;
    before.current = { keys, narrowing };

    if (!sameNarrowing(was.narrowing, narrowing)) {
      const anew = { keys: new Set(keys), rising: new Set(rising) };
      leaving.current = anew;
      setSeen((held) => (held === undefined ? held : anew));
      setCount(NO_NEW_ABOVE);

      return;
    }

    if (seen === undefined || keys === undefined) return;
    setCount((was) => newAboveCounted({ was, held: seen, keys, shown, rising }));
  }, [keys, narrowing, seen, shown, rising]);

  const onShow = useCallback(() => {
    setCount(NO_NEW_ABOVE);
    setPlace((was) => ({ ...was, away: false }));
    setDrawn((was) => was + 1);
    held.still();
  }, [held]);

  return {
    scroll,
    count: count.counted.size,
    onShow,
    drawn,
    rest: held.rest,
    motion: held.motion,
  };
}

export function useRowsHeldWhileMoving<Row>(
  latest: readonly Row[],
  narrowing: ListNarrowing,
  { motion, drawn: shown }: Pick<ListNewAbove, "motion" | "drawn">,
): readonly Row[] {
  const moving = useSyncExternalStore(motion.onMove, motion.moving);

  const [held, setHeld] = useState(() => ({ rows: latest, latest, moving, narrowing, shown }));

  if (
    held.latest === latest &&
    held.moving === moving &&
    held.narrowing === narrowing &&
    held.shown === shown
  ) {
    return held.rows;
  }

  const rows = rowsDrawn({
    drawn: held.rows,
    latest,
    moving,
    released: held.shown !== shown || !sameNarrowing(held.narrowing, narrowing),
  });

  setHeld({ rows, latest, moving, narrowing, shown });

  return rows;
}
