// rig-review-sheet.tsx -- RIG ONLY, never merged: the review step's alternatives for the pull request page's design stills, a review sheet from the screen's foot and an Approve row under the heading.

import {
  BottomSheet,
  Group,
  Host,
  HStack,
  TextField,
  useNativeState,
  VStack,
} from "@expo/ui/swift-ui";
import * as SwiftModifiers from "@expo/ui/swift-ui/modifiers";
import {
  background,
  font,
  foregroundStyle,
  listRowBackground,
  listRowInsets,
  listRowSeparator,
  padding,
  presentationBackground,
  presentationDetents,
  presentationDragIndicator,
  textFieldStyle,
} from "@expo/ui/swift-ui/modifiers";
import { useState } from "react";
import { BUTTON_LOOK, BUTTON_SIZE, Button } from "./button.js";
import { type Choice, ChoiceList } from "./choice-list.js";
import { useRowInset } from "./layout-margin.js";
import { Text } from "./text.js";
import { useColors } from "./tokens/colors.js";
import { RADIUS, SPACE } from "./tokens/space.js";
import { TYPE_ROLE } from "./tokens/type.js";

/** RIG ONLY: what the review may say, by its label, with GitHub's one line of what it means. */
export const RIG_REVIEW_CHOICES: readonly Choice[] = [
  { label: "Comment", detail: "Leave feedback without approving or blocking." },
  { label: "Approve", detail: "Approve these changes for merging." },
  { label: "Request changes", detail: "Ask for changes that must be made before it merges." },
];

/**
 * RIG ONLY: the review sheet, from the screen's foot at half height with
 * its grabber: what the review is, where it goes, the verdict as rows that
 * say what each means (where `choices`), the summary, and the send named
 * for what it sends, as the machine's ask sheet stands its acts.
 */
export function RigReviewSheet({
  presented,
  title,
  lead,
  choices,
  picked,
  onPick,
  onSubmit,
  onDismiss,
}: {
  readonly presented: boolean;
  readonly title: string;
  readonly lead: string;
  /** Whether the verdict is offered as rows; none where the press that opened it already chose it. */
  readonly choices: boolean;
  readonly picked: string;
  readonly onPick: (label: string) => void;
  readonly onSubmit: (body: string) => void;
  readonly onDismiss: () => void;
}) {
  const colors = useColors();
  const note = useNativeState("");
  const [words, setWords] = useState("");
  const required = picked === "Request changes";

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
            modifiers={[padding({ horizontal: SPACE.PAGE, top: SPACE.PAGE + SPACE.ROW, bottom: SPACE.ROW })]}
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
                modifiers={[font({ textStyle: TYPE_ROLE.ROW_LINE }), foregroundStyle(colors.TEXT_MUTED)]}
              >
                {lead}
              </Text>
            </VStack>
            {choices ? (
              <ChoiceList
                choices={RIG_REVIEW_CHOICES}
                picked={[picked]}
                repository={undefined}
                onOpenLink={() => undefined}
                onChange={(next) => {
                  const chosen = next.at(-1);

                  if (chosen !== undefined) onPick(chosen);
                }}
              />
            ) : null}
            <TextField
              text={note}
              placeholder={required ? "What needs to change (required)" : "Add a summary (optional)"}
              onTextChange={setWords}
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
            <VStack spacing={SPACE.TIGHT}>
              <Button
                label={picked}
                size={BUTTON_SIZE.LARGE}
                wide
                disabled={required && words.trim() === ""}
                onPress={() => onSubmit(words.trim())}
              />
              <Button label="Cancel" look={BUTTON_LOOK.PLAIN} size={BUTTON_SIZE.LARGE} wide onPress={onDismiss} />
            </VStack>
          </VStack>
        </Group>
      </BottomSheet>
    </Host>
  );
}

/**
 * RIG ONLY: Approve and Request changes… under a pull request's heading,
 * side by side as the merge's press stands there: Approve sends at once,
 * Request changes… opens the sheet for its words.
 */
export function RigApproveRow({
  onApprove,
  onRequestChanges,
}: {
  readonly onApprove: () => void;
  readonly onRequestChanges: () => void;
}) {
  const inset = useRowInset();

  return (
    <HStack
      spacing={SPACE.ROW}
      modifiers={[
        listRowBackground("clear"),
        listRowSeparator("hidden"),
        listRowInsets({ leading: inset.lead, trailing: inset.margin, top: SPACE.TIGHT, bottom: SPACE.TIGHT }),
      ]}
    >
      <Button label="Approve" look={BUTTON_LOOK.BORDERED} size={BUTTON_SIZE.LARGE} onPress={onApprove} />
      <Button
        label="Request changes…"
        look={BUTTON_LOOK.BORDERED}
        size={BUTTON_SIZE.LARGE}
        onPress={onRequestChanges}
      />
    </HStack>
  );
}
