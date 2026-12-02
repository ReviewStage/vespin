// fading-scroll.tsx -- a row that scrolls sideways where it outruns its width, fading out softly at an end while more of it lies past that end, as the system's own scrolling rows of chips do.

import { HStack, Mask, Rectangle, ScrollView } from "@expo/ui/swift-ui";
import { foregroundStyle, frame, useScrollGeometryChange } from "@expo/ui/swift-ui/modifiers";
import { type ComponentProps, type ReactNode, useState } from "react";
import { SPACE } from "./tokens/space.js";

/** How far the row fades out at an edge it runs on past, about one chip's lead glyph and its gap. */
const EDGE_FADE = SPACE.EDGE * 2;

/** The mask's ink: shown where opaque, hidden where clear; only its alpha is read. */
const MASK_INK = { SHOWN: "black", HIDDEN: "clear" } as const;

/** How far short of an end the scroll may sit and still be at it, since its offsets are fractional. */
const SCROLL_END_SLACK = 1;

/** Which ends of the row have more of it beyond them. */
type RowOverflow = { readonly before: boolean; readonly after: boolean };

/** One end's fade, from hidden at the row's edge to shown inward: `toward` names the edge it fades out at. */
function EdgeFade({ toward }: { readonly toward: "leading" | "trailing" }) {
  const ends = [MASK_INK.SHOWN, MASK_INK.HIDDEN];

  return (
    <Rectangle
      modifiers={[
        frame({ width: EDGE_FADE }),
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
 * A row of chips or capsules that scrolls sideways where it outruns its
 * width, and fades out softly at an end while more of it lies past it,
 * rather than cutting a word off hard at the edge, as the composer's
 * capsules and Search's scopes stand. Note that the fade is a mask of the
 * scroll view's own, which leaves the chips' presses alone, and that it is
 * redrawn only as an end's state turns, never on each frame of a scroll.
 */
export function FadingScroll({
  modifiers = [],
  children,
}: {
  /** The scroll view's own modifiers, such as its label or the place it scrolls to. */
  readonly modifiers?: ComponentProps<typeof ScrollView>["modifiers"];
  readonly children: ReactNode;
}) {
  const [overflow, setOverflow] = useState<RowOverflow>({ before: false, after: false });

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
        modifiers={[...(modifiers ?? []), ...(geometry === null ? [] : [geometry])]}
      >
        {children}
      </ScrollView>
      <Mask.Content>
        <HStack spacing={0}>
          {overflow.before ? <EdgeFade toward="leading" /> : null}
          <Rectangle modifiers={[foregroundStyle(MASK_INK.SHOWN)]} />
          {overflow.after ? <EdgeFade toward="trailing" /> : null}
        </HStack>
      </Mask.Content>
    </Mask>
  );
}
