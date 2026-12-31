import { Circle, HStack, Image, RoundedRectangle, Spacer, VStack, ZStack } from "@expo/ui/swift-ui";
import {
  accessibilityElement,
  accessibilityLabel,
  aspectRatio,
  clipped,
  foregroundStyle,
  frame,
  listRowBackground,
  listRowInsets,
  opacity,
  padding,
  resizable,
} from "@expo/ui/swift-ui/modifiers";
import { replayPrivate } from "./replay-private.js";
import { useColors } from "./tokens/colors.js";
import { LAYOUT_SIZE, RADIUS, SPACE } from "./tokens/space.js";

const PREVIEW = LAYOUT_SIZE.BACKGROUND_PREVIEW;

const FAINT = { FACE: 0.6, NAME: 0.8, WORDS: 0.5, FIELD: 0.7 } as const;

function Line({ width, faint }: { readonly width: number; readonly faint: number }) {
  const { TEXT } = useColors();

  return (
    <RoundedRectangle
      cornerRadius={SPACE.S1}
      modifiers={[foregroundStyle(TEXT), opacity(faint), frame({ width, height: SPACE.S2 })]}
    />
  );
}

function Message({ width }: { readonly width: number }) {
  const { TEXT } = useColors();

  return (
    <HStack alignment="top" spacing={SPACE.S3}>
      <Circle
        modifiers={[
          foregroundStyle(TEXT),
          opacity(FAINT.FACE),
          frame({ width: SPACE.S8, height: SPACE.S8 }),
        ]}
      />
      <VStack alignment="leading" spacing={SPACE.S2} modifiers={[padding({ top: SPACE.S1 })]}>
        <Line width={PREVIEW.NAME} faint={FAINT.NAME} />
        <Line width={width} faint={FAINT.WORDS} />
      </VStack>
      <Spacer />
    </HStack>
  );
}

function ChatInMiniature() {
  const { GROUND } = useColors();

  return (
    <VStack alignment="leading" spacing={SPACE.S4} modifiers={[padding({ all: SPACE.S4 })]}>
      <Message width={PREVIEW.LINE} />
      <Message width={PREVIEW.SHORT_LINE} />
      <Spacer />
      <RoundedRectangle
        cornerRadius={RADIUS.L}
        modifiers={[foregroundStyle(GROUND), opacity(FAINT.FIELD), frame({ height: SPACE.S8 })]}
      />
    </VStack>
  );
}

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
    minHeight: PREVIEW.HEIGHT,
    maxHeight: PREVIEW.HEIGHT,
  });

  return (
    <ZStack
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
      <ChatInMiniature />
    </ZStack>
  );
}
