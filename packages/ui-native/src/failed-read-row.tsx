import { HStack, Spacer } from "@expo/ui/swift-ui";
import {
  alignmentGuide,
  listRowBackground,
  listRowInsets,
  listRowSeparatorTint,
  padding,
} from "@expo/ui/swift-ui/modifiers";
import { useContext } from "react";
import { StyleSheet, View } from "react-native";
import { BUTTON_LOOK, BUTTON_SIZE, Button } from "./button.js";
import { useRowInset } from "./layout-margin.js";
import { NativeButton } from "./native-button.js";
import { RowGround } from "./native-row-frame.js";
import { NativeProblemLine } from "./native-row-marks.js";
import { useServiceReached } from "./offline-read-model.js";
import { ProblemLine } from "./problem-line.js";
import { InRowListContext, RowGroupedContext } from "./row-open.js";
import { useColors } from "./tokens/colors.js";
import { ROW_INSET, SPACE_OFF_GRID } from "./tokens/space.js";

type FailedReadRowProps = {
  readonly label: string;
  readonly act: string;
  readonly onPress: () => void;
};

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: SPACE_OFF_GRID.S2_5,
  },
});

function FormFailedRead({ label, act, onPress }: FailedReadRowProps) {
  const colors = useColors();
  const inset = useRowInset();

  return (
    <HStack
      spacing={SPACE_OFF_GRID.S2_5}
      modifiers={[
        listRowBackground("clear"),
        listRowInsets({ leading: 0, trailing: 0, top: 0, bottom: 0 }),
        padding({ leading: inset.dotted, trailing: inset.margin, vertical: ROW_INSET.VERTICAL }),
        listRowSeparatorTint(colors.CHIP_EDGE),
        alignmentGuide("listRowSeparatorLeading", inset.text),
      ]}
    >
      <HStack modifiers={[padding({ leading: ROW_INSET.UNREAD_LEAD })]}>
        <ProblemLine text={label} />
      </HStack>
      <Spacer />
      <Button label={act} look={BUTTON_LOOK.BORDERED} size={BUTTON_SIZE.SMALL} onPress={onPress} />
    </HStack>
  );
}

function ListFailedRead({ label, act, onPress }: FailedReadRowProps) {
  const grouped = useContext(RowGroupedContext);

  return (
    <RowGround>
      <View style={[styles.row, { paddingLeft: grouped ? 0 : ROW_INSET.UNREAD_LEAD }]}>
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

export function FailedReadRow(props: FailedReadRowProps) {
  const reached = useServiceReached();
  const listed = useContext(InRowListContext);

  if (!reached) return null;

  return listed ? <ListFailedRead {...props} /> : <FormFailedRead {...props} />;
}
