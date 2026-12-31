import { HStack, Popover, Button as SwiftUIButton } from "@expo/ui/swift-ui";
import {
  accessibilityAddTraits,
  accessibilityLabel,
  buttonStyle,
  padding,
} from "@expo/ui/swift-ui/modifiers";
import type { EmojiVariant } from "@repo/features/emoji-model";
import { type ReactElement, useState } from "react";
import { SPACE } from "./tokens/space.js";

export function SkinTonePopover({
  variants,
  worn,
  trigger,
  mark,
  onChoose,
}: {
  readonly variants: readonly EmojiVariant[];
  readonly worn: string | undefined;
  readonly trigger: (open: () => void) => ReactElement;
  readonly mark: (emoji: string, picked: boolean) => ReactElement;
  readonly onChoose: (variant: EmojiVariant) => void;
}) {
  const [choosing, setChoosing] = useState(false);

  return (
    <Popover isPresented={choosing} onIsPresentedChange={setChoosing}>
      <Popover.Trigger>{trigger(() => setChoosing(true))}</Popover.Trigger>
      <Popover.Content>
        {choosing ? (
          <HStack spacing={0} modifiers={[padding({ all: SPACE.S2 })]}>
            {variants.map((one) => {
              const picked = one.emoji === worn;

              return (
                <SwiftUIButton
                  key={one.emoji}
                  onPress={() => {
                    setChoosing(false);
                    onChoose(one);
                  }}
                  modifiers={[
                    buttonStyle("plain"),
                    accessibilityLabel(one.name),
                    ...(picked ? [accessibilityAddTraits(["isSelected"])] : []),
                  ]}
                >
                  {mark(one.emoji, picked)}
                </SwiftUIButton>
              );
            })}
          </HStack>
        ) : null}
      </Popover.Content>
    </Popover>
  );
}
