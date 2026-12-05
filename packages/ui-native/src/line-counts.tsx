import { HStack } from "@expo/ui/swift-ui";
import {
  accessibilityElement,
  accessibilityLabel,
  foregroundStyle,
  lineLimit,
  monospacedDigit,
} from "@expo/ui/swift-ui/modifiers";
import {
  CHANGES_COUNT,
  type ChangesCount,
  type ChangesTally,
  changesRuns,
} from "@repo/features/changed-files";
import { font } from "./font.js";
import type { InkedWords } from "./interactions.js";
import { Text } from "./text.js";
import { type BrandColors, useColors } from "./tokens/colors.js";
import { SPACE } from "./tokens/space.js";
import { TYPE_ROLE } from "./tokens/type.js";

const LINE_SIGN = {
  ADDED: "+",
  REMOVED: "−",
} as const;

export function lineCount(sign: string, count: number): string {
  const short = count >= 1000 ? `${(count / 1000).toFixed(1).replace(/\.0$/, "")}k` : String(count);

  return `${sign}${short}`;
}

export function lineCountInk(colors: BrandColors, count: ChangesCount): string {
  return count === CHANGES_COUNT.ADDED ? colors.COMPLETE : colors.DANGER_TEXT;
}

export function changesSubtitle(colors: BrandColors, changed: ChangesTally): readonly InkedWords[] {
  return changesRuns(changed).map((run) =>
    run.count === undefined
      ? { words: run.words }
      : { words: run.words, ink: lineCountInk(colors, run.count) },
  );
}

export function lineCountsHeard(additions: number, deletions: number): string {
  return `${additions} added, ${deletions} removed`;
}

export function LineCounts({
  additions,
  deletions,
  hidesNone = false,
  textStyle = TYPE_ROLE.TIME,
  heard = false,
}: {
  readonly additions: number;
  readonly deletions: number;
  readonly hidesNone?: boolean | undefined;
  readonly textStyle?: (typeof TYPE_ROLE)[keyof typeof TYPE_ROLE] | undefined;
  readonly heard?: boolean | undefined;
}) {
  const colors = useColors();
  const look = [font({ textStyle }), monospacedDigit(), lineLimit(1)];

  return (
    <HStack
      spacing={SPACE.TIGHT}
      modifiers={
        heard
          ? [
              accessibilityElement("ignore"),
              accessibilityLabel(lineCountsHeard(additions, deletions)),
            ]
          : []
      }
    >
      {hidesNone && additions === 0 ? null : (
        <Text modifiers={[...look, foregroundStyle(lineCountInk(colors, CHANGES_COUNT.ADDED))]}>
          {lineCount(LINE_SIGN.ADDED, additions)}
        </Text>
      )}
      {hidesNone && deletions === 0 ? null : (
        <Text modifiers={[...look, foregroundStyle(lineCountInk(colors, CHANGES_COUNT.REMOVED))]}>
          {lineCount(LINE_SIGN.REMOVED, deletions)}
        </Text>
      )}
    </HStack>
  );
}
