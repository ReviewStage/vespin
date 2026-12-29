import { StyleSheet, View } from "react-native";
import { NativeAvatar } from "./message-row.js";
import { RowWords } from "./native-row-parts.js";
import { useColors } from "./tokens/colors.js";
import { MARK_SIZE, SPACE, SPACE_OFF_GRID } from "./tokens/space.js";
import { TEXT_SIZE } from "./tokens/type.js";

const styles = StyleSheet.create({
  head: {
    alignItems: "center",
    gap: SPACE_OFF_GRID.S1_5,
    paddingTop: SPACE.S6,
    paddingBottom: SPACE_OFF_GRID.S7,
  },
  line: { textAlign: "center" },
});

export function PersonHead({
  id,
  name,
  picture,
  line,
}: {
  readonly id: string;
  readonly name: string;
  readonly picture?: string | undefined;
  readonly line?: string | undefined;
}) {
  const colors = useColors();
  const said = line === "" ? undefined : line;

  return (
    <View
      accessible
      accessibilityRole="header"
      accessibilityLabel={name}
      accessibilityValue={said === undefined ? undefined : { text: said }}
      style={styles.head}
    >
      <NativeAvatar id={id} name={name} picture={picture} size={MARK_SIZE.HEAD_FACE} />
      <RowWords size={TEXT_SIZE.TITLE_3} weight="600" ink={colors.TEXT} style={styles.line}>
        {name}
      </RowWords>
      {said === undefined ? null : (
        <RowWords ink={colors.TEXT_MUTED} style={styles.line}>
          {said}
        </RowWords>
      )}
    </View>
  );
}
