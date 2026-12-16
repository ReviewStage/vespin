import { turnFilesRuns } from "@repo/features/changed-files";
import { WORKED_SEPARATOR } from "@repo/features/time-format";
import { SymbolView } from "expo-symbols";
import { StyleSheet, View } from "react-native";
import { useScaledSize } from "./accessibility.js";
import { GLYPH, glyphSymbol } from "./glyph.js";
import { lineCountInk, lineCountsHeard } from "./line-counts.js";
import { NativeText as Text } from "./native-text.js";
import { Press } from "./press.js";
import { useColors } from "./tokens/colors.js";
import { MARK_SIZE, SPACE } from "./tokens/space.js";
import { ROLE_SIZE } from "./tokens/type.js";
import type { TurnFiles } from "./transcript-model.js";

const TURN_FILES_WORDS = {
  OPEN: "Opens this turn's changes",
} as const;

const styles = StyleSheet.create({
  line: { flexDirection: "row", alignItems: "center", gap: SPACE.S1 },
  words: { fontSize: ROLE_SIZE.TIME, fontVariant: ["tabular-nums"] },
});

export function TurnFilesLine({
  files,
  onOpen,
}: {
  readonly files: TurnFiles;
  readonly onOpen: ((files: TurnFiles) => void) | undefined;
}) {
  const colors = useColors();
  const chevron = useScaledSize(MARK_SIZE.CHEVRON);
  const opens = onOpen !== undefined && files.line !== undefined;
  const runs = turnFilesRuns(files);
  const heard = `${runs[0]?.words ?? ""}, ${lineCountsHeard(files.additions, files.deletions)}`;

  const counts = (
    <Text style={[styles.words, { color: colors.TEXT_MUTED }]}>
      {runs.map((run) => (
        <Text
          key={run.words}
          style={
            run.count === undefined
              ? { color: colors.TEXT_BODY, fontWeight: "500" }
              : { color: lineCountInk(colors, run.count) }
          }
        >
          {run.words}
        </Text>
      ))}
    </Text>
  );

  return (
    <View style={styles.line}>
      <Text accessibilityElementsHidden style={[styles.words, { color: colors.TEXT_MUTED }]}>
        {WORKED_SEPARATOR}
      </Text>
      {opens ? (
        <Press
          onPress={() => onOpen(files)}
          accessibilityRole="button"
          accessibilityLabel={heard}
          accessibilityHint={TURN_FILES_WORDS.OPEN}
          hitSlop={SPACE.S2}
          style={styles.line}
        >
          {counts}
          <SymbolView
            name={glyphSymbol(GLYPH.FOLDED)}
            size={chevron}
            tintColor={colors.TEXT_MUTED}
            accessibilityElementsHidden
          />
        </Press>
      ) : (
        <View accessible accessibilityLabel={heard}>
          {counts}
        </View>
      )}
    </View>
  );
}
