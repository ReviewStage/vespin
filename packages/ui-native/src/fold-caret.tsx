import { Button, Image } from "@expo/ui/swift-ui";
import * as SwiftModifiers from "@expo/ui/swift-ui/modifiers";
import {
  Animation,
  accessibilityLabel,
  accessibilityValue,
  animation,
  buttonStyle,
  frame,
  padding,
  rotationEffect,
  zIndex,
} from "@expo/ui/swift-ui/modifiers";
import { useReduceMotion, useScaledSize } from "./accessibility.js";
import { GLYPH, glyphImage } from "./glyph.js";
import { BUZZ, buzz } from "./haptics.js";
import { useColors } from "./tokens/colors.js";
import { MARK_SIZE, PRESS_SIZE } from "./tokens/space.js";

const FOLD_TURN = { OPEN: 0, FOLDED: -90 } as const;

export const FOLD_HEARD = { OPEN: "Expanded", SHUT: "Collapsed" } as const;

function useCaretLook(folded: boolean) {
  const colors = useColors();
  const reduceMotion = useReduceMotion();
  const size = useScaledSize(MARK_SIZE.FOLD);

  return {
    size,
    image: {
      ...glyphImage(GLYPH.UNFOLDED),
      size,
      color: colors.TEXT_MUTED,
    },
    turn: [
      rotationEffect(folded ? FOLD_TURN.FOLDED : FOLD_TURN.OPEN),
      ...(reduceMotion ? [] : [animation(Animation.default, folded)]),
    ],
  };
}

export function FoldCaret({ folded }: { readonly folded: boolean }) {
  const look = useCaretLook(folded);

  return <Image {...look.image} modifiers={look.turn} />;
}

export function FoldCaretButton({
  open,
  label,
  onToggle,
}: {
  readonly open: boolean;
  readonly label: string;
  readonly onToggle: () => void;
}) {
  const look = useCaretLook(!open);
  const target = Math.max(PRESS_SIZE, look.size);
  const reach = (target - look.size) / 2;

  return (
    <Button
      onPress={() => {
        buzz(BUZZ.SELECTION);
        onToggle();
      }}
      modifiers={[
        buttonStyle("borderless"),
        accessibilityLabel(label),
        accessibilityValue(open ? FOLD_HEARD.OPEN : FOLD_HEARD.SHUT),
        padding({ all: -reach }),
        zIndex(1),
      ]}
    >
      <Image
        {...look.image}
        modifiers={[
          ...look.turn,
          frame({ width: target, height: target }),
          SwiftModifiers.contentShape(SwiftModifiers.shapes.rectangle()),
        ]}
      />
    </Button>
  );
}
