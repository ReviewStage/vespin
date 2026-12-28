import {
  BottomSheet,
  Group,
  Host,
  HStack,
  Spacer,
  Button as SwiftUIButton,
  VStack,
} from "@expo/ui/swift-ui";
import * as SwiftModifiers from "@expo/ui/swift-ui/modifiers";
import {
  accessibilityLabel,
  buttonStyle,
  foregroundStyle,
  frame,
  padding,
  presentationBackground,
  presentationDetents,
  presentationDragIndicator,
  textSelection,
} from "@expo/ui/swift-ui/modifiers";
import { RAW_TEXT_WORDS, type RawBlock } from "@repo/features/raw-text";
import { useState } from "react";
import { copyLabel, useCopiedMark } from "./copy-press.js";
import { font } from "./font.js";
import { GLYPH } from "./glyph.js";
import { GlyphImage } from "./glyph-label.js";
import { useCopyWords } from "./held-menu.js";
import { ProblemLine } from "./problem-line.js";
import { replayPrivate } from "./replay-private.js";
import { SCROLL_BAR, Scroll } from "./scroll.js";
import { Text } from "./text.js";
import { useColors } from "./tokens/colors.js";
import { PRESS_SIZE, SPACE, SPACE_OFF_GRID } from "./tokens/space.js";
import { TYPE_ROLE } from "./tokens/type.js";

export interface RawTextLook {
  readonly blocks: readonly RawBlock[];
  readonly problem: string | undefined;
}

interface RawTextSheetProps {
  readonly look: RawTextLook | undefined;
  readonly onDismiss: () => void;
}

function CopyBlock({ block }: { readonly block: RawBlock }) {
  const colors = useColors(true);
  const copyWords = useCopyWords();
  const { copied, onCopied } = useCopiedMark();

  if (copyWords === undefined) return null;

  return (
    <SwiftUIButton
      onPress={() => copyWords(block.text, onCopied)}
      modifiers={[buttonStyle("plain"), accessibilityLabel(copyLabel(block.title, copied))]}
    >
      <HStack
        modifiers={[
          frame({ minWidth: PRESS_SIZE, minHeight: PRESS_SIZE, alignment: "trailing" }),
          SwiftModifiers.contentShape(SwiftModifiers.shapes.rectangle()),
        ]}
      >
        <GlyphImage
          glyph={copied ? GLYPH.CHECK : GLYPH.COPY}
          color={copied ? colors.COMPLETE : colors.TEXT_MUTED}
        />
      </HStack>
    </SwiftUIButton>
  );
}

function RawTextBlock({ block }: { readonly block: RawBlock }) {
  const colors = useColors(true);

  return (
    <VStack alignment="leading" spacing={SPACE.S1}>
      <HStack>
        <Text
          modifiers={[
            font({ textStyle: TYPE_ROLE.ROW_LINE, weight: "semibold" }),
            foregroundStyle(colors.TEXT_MUTED),
          ]}
        >
          {block.title}
        </Text>
        <Spacer />
        <CopyBlock block={block} />
      </HStack>
      <Text
        modifiers={[
          font({ textStyle: TYPE_ROLE.ROW_LINE, design: "monospaced" }),
          foregroundStyle(colors.TEXT),
          textSelection(true),
          replayPrivate(),
        ]}
      >
        {block.text}
      </Text>
    </VStack>
  );
}

export function RawTextSheet(props: RawTextSheetProps) {
  const presented = props.look !== undefined;
  const [mounted, setMounted] = useState(presented);

  if (presented && !mounted) setMounted(true);

  if (!mounted) return null;

  return <RawTextSheetBody {...props} />;
}

function RawTextSheetBody({ look, onDismiss }: RawTextSheetProps) {
  const colors = useColors(true);
  const [shown, setShown] = useState(look);

  if (look !== undefined && look !== shown) setShown(look);

  return (
    <Host matchContents style={{ position: "absolute" }}>
      <BottomSheet
        isPresented={look !== undefined}
        onIsPresentedChange={(presented) => {
          if (!presented) onDismiss();
        }}
      >
        <Group
          modifiers={[
            presentationDetents(["medium", "large"]),
            presentationDragIndicator("visible"),
            presentationBackground(colors.RAISED),
          ]}
        >
          <Scroll bar={SCROLL_BAR.APART}>
            <VStack
              alignment="leading"
              spacing={SPACE_OFF_GRID.S3_5}
              modifiers={[
                padding({
                  horizontal: SPACE.S5,
                  top: SPACE_OFF_GRID.S7_5,
                  bottom: SPACE_OFF_GRID.S2_5,
                }),
                frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "topLeading" }),
              ]}
            >
              <Text
                modifiers={[
                  font({ textStyle: TYPE_ROLE.PAGE_HEADING, weight: "semibold" }),
                  foregroundStyle(colors.TEXT),
                ]}
              >
                {RAW_TEXT_WORDS.TITLE}
              </Text>
              {(shown?.blocks ?? []).map((block) => (
                <RawTextBlock key={block.title} block={block} />
              ))}
              {shown?.problem === undefined ? null : <ProblemLine text={shown.problem} />}
            </VStack>
          </Scroll>
        </Group>
      </BottomSheet>
    </Host>
  );
}
