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

const NEWER_ASK_ID = "newer-ask";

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

export function NewerAskCard({ words }: { readonly words: string }) {
  return (
    <AskRows marked={false} carded>
      {[<NewerAskRow key="words" words={words} />]}
    </AskRows>
  );
}
