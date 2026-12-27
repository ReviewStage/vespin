import { AskRowList, useAskRowStyle } from "./ask-rows.js";
import { NativeText as Text } from "./native-text.js";
import { useColors } from "./tokens/colors.js";
import { ROLE_SIZE } from "./tokens/type.js";

const NEWER_ASK_ID = "newer-ask";

function NewerAskRow({ words }: { readonly words: string }) {
  const colors = useColors();
  const row = useAskRowStyle();

  return (
    <Text
      testID={NEWER_ASK_ID}
      style={[row, { fontSize: ROLE_SIZE.ROW_TITLE, color: colors.TEXT_MUTED }]}
    >
      {words}
    </Text>
  );
}

export function NewerAskCard({ words }: { readonly words: string }) {
  return (
    <AskRowList marked={false} carded>
      {[<NewerAskRow key="words" words={words} />]}
    </AskRowList>
  );
}
