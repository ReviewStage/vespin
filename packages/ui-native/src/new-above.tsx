// new-above.tsx -- a feed's scroll held on the entry the reader reads as entries land above it, and the one "N new" pill that counts what landed past the reader, above a feed's or below a log's, over SwiftUI's scroll position.

import {
  HStack,
  Image,
  type ScrollGeometry,
  type ScrollPhase,
  Spacer,
  Button as SwiftUIButton,
  useNativeState,
} from "@expo/ui/swift-ui";
import * as SwiftModifiers from "@expo/ui/swift-ui/modifiers";
import {
  accessibilityHidden,
  accessibilityLabel,
  buttonStyle,
  controlSize,
  font,
  foregroundStyle,
  frame,
  id,
  lineLimit,
  type ModifierConfig,
  monospacedDigit,
  onScrollPhaseChange,
  padding,
  scrollPosition,
  tint,
} from "@expo/ui/swift-ui/modifiers";
import { landedAbove } from "@repo/features/new-above-model";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useScaledSize } from "./accessibility.js";
import { BUTTON_LOOK, BUTTON_SIZE } from "./button.js";
import { GLYPH, glyphImage } from "./glyph.js";
import { Text } from "./text.js";
import { useColors } from "./tokens/colors.js";
import { GLYPH_GAP, MARK_SIZE, SPACE } from "./tokens/space.js";
import { TYPE_ROLE } from "./tokens/type.js";

/** Nothing counted. */
const NONE: ReadonlySet<string> = new Set();

/** What the pill says of `count` entries. */
function newWords(count: number): string {
  return `${count} new`;
}

/** The scroll target standing over a feed's first entry, which leads only while the very top of the feed is in view; no entry's key takes it. */
const TOP = "new-above-top";

/** What a feed's place keeping answers: the scroll's modifier, how many entries landed above the reader, and the way up to them. */
export interface NewAbove {
  readonly scroll: ModifierConfig;
  readonly count: number;
  readonly onShow: () => void;
}

/**
 * The point-high target a feed stands over its first entry, inside its
 * `scrollTargetLayout` stack, so its scroll position says when the reader
 * stands at the very top rather than partway down a tall first entry.
 */
export function NewAboveTop() {
  return <Spacer modifiers={[frame({ height: 1 }), id(TOP)]} />;
}

/**
 * Keeps the reader on the entry they read as `keys`, first to last, change.
 * SwiftUI's scroll position (`scroll`, on the feed's scroll, its stack
 * marked `scrollTargetLayout` and headed by `NewAboveTop`) holds the
 * leading entry by its identity as entries land above it, and says which
 * leads as the reader scrolls; each change of the keys counts what came to
 * stand above it (`@repo/features/new-above-model`). A reader at the very
 * top leads with `NewAboveTop`, which stays first, so an entry landing
 * there is seen at the top with nothing counted, and the count lets go once
 * they are back there. A turn of whether the keys are narrowed (`narrowing`,
 * as Unreads turned on or off) counts nothing and starts the count over.
 */
export function useNewAbove(keys: readonly string[], narrowing: boolean): NewAbove {
  const leading = useNativeState<string | null>(null);
  const [held, setHeld] = useState<string | null>(null);
  const before = useRef({ keys, narrowing });
  const [counted, setCounted] = useState(NONE);

  // The count lets go once the reader stands at the top again.
  useEffect(() => {
    if (held === null || held === TOP) setCounted(NONE);
  }, [held]);

  useEffect(() => {
    const was = before.current;
    before.current = { keys, narrowing };

    if (was.keys === keys && was.narrowing === narrowing) return;

    if (was.narrowing !== narrowing) {
      setCounted(NONE);

      return;
    }

    if (held !== null && held !== TOP)
      setCounted((count) => landedAbove(count, was.keys, keys, held));
  }, [keys, narrowing, held]);

  const onShow = useCallback(() => {
    setCounted(NONE);
    leading.value = TOP;
  }, [leading]);

  return {
    scroll: scrollPosition(leading, { anchor: "top", onChange: setHeld }),
    count: counted.size,
    onShow,
  };
}

/** Which way the pill points: up to a feed's entries landed above the reader, or down to a log's rows landed below them. */
export const NEW_ITEMS_TOWARD = {
  UP: "up",
  DOWN: "down",
} as const;

export type NewItemsToward = (typeof NEW_ITEMS_TOWARD)[keyof typeof NEW_ITEMS_TOWARD];

/** What the way down to a log's newest row is heard as once `count` rows landed, as Jump to latest is heard while none did. */
function jumpLabel(count: number): string {
  return `Jump to ${count} new`;
}

/**
 * The pill saying how many entries landed past the reader, "↑ 3 new" over
 * the top of a feed or "↓ 3 new" where a log's way back to its newest row
 * stands: one press, filled in the attention ink, so what came for the
 * reader stands out of what it floats over, a rounded rectangle rather than
 * a capsule, as the panel's pill (`@repo/ui`'s `NewItemsPill`); nothing while
 * none did. A press goes to them, and the count lets go once the reader
 * reaches them.
 */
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
        // Note that the feed's pill is heard as its words, "3 new", as it reads, and a log's as the way to its newest row it stands in place of.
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

/** The feed's "↑ N new" over the top of its scroll, as Slack's and Messages' pills stand over theirs. */
export function NewAbovePill({ count, onShow }: Omit<NewAbove, "scroll">) {
  return (
    <HStack modifiers={[padding({ top: SPACE.TIGHT })]}>
      <NewItemsPill toward={NEW_ITEMS_TOWARD.UP} count={count} onShow={onShow} />
    </HStack>
  );
}

/** How far past its top, in points, a list read from its top stands before the reader counts as away from it. */
const LIST_AWAY = 40;

/** The scroll phases a list stands at rest in: settled, or as a drag starts from where it rested. */
const RESTING = {
  IDLE: "idle",
  INTERACTING: "interacting",
} as const satisfies Record<string, ScrollPhase>;

/** What narrows a list's rows, such as the scope it shows and a search, whose change counts no row landed. */
export type ListNarrowing = readonly (string | boolean | undefined)[];

/** Whether two narrowings say the same, value by value. */
function sameNarrowing(a: ListNarrowing, b: ListNarrowing): boolean {
  return a.length === b.length && a.every((value, at) => value === b[at]);
}

/** What a list's place keeping answers (`useListNewAbove`): the list's modifier, how many rows landed above the reader, the way up to them, and the list's draw, which the way up moves on. */
export interface ListNewAbove {
  readonly scroll: ModifierConfig;
  readonly count: number;
  readonly onShow: () => void;
  readonly drawn: number;
}

/**
 * Counts the rows landing at the top of a list read from its top, by their
 * `keys`, first to last, while the reader stands scrolled down it, as a
 * page of runs or tasks lands its newest first. Where the reader stands is
 * read from the list's scroll phases (`scroll`), each drag's start and each
 * settling saying where it rested and the list opening at its top, so the
 * least resting offset seen is its top, a pull past it and its bounce never
 * read; a row counts where the list did not hold it as the reader left the
 * top, read from every row it holds (`keys`), so a fold opened lands none,
 * and only while the list draws it (`shown`), since a `List` says not which row the reader stands on, so
 * a row landing below them counts too, and the count lets go at the top, or
 * as what narrows the rows changes. Note that a `List` takes no
 * scroll of ours, so the way up draws the list anew (`drawn`), which stands
 * at its top; the rows stay where they stood as others land above them
 * through the list's own hold (`holdsPlace`), on iOS 27 only.
 */
export function useListNewAbove(
  keys: readonly string[] | undefined,
  narrowing: ListNarrowing,
  shown: readonly string[] | undefined,
): ListNewAbove {
  // The least offset the list stood at, its top, and whether the reader stands further from it than `LIST_AWAY`.
  // How many drags started, too, so the rows held as each starts are taken then, before its glide ends.
  const [place, setPlace] = useState<{
    readonly top: number | undefined;
    readonly away: boolean;
    readonly drags: number;
  }>({ top: undefined, away: false, drags: 0 });

  const { away } = place;
  const [counted, setCounted] = useState(NONE);
  const [drawn, setDrawn] = useState(0);
  const before = useRef({ keys, narrowing });

  const scroll = useMemo(
    () =>
      onScrollPhaseChange((phase: ScrollPhase, at: ScrollGeometry) => {
        // Note that only a resting offset says where the list stands: where it settles, or where a drag starts, never a pull past its top or the bounce back, which would lower the top it remembers for good.
        if (phase !== RESTING.IDLE && phase !== RESTING.INTERACTING) return;

        setPlace((was) => {
          const top = Math.min(was.top ?? at.contentOffsetY, at.contentOffsetY);
          const far = phase === RESTING.IDLE ? at.contentOffsetY - top > LIST_AWAY : was.away;
          const drags = phase === RESTING.INTERACTING ? was.drags + 1 : was.drags;

          return was.top === top && was.away === far && was.drags === drags
            ? was
            : { top, away: far, drags };
        });
      }),
    [],
  );

  // The rows the list held as the reader left its top, and none while they stand there, which lets the count go.
  const [seen, setSeen] = useState<ReadonlySet<string> | undefined>(undefined);
  const latest = useRef({ keys, narrowing });

  useEffect(() => {
    latest.current = { keys, narrowing };
  }, [keys, narrowing]);

  // Note that the rows held are taken as each drag starts from the top rather than once its glide settles, so a row landing during the glide away counts.
  const { drags } = place;
  const leaving = useRef<ReadonlySet<string> | undefined>(undefined);

  useEffect(() => {
    if (drags > 0 && !away) leaving.current = new Set(latest.current.keys);
  }, [drags, away]);

  useEffect(() => {
    setSeen(away ? (leaving.current ?? new Set(latest.current.keys)) : undefined);
    setCounted(NONE);
  }, [away]);

  // Note that a change of what narrows the rows takes the rows it shows as held anew, so it counts none of them.
  useEffect(() => {
    const was = before.current;
    before.current = { keys, narrowing };

    if (!sameNarrowing(was.narrowing, narrowing)) {
      // Note that the rows taken as a drag started are taken anew too, so a list still gliding as the search widens counts none of the rows it reveals.
      leaving.current = new Set(keys);
      setSeen((held) => (held === undefined ? held : new Set(keys)));
      setCounted(NONE);

      return;
    }

    if (seen === undefined || keys === undefined) return;
    // Note that a row counts once it landed and stands drawn: a fold opened shows rows that landed nowhere, and a row landing under a fold counts once the fold opens.
    const drawn = new Set(shown ?? keys);
    const listed = new Set(keys.filter((key) => drawn.has(key)));
    const landed = keys.filter((key) => !seen.has(key) && drawn.has(key));

    setCounted((count) => {
      const kept = [...count].filter((key) => listed.has(key));
      const added = landed.filter((key) => !count.has(key));

      return added.length === 0 && kept.length === count.size
        ? count
        : new Set([...kept, ...added]);
    });
  }, [keys, narrowing, seen, shown]);

  const onShow = useCallback(() => {
    setCounted(NONE);
    setPlace((was) => (was.away ? { ...was, away: false } : was));
    setDrawn((was) => was + 1);
  }, []);

  return { scroll, count: counted.size, onShow, drawn };
}
