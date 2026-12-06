import {
  END_LINE_PRESS,
  type EndLinePress,
  TRYING_AGAIN_LABEL,
} from "@repo/features/agent-end-line";
import { SymbolView } from "expo-symbols";
import { StyleSheet, View } from "react-native";
import { useScaledSize } from "./accessibility.js";
import { BUTTON_LOOK, Button } from "./button.js";
import { GLYPH, type Glyph, glyphSymbol } from "./glyph.js";
import { InlineHost } from "./inline-host.js";
import { NativeText as Text } from "./native-text.js";
import { useColors } from "./tokens/colors.js";
import { MARK_SIZE, SPACE, SPACE_OFF_GRID } from "./tokens/space.js";
import { ROLE_SIZE } from "./tokens/type.js";
import type { EndPress } from "./transcript-model.js";

const PRESS_GLYPH: Readonly<Record<EndLinePress, Glyph | undefined>> = {
  [END_LINE_PRESS.CONTINUE]: GLYPH.CONTINUE,
  [END_LINE_PRESS.OTHER_MODEL]: GLYPH.CONTINUE,
  [END_LINE_PRESS.KEY]: undefined,
  [END_LINE_PRESS.TRY_AGAIN]: GLYPH.RETRY,
};

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: SPACE_OFF_GRID.S2_5,
    paddingHorizontal: SPACE.S4,
    paddingVertical: SPACE_OFF_GRID.S2_5,
  },
  line: { flexDirection: "row", alignItems: "flex-start", gap: SPACE.S1, flexShrink: 1 },
  words: { flexShrink: 1 },
});

export function TurnEndLine({
  words,
  failed,
  press,
  onPress,
}: {
  readonly words: string;
  readonly failed: boolean;
  readonly press: EndPress | undefined;
  readonly onPress: ((press: EndPress) => void) | undefined;
}) {
  const colors = useColors();
  const mark = useScaledSize(MARK_SIZE.GLYPH);

  return (
    <View style={styles.row}>
      <View style={styles.line} accessible accessibilityLabel={words}>
        {failed ? (
          <SymbolView name={glyphSymbol(GLYPH.FAILED)} size={mark} tintColor={colors.ATTENTION} />
        ) : null}
        <Text style={[styles.words, { fontSize: ROLE_SIZE.ROW_LINE, color: colors.TEXT_MUTED }]}>
          {words}
        </Text>
      </View>
      {press === undefined || onPress === undefined ? null : (
        <InlineHost matchContents>
          <Button
            key={press.busy ? TRYING_AGAIN_LABEL : press.label}
            label={press.busy ? TRYING_AGAIN_LABEL : press.label}
            symbol={PRESS_GLYPH[press.kind]}
            look={BUTTON_LOOK.BORDERED}
            disabled={press.busy}
            onPress={() => onPress(press)}
          />
        </InlineHost>
      )}
    </View>
  );
}
