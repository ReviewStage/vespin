import { BottomSheet, Group, Host, TextField, useNativeState, VStack } from "@expo/ui/swift-ui";
import * as SwiftModifiers from "@expo/ui/swift-ui/modifiers";
import {
  background,
  foregroundStyle,
  frame,
  padding,
  presentationBackground,
  presentationDetents,
  presentationDragIndicator,
  textFieldStyle,
} from "@expo/ui/swift-ui/modifiers";
import { useState } from "react";
import { BUTTON_LOOK, BUTTON_SIZE, Button } from "./button.js";
import { font } from "./font.js";
import { ProblemLine } from "./problem-line.js";
import { replayPrivate } from "./replay-private.js";
import { Text } from "./text.js";
import { useColors } from "./tokens/colors.js";
import { RADIUS, SPACE, SPACE_OFF_GRID } from "./tokens/space.js";
import { TYPE_ROLE } from "./tokens/type.js";

const REVIEW_SHEET_WORDS = { CANCEL: "Cancel" } as const;

export function ReviewSheet({
  presented,
  title,
  lead,
  placeholder,
  send,
  busy,
  optional = false,
  note,
  onSend,
  onDismiss,
}: {
  readonly presented: boolean;
  readonly title: string;
  readonly lead: string;
  readonly placeholder: string;
  readonly send: string;
  readonly busy: boolean;
  readonly optional?: boolean | undefined;
  readonly note?: string | undefined;
  readonly onSend: (body: string) => void;
  readonly onDismiss: () => void;
}) {
  const colors = useColors();
  const field = useNativeState("");
  const [words, setWords] = useState("");
  const body = words.trim();

  return (
    <Host matchContents style={{ position: "absolute" }}>
      <BottomSheet
        isPresented={presented}
        onIsPresentedChange={(shown) => {
          if (!shown) onDismiss();
        }}
      >
        <Group
          modifiers={[
            presentationDetents(["medium", "large"]),
            presentationDragIndicator("visible"),
            presentationBackground(colors.RAISED),
          ]}
        >
          <VStack
            alignment="leading"
            spacing={SPACE_OFF_GRID.S3_5}
            modifiers={[
              padding({
                horizontal: SPACE.S5,
                top: SPACE_OFF_GRID.S7_5,
                bottom: SPACE_OFF_GRID.S2_5,
              }),
              frame({
                maxWidth: Number.POSITIVE_INFINITY,
                maxHeight: Number.POSITIVE_INFINITY,
                alignment: "top",
              }),
            ]}
          >
            <VStack alignment="leading" spacing={SPACE.S1}>
              <Text
                modifiers={[
                  font({ textStyle: TYPE_ROLE.PAGE_HEADING, weight: "semibold" }),
                  foregroundStyle(colors.TEXT),
                ]}
              >
                {title}
              </Text>
              <Text
                modifiers={[
                  font({ textStyle: TYPE_ROLE.ROW_LINE }),
                  foregroundStyle(colors.TEXT_MUTED),
                ]}
              >
                {lead}
              </Text>
            </VStack>
            <TextField
              text={field}
              placeholder={placeholder}
              onTextChange={setWords}
              axis="vertical"
              modifiers={[
                replayPrivate(),
                textFieldStyle("plain"),
                font({ textStyle: TYPE_ROLE.ROW_TITLE }),
                foregroundStyle(colors.TEXT),
                padding({ all: SPACE.S3 }),
                background(
                  colors.GROUPED,
                  SwiftModifiers.shapes.roundedRectangle({ cornerRadius: RADIUS.L }),
                ),
              ]}
            />
            {note === undefined ? null : <ProblemLine text={note} />}
            <VStack spacing={SPACE.S1}>
              <Button
                label={send}
                size={BUTTON_SIZE.LARGE}
                wide
                disabled={(body === "" && !optional) || busy}
                onPress={() => onSend(body)}
              />
              <Button
                label={REVIEW_SHEET_WORDS.CANCEL}
                look={BUTTON_LOOK.PLAIN}
                size={BUTTON_SIZE.LARGE}
                wide
                onPress={onDismiss}
              />
            </VStack>
          </VStack>
        </Group>
      </BottomSheet>
    </Host>
  );
}
