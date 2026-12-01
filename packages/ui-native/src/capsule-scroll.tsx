// capsule-scroll.tsx -- a row of capsules scrolling sideways where it outruns its room, fading out softly at an end while more of it lies past, as the system's own scrolling rows of chips do.

import { HStack, Mask, Rectangle, ScrollView } from "@expo/ui/swift-ui";
import {
  foregroundStyle,
  frame,
  onGeometryChange,
  padding,
  useScrollGeometryChange,
} from "@expo/ui/swift-ui/modifiers";
import { type ReactNode, useState } from "react";
import { SPACE } from "./tokens/space.js";

/** How far the capsules fade out at an edge of the row they run on past, about one capsule's lead glyph and its gap. */
const CAPSULE_FADE = SPACE.EDGE * 2;

/** The mask's ink: shown where opaque, hidden where clear; only its alpha is read. */
const MASK_INK = { SHOWN: "black", HIDDEN: "clear" } as const;

/** How far short of an end the scroll may sit and still be at it, since its offsets are fractional. */
const SCROLL_END_SLACK = 1;

/** Which ends of the capsule row have more of it beyond them. */
type CapsuleOverflow = { readonly before: boolean; readonly after: boolean };

/** How far the capsules stand in from the scroll's own edges, inside it, so a capsule's rounded border and its glass's shadow are never cut by the scroll's clip. */
export type CapsuleInset = {
  readonly leading?: number | undefined;
  readonly trailing?: number | undefined;
  readonly vertical?: number | undefined;
};

/** One end's fade, from hidden at the row's edge to shown inward: `toward` names the edge it fades out at. */
function CapsuleFade({ toward }: { readonly toward: "leading" | "trailing" }) {
  const ends = [MASK_INK.SHOWN, MASK_INK.HIDDEN];

  return (
    <Rectangle
      modifiers={[
        frame({ width: CAPSULE_FADE }),
        foregroundStyle({
          type: "linearGradient",
          colors: toward === "trailing" ? ends : [...ends].reverse(),
          startPoint: { x: 0, y: 0.5 },
          endPoint: { x: 1, y: 0.5 },
        }),
      ]}
    />
  );
}

/**
 * Capsules standing in a row, scrolling sideways where they outrun the row,
 * and fading out softly at an end while more of them lies past it, as the
 * system's own scrolling rows of chips do, rather than cutting a word off
 * hard at the edge: the composer's capsules saying where a message runs, and
 * the row over an agent's composer (`DockChips`). Note that the fade is a
 * mask of the scroll view's own, which leaves the capsules' presses alone,
 * and that it is redrawn only as an end's state turns, never on each frame
 * of a scroll.
 */
export function CapsuleScroll({
  children,
  spacing,
  inset,
  onWhole,
}: {
  readonly children: ReactNode;
  /** How far apart the capsules stand. */
  readonly spacing: number;
  readonly inset: CapsuleInset;
  /** Told the capsules' whole width, without the inset, as it changes; none where nothing lays out by it. */
  readonly onWhole?: ((width: number) => void) | undefined;
}) {
  const [overflow, setOverflow] = useState<CapsuleOverflow>({ before: false, after: false });

  const geometry = useScrollGeometryChange((at) => {
    const before = at.contentOffsetX > SCROLL_END_SLACK;
    const after = at.contentOffsetX + at.containerWidth < at.contentWidth - SCROLL_END_SLACK;
    setOverflow((was) => (was.before === before && was.after === after ? was : { before, after }));
  });

  return (
    <Mask>
      <ScrollView
        axes="horizontal"
        showsIndicators={false}
        modifiers={geometry === null ? [] : [geometry]}
      >
        {/* Note that the capsules inside a sideways scroll stand at their whole width, so it is measured here, before the padding that keeps them clear of the fade and the scroll's clip. */}
        <HStack
          spacing={spacing}
          modifiers={[
            ...(onWhole === undefined ? [] : [onGeometryChange(({ width }) => onWhole(width))]),
            padding({
              leading: inset.leading ?? 0,
              trailing: inset.trailing ?? 0,
              vertical: inset.vertical ?? 0,
            }),
          ]}
        >
          {children}
        </HStack>
      </ScrollView>
      <Mask.Content>
        <HStack spacing={0}>
          {overflow.before ? <CapsuleFade toward="leading" /> : null}
          <Rectangle modifiers={[foregroundStyle(MASK_INK.SHOWN)]} />
          {overflow.after ? <CapsuleFade toward="trailing" /> : null}
        </HStack>
      </Mask.Content>
    </Mask>
  );
}
