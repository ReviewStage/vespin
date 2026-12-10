import { HStack, Mask, Rectangle, ScrollView } from "@expo/ui/swift-ui";
import { foregroundStyle, frame, useScrollGeometryChange } from "@expo/ui/swift-ui/modifiers";
import { type ComponentProps, type ReactNode, useState } from "react";
import { SPACE } from "./tokens/space.js";

const EDGE_FADE = SPACE.S8;

const MASK_INK = { SHOWN: "black", HIDDEN: "clear" } as const;

const SCROLL_END_SLACK = 1;

type RowOverflow = { readonly before: boolean; readonly after: boolean };

type FadeInset = { readonly leading: number; readonly trailing: number };

const NO_INSET: FadeInset = { leading: 0, trailing: 0 };

function MaskGap({ width }: { readonly width: number }) {
  if (width === 0) return null;

  return <Rectangle modifiers={[frame({ width }), foregroundStyle(MASK_INK.HIDDEN)]} />;
}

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

export function FadingScroll({
  modifiers = [],
  inset = NO_INSET,
  children,
}: {
  readonly modifiers?: ComponentProps<typeof ScrollView>["modifiers"];
  readonly inset?: FadeInset | undefined;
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
          {overflow.before ? (
            <>
              <MaskGap width={inset.leading} />
              <EdgeFade toward="leading" />
            </>
          ) : null}
          <Rectangle modifiers={[foregroundStyle(MASK_INK.SHOWN)]} />
          {overflow.after ? (
            <>
              <EdgeFade toward="trailing" />
              <MaskGap width={inset.trailing} />
            </>
          ) : null}
        </HStack>
      </Mask.Content>
    </Mask>
  );
}
