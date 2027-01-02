import { useContext } from "react";
import { StyleSheet, View } from "react-native";
import { useAccessibilitySize } from "./accessibility.js";
import { BUTTON_LOOK, BUTTON_SIZE } from "./button.js";
import { NativeButton } from "./native-button.js";
import { RowGround } from "./native-row-frame.js";
import { NativeProblemLine } from "./native-row-marks.js";
import { RowGroupedContext } from "./row-open.js";
import { ROW_INSET, SPACE_OFF_GRID } from "./tokens/space.js";

export type FailedReadRowProps = {
  readonly label: string;
  readonly act: string;
  readonly onPress: () => void;
};

const styles = StyleSheet.create({
  parts: { gap: SPACE_OFF_GRID.S2_5 },
  row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  stacked: { alignItems: "flex-start" },
});

export function FabricFailedReadRow({ label, act, onPress }: FailedReadRowProps) {
  const grouped = useContext(RowGroupedContext);
  const stacked = useAccessibilitySize();

  return (
    <RowGround>
      <View
        style={[
          styles.parts,
          stacked ? styles.stacked : styles.row,
          { paddingLeft: grouped ? 0 : ROW_INSET.UNREAD_LEAD },
        ]}
      >
        <NativeProblemLine text={label} />
        <NativeButton
          label={act}
          look={BUTTON_LOOK.BORDERED}
          size={BUTTON_SIZE.SMALL}
          onPress={onPress}
        />
      </View>
    </RowGround>
  );
}
