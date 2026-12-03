import { WORKED_SEPARATOR } from "@repo/features/time-format";
import { CALL_ITEM } from "@repo/features/voice-call-lines";
import { SymbolView } from "expo-symbols";
import { StyleSheet, View } from "react-native";
import { useScaledSize } from "./accessibility.js";
import { GLYPH, glyphSymbol } from "./glyph.js";
import { SenderPress } from "./message-row.js";
import { NativeText as Text } from "./native-text.js";
import { useColors } from "./tokens/colors.js";
import { MARK_SIZE, SPACE } from "./tokens/space.js";
import { ROLE_SIZE } from "./tokens/type.js";
import type { TRANSCRIPT_ITEM, TranscriptItem } from "./transcript-model.js";

type CallMarkItem = Extract<TranscriptItem, { kind: typeof TRANSCRIPT_ITEM.CALL_MARK }>;

const styles = StyleSheet.create({
  rule: { flexDirection: "row", alignItems: "center", gap: SPACE.ROW },
  ruleLine: { flex: 1, minWidth: SPACE.SECTION, height: StyleSheet.hairlineWidth },
  words: { flexDirection: "row", alignItems: "center", flexShrink: 1, gap: SPACE.TIGHT },
  caption: { flexShrink: 1 },
});

export function CallMarkRule({
  mark,
  onOpenLink,
}: {
  readonly mark: CallMarkItem;
  readonly onOpenLink: (address: string) => void;
}) {
  const colors = useColors();
  const glyph = useScaledSize(MARK_SIZE.GLYPH - 3);
  const { caller, words, detail } = mark;
  const line = { fontSize: ROLE_SIZE.TIME, color: colors.TEXT_MUTED };

  return (
    <View style={styles.rule}>
      <View style={[styles.ruleLine, { backgroundColor: colors.CHIP_EDGE }]} />
      <View style={styles.words}>
        <SymbolView
          name={glyphSymbol(mark.end === CALL_ITEM.START ? GLYPH.TALK : GLYPH.END_CALL)}
          size={glyph}
          tintColor={colors.TEXT_MUTED}
          accessibilityElementsHidden
        />
        {caller === undefined ? null : (
          <SenderPress name={caller.name} address={caller.address} onOpenLink={onOpenLink}>
            <Text numberOfLines={1} style={[line, { fontWeight: "600", color: colors.TEXT }]}>
              {caller.name}
            </Text>
          </SenderPress>
        )}
        <Text style={[line, styles.caption]}>
          {detail === undefined ? words : `${words}${WORKED_SEPARATOR}${detail}`}
        </Text>
      </View>
      <View style={[styles.ruleLine, { backgroundColor: colors.CHIP_EDGE }]} />
    </View>
  );
}
