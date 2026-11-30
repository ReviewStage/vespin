// newer-ask-card.tsx -- the card of an ask whose type this build does not know: where to answer it, in the muted ink, as the panel's card says it, so the ask never vanishes.

import {
  accessibilityIdentifier,
  foregroundStyle,
  frame,
  padding,
} from "@expo/ui/swift-ui/modifiers";
import { AskRows, useAskRowPadding } from "./ask-card.js";
import { font } from "./font.js";
import { Text } from "./text.js";
import { useColors } from "./tokens/colors.js";
import { TYPE_ROLE } from "./tokens/type.js";

/** What a flow finds the card by. */
const NEWER_ASK_ID = "newer-ask";

/** The card's one row: where to answer the ask, in the muted ink. */
function NewerAskRow({ words }: { readonly words: string }) {
  const colors = useColors();

  return (
    <Text
      modifiers={[
        font({ textStyle: TYPE_ROLE.ROW_TITLE }),
        foregroundStyle(colors.TEXT_MUTED),
        frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" }),
        padding(useAskRowPadding()),
        accessibilityIdentifier(NEWER_ASK_ID),
      ]}
    >
      {words}
    </Text>
  );
}

/**
 * The card of an ask whose type this build does not know, on the message
 * that carries it, its one row saying where to answer it (`NEWER_APP_ASK`),
 * as the panel's card on the message does; the box under the thread still
 * replies.
 */
export function NewerAskCard({ words }: { readonly words: string }) {
  return (
    <AskRows marked={false} carded>
      {[<NewerAskRow key="words" words={words} />]}
    </AskRows>
  );
}
