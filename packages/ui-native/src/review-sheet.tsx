// review-sheet.tsx -- the words of a review that asks for them, a sheet from the screen's foot: what it says of the pull request, where it goes, its words, and the send named for what it sends.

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
import { Text } from "./text.js";
import { useColors } from "./tokens/colors.js";
import { RADIUS, SPACE } from "./tokens/space.js";
import { TYPE_ROLE } from "./tokens/type.js";

/** What the sheet says beyond what its caller names. */
const REVIEW_SHEET_WORDS = { CANCEL: "Cancel" } as const;

/**
 * A review's words, as a sheet from the screen's foot at half height with
 * its grabber, which drags to the whole: what the review says of the pull
 * request as its title ("Request changes"), where it goes and on which pull
 * request under it, the field for its words, and the one wide press named
 * for what it sends, dimmed while it is out and, unless its words are
 * `optional`, until there are words,
 * Cancel under it; why the last send did not go stands over the press, its
 * words kept. What it says is laid from the sheet's top, so the half
 * height shows it all. Note that it stands in a host of its own, the size of
 * nothing, as `MachineAskSheet` does, so it opens over whatever screen
 * stands; a caller keys it by each opening, so it opens on an empty field.
 */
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
  /** What the review says of the pull request, which heads it: "Request changes". */
  readonly title: string;
  /** Where it goes and on which pull request: "#127 Expire an invite · Submitted on GitHub as you." */
  readonly lead: string;
  readonly placeholder: string;
  /** What the press sends, in its words: "Request changes". */
  readonly send: string;
  /** Whether a change is out, which holds the press. */
  readonly busy: boolean;
  /** Whether it sends with no words, as a Comment does while the member's pending comments are what it publishes. */
  readonly optional?: boolean | undefined;
  /** Why the last send did not go, in GitHub's words where it said some; the words stay in the field. */
  readonly note?: string | undefined;
  /** Sends the review with its words, trimmed. */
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
            spacing={SPACE.ROW + SPACE.TIGHT}
            modifiers={[
              padding({ horizontal: SPACE.PAGE, top: SPACE.PAGE + SPACE.ROW, bottom: SPACE.ROW }),
              // Note that what it says stands from the sheet's top, never centered in the room the detent leaves.
              frame({
                maxWidth: Number.POSITIVE_INFINITY,
                maxHeight: Number.POSITIVE_INFINITY,
                alignment: "top",
              }),
            ]}
          >
            <VStack alignment="leading" spacing={SPACE.TIGHT}>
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
                textFieldStyle("plain"),
                font({ textStyle: TYPE_ROLE.ROW_TITLE }),
                foregroundStyle(colors.TEXT),
                padding({ all: SPACE.ROW + SPACE.TIGHT / 2 }),
                background(
                  colors.GROUPED,
                  SwiftModifiers.shapes.roundedRectangle({ cornerRadius: RADIUS.CARD }),
                ),
              ]}
            />
            {note === undefined ? null : <ProblemLine text={note} />}
            <VStack spacing={SPACE.TIGHT}>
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
