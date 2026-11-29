// new-above.tsx -- a feed's scroll held on the entry the reader reads as entries land above it, and the one "N new" pill that counts what landed past the reader, above a feed's or below a log's, over SwiftUI's scroll position.

import { HStack, Image, Spacer, Button as SwiftUIButton, useNativeState } from "@expo/ui/swift-ui";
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
  padding,
  scrollPosition,
  tint,
} from "@expo/ui/swift-ui/modifiers";
import { landedAbove } from "@repo/features/new-above-model";
import { useCallback, useEffect, useRef, useState } from "react";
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
