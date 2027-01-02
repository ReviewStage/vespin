import type { ModifierConfig } from "@expo/ui/swift-ui/modifiers";
import { type CodeRun, codePieces } from "./code-runs-model.js";
import { codeWords } from "./interactions.js";
import { Text } from "./text.js";

export function CodeWords({
  code,
  runs,
  syntax,
  modifiers,
}: {
  readonly code: string;
  readonly runs: readonly CodeRun[];
  readonly syntax: readonly string[];
  readonly modifiers: readonly ModifierConfig[];
}) {
  const pieces = codePieces(code, runs).map(({ text, style }) => ({
    text,
    ink: style === undefined ? undefined : syntax[style],
  }));

  return (
    <Text modifiers={[...(runs.length === 0 ? [] : [codeWords(pieces)]), ...modifiers]}>
      {code}
    </Text>
  );
}
