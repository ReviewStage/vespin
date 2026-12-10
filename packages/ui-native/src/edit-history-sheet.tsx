import { BottomSheet, Group, Host, ProgressView, VStack } from "@expo/ui/swift-ui";
import {
  accessibilityLabel,
  foregroundStyle,
  frame,
  padding,
  presentationBackground,
  presentationDetents,
  presentationDragIndicator,
  textSelection,
  tint,
} from "@expo/ui/swift-ui/modifiers";
import {
  CHAT_EDIT_WORDS,
  EDIT_HISTORY_READ,
  type EditHistoryRead,
} from "@repo/features/manager-chat-view";
import { callHeading } from "@repo/features/time-format";
import { useState } from "react";
import { font } from "./font.js";
import { ProblemLine } from "./problem-line.js";
import { SCROLL_BAR, Scroll } from "./scroll.js";
import { Text } from "./text.js";
import { useColors } from "./tokens/colors.js";
import { SPACE, SPACE_OFF_GRID } from "./tokens/space.js";
import { TYPE_ROLE } from "./tokens/type.js";

interface EditHistoryLook {
  readonly by: string;
  readonly read: EditHistoryRead;
}

function Versions({ look }: { readonly look: EditHistoryLook }) {
  const colors = useColors(true);
  const { by, read } = look;
  const now = Date.now();

  switch (read.state) {
    case EDIT_HISTORY_READ.READING:
      return (
        <ProgressView
          modifiers={[
            frame({ maxWidth: Number.POSITIVE_INFINITY }),
            tint(colors.TEXT_MUTED),
            accessibilityLabel(CHAT_EDIT_WORDS.HISTORY),
          ]}
        />
      );
    case EDIT_HISTORY_READ.FAILED:
      return <ProblemLine text={CHAT_EDIT_WORDS.HISTORY_FAILED} />;
    case EDIT_HISTORY_READ.READ:
      return read.versions.length === 0 ? (
        <Text
          modifiers={[font({ textStyle: TYPE_ROLE.ROW_LINE }), foregroundStyle(colors.TEXT_MUTED)]}
        >
          {CHAT_EDIT_WORDS.HISTORY_NONE}
        </Text>
      ) : (
        <VStack alignment="leading" spacing={SPACE.S5}>
          {read.versions.map((version) => (
            <VStack key={version.writtenAt} alignment="leading" spacing={SPACE.S1}>
              <Text
                modifiers={[
                  font({ textStyle: TYPE_ROLE.WRITER, weight: "semibold" }),
                  foregroundStyle(colors.TEXT),
                ]}
              >
                {by}
              </Text>
              <Text
                modifiers={[
                  font({ textStyle: TYPE_ROLE.TIME }),
                  foregroundStyle(colors.TEXT_MUTED),
                ]}
              >
                {callHeading(version.writtenAt, now)}
              </Text>
              <Text
                modifiers={[
                  font({ textStyle: TYPE_ROLE.ROW_TITLE }),
                  foregroundStyle(colors.TEXT),
                  textSelection(true),
                ]}
              >
                {version.text}
              </Text>
            </VStack>
          ))}
        </VStack>
      );
  }
}

export function EditHistorySheet({
  look,
  onDismiss,
}: {
  readonly look: EditHistoryLook | undefined;
  readonly onDismiss: () => void;
}) {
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
                {CHAT_EDIT_WORDS.HISTORY}
              </Text>
              {shown === undefined ? null : <Versions look={shown} />}
            </VStack>
          </Scroll>
        </Group>
      </BottomSheet>
    </Host>
  );
}
