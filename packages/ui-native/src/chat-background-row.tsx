import { Image, VStack } from "@expo/ui/swift-ui";
import {
  accessibilityElement,
  accessibilityLabel,
  aspectRatio,
  clipped,
  frame,
  listRowBackground,
  listRowInsets,
  resizable,
} from "@expo/ui/swift-ui/modifiers";
import { replayPrivate } from "./replay-private.js";
import { useColors } from "./tokens/colors.js";
import { LAYOUT_SIZE } from "./tokens/space.js";

export function ChatBackgroundRow({
  label,
  file,
}: {
  readonly label: string;
  readonly file: string | undefined;
}) {
  const colors = useColors();

  const room = frame({
    minWidth: 0,
    maxWidth: Number.POSITIVE_INFINITY,
    minHeight: LAYOUT_SIZE.BACKGROUND_PREVIEW,
    maxHeight: LAYOUT_SIZE.BACKGROUND_PREVIEW,
  });

  return (
    <VStack
      modifiers={[
        room,
        listRowBackground(colors.WELL),
        listRowInsets({ leading: 0, trailing: 0, top: 0, bottom: 0 }),
        accessibilityElement("ignore"),
        accessibilityLabel(label),
      ]}
    >
      {file === undefined ? null : (
        <Image
          uiImage={file}
          modifiers={[
            replayPrivate(),
            resizable(),
            aspectRatio({ contentMode: "fill" }),
            room,
            clipped(),
          ]}
        />
      )}
    </VStack>
  );
}
