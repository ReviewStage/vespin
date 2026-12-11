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
  font,
  foregroundStyle,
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
} from "@repo/features/new-above-model";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useScaledSize } from "./accessibility.js";
import { BUTTON_LOOK, BUTTON_SIZE } from "./button.js";
import { GLYPH, glyphImage } from "./glyph.js";
import { Text } from "./text.js";
import { useColors } from "./tokens/colors.js";
import { GLYPH_GAP, MARK_SIZE, SPACE } from "./tokens/space.js";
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
  const glyph = useScaledSize(MARK_SIZE.GLYPH);

  if (count === 0) return null;

  return (
    <SwiftUIButton
      onPress={onShow}
      modifiers={[
        buttonStyle(BUTTON_LOOK.PROMINENT),
        controlSize(BUTTON_SIZE.SMALL),
        SwiftModifiers.buttonBorderShape("roundedRectangle"),
        tint(colors.ATTENTION_FILL),
        ...(toward === NEW_ITEMS_TOWARD.DOWN ? [accessibilityLabel(jumpLabel(count))] : []),
      ]}
    >
      <HStack spacing={GLYPH_GAP.REGULAR}>
        <Image
          {...glyphImage(toward === NEW_ITEMS_TOWARD.UP ? GLYPH.NEW_ABOVE : GLYPH.JUMP_DOWN)}
          size={glyph}
          color={colors.ON_ACCENT}
          modifiers={[accessibilityHidden()]}
        />
        <Text
          modifiers={[
            font({ textStyle: TYPE_ROLE.ROW_LINE, weight: "medium" }),
            foregroundStyle(colors.ON_ACCENT),
            monospacedDigit(),
            lineLimit(1),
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
    <HStack modifiers={[padding({ top: SPACE.S1 })]}>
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

interface HeldRest {
  readonly rest: ListRest;
  readonly heard: (resting: boolean) => void;
}

function heldRest(): HeldRest {
  const waiting = new Set<() => void>();
  let resting = true;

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
    heard: (now) => {
      const settled = now && !resting;
      resting = now;

      if (!settled) return;
      [...waiting].forEach((heard) => {
        heard();
      });
    },
  };
}

interface HeldRowKeys {
  readonly keys: readonly string[] | undefined;
  readonly rising: readonly string[];
}

function heldRowsOf(rows: HeldRowKeys): HeldRows {
  return { keys: new Set(rows.keys), rising: new Set(rows.rising) };
}

interface DragMarks {
  away: boolean;
  rows: HeldRowKeys;
  leaving: HeldRows | undefined;
}

function dragMarks(): DragMarks {
  return { away: false, rows: { keys: undefined, rising: NO_KEYS }, leaving: undefined };
}

export interface ListNewAbove {
  readonly scroll: ModifierConfig;
  readonly count: number;
  readonly onShow: () => void;
  readonly drawn: number;
  readonly rest: ListRest;
}

export function useListNewAbove(
  keys: readonly string[] | undefined,
  narrowing: ListNarrowing,
  shown: readonly string[] | undefined,
  rising: readonly string[] = NO_KEYS,
): ListNewAbove {
  const [away, setAway] = useState(false);
  const [count, setCount] = useState<NewAboveCount>(NO_NEW_ABOVE);
  const [drawn, setDrawn] = useState(0);
  const [held] = useState(heldRest);
  const before = useRef({ keys, narrowing });
  const [marks] = useState(dragMarks);

  useEffect(() => {
    marks.rows = { keys, rising };
  }, [marks, keys, rising]);

  useEffect(() => {
    marks.away = away;
  }, [marks, away]);

  const scroll = useMemo(
    () =>
      onScrollPhaseChange((phase: ScrollPhase, at: ScrollGeometry) => {
        held.heard(phase === RESTING.IDLE);

        if (phase === RESTING.INTERACTING && !marks.away) marks.leaving = heldRowsOf(marks.rows);

        if (phase !== RESTING.IDLE) return;

        setAway(at.contentOffsetY + at.contentInsets.top > LIST_AWAY);
      }),
    [held, marks],
  );

  const [seen, setSeen] = useState<HeldRows | undefined>(undefined);

  useEffect(() => {
    setSeen(away ? (marks.leaving ?? heldRowsOf(marks.rows)) : undefined);
    setCount(NO_NEW_ABOVE);
  }, [marks, away]);

  useEffect(() => {
    const was = before.current;
    before.current = { keys, narrowing };

    if (!sameNarrowing(was.narrowing, narrowing)) {
      const anew = { keys: new Set(keys), rising: new Set(rising) };
      marks.leaving = anew;
      setSeen((held) => (held === undefined ? held : anew));
      setCount(NO_NEW_ABOVE);

      return;
    }

    if (seen === undefined || keys === undefined) return;
    setCount((was) => newAboveCounted({ was, held: seen, keys, shown, rising }));
  }, [marks, keys, narrowing, seen, shown, rising]);

  const onShow = useCallback(() => {
    setCount(NO_NEW_ABOVE);
    setAway(false);
    setDrawn((was) => was + 1);
  }, []);

  return { scroll, count: count.counted.size, onShow, drawn, rest: held.rest };
}
