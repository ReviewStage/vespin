// new-above.tsx -- a feed's scroll held on the entry the reader reads as entries land above it, and the "↑ N new" pill that counts them, over SwiftUI's scroll position.

import { HStack, Image, Spacer, Button as SwiftUIButton, useNativeState } from "@expo/ui/swift-ui";
import * as SwiftModifiers from "@expo/ui/swift-ui/modifiers";
import {
  accessibilityLabel,
  buttonStyle,
  controlSize,
  frame,
  id,
  type ModifierConfig,
  padding,
  scrollPosition,
} from "@expo/ui/swift-ui/modifiers";
import { landedAbove } from "@repo/features/new-above-model";
import { useCallback, useEffect, useRef, useState } from "react";
import { BUTTON_LOOK, BUTTON_SIZE, Button } from "./button.js";
import { GLYPH, glyphImage } from "./glyph.js";
import { useColors } from "./tokens/colors.js";
import { MARK_SIZE, SPACE } from "./tokens/space.js";

/** Nothing counted. */
const NONE: ReadonlySet<string> = new Set();

const DISMISS_LABEL = "Dismiss";

/** What the pill says of `count` entries. */
function newWords(count: number): string {
  return `${count} new`;
}

/** The scroll target standing over a feed's first entry, which leads only while the very top of the feed is in view; no entry's key takes it. */
const TOP = "new-above-top";

/** What a feed's place keeping answers: the scroll's modifier, how many entries landed above the reader, the way up to them, and the way to let the count go. */
export interface NewAbove {
  readonly scroll: ModifierConfig;
  readonly count: number;
  readonly onShow: () => void;
  readonly onDismiss: () => void;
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

  const onDismiss = useCallback(() => setCounted(NONE), []);

  return {
    scroll: scrollPosition(leading, { anchor: "top", onChange: setHeld }),
    count: counted.size,
    onShow,
    onDismiss,
  };
}

/**
 * The pill saying how many entries landed above the reader, "↑ 3 new", in
 * the system's glass, which goes up to them, with × beside it letting the
 * count go; nothing while none did. It stands over the top of the feed's
 * scroll, as Slack's and Messages' pills stand over theirs.
 */
export function NewAbovePill({ count, onShow, onDismiss }: Omit<NewAbove, "scroll">) {
  const colors = useColors();

  if (count === 0) return null;

  return (
    <HStack spacing={SPACE.TIGHT} modifiers={[padding({ top: SPACE.TIGHT })]}>
      <Button
        label={newWords(count)}
        symbol={GLYPH.NEW_ABOVE}
        look={BUTTON_LOOK.GLASS}
        size={BUTTON_SIZE.SMALL}
        onPress={onShow}
      />
      <SwiftUIButton
        onPress={onDismiss}
        modifiers={[
          buttonStyle(BUTTON_LOOK.GLASS),
          controlSize(BUTTON_SIZE.SMALL),
          SwiftModifiers.buttonBorderShape("circle"),
          accessibilityLabel(DISMISS_LABEL),
        ]}
      >
        <Image {...glyphImage(GLYPH.CLOSE)} size={MARK_SIZE.GLYPH} color={colors.TEXT} />
      </SwiftUIButton>
    </HStack>
  );
}
