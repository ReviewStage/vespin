import { Menu, Toggle } from "@expo/ui/swift-ui";
import {
  buttonStyle,
  controlSize,
  disabled,
  foregroundStyle,
  frame,
  menuIndicator,
  tint,
} from "@expo/ui/swift-ui/modifiers";
import { View } from "react-native";
import { font } from "./font.js";
import { Island } from "./island.js";
import { useRowInset } from "./layout-margin.js";
import { Text } from "./text.js";
import { useColors } from "./tokens/colors.js";
import { SPACE } from "./tokens/space.js";
import { TYPE_ROLE } from "./tokens/type.js";

export interface MergeMethodChoice {
  readonly label: string;
  readonly on: boolean;
  readonly onPress: () => void;
}

export function MergeActRow({
  label,
  prominent,
  disabled: dimmed,
  methods = [],
  onPress,
}: {
  readonly label: string;
  readonly prominent: boolean;
  readonly disabled: boolean;
  readonly methods?: readonly MergeMethodChoice[];
  readonly onPress: () => void;
}) {
  const colors = useColors();
  const inset = useRowInset();

  const words = (
    <Text
      modifiers={[
        font({ textStyle: TYPE_ROLE.ROW_TITLE, weight: "semibold" }),
        foregroundStyle(prominent ? colors.ON_ACCENT : colors.TEXT),
        frame({ maxWidth: Number.POSITIVE_INFINITY }),
      ]}
    >
      {label}
    </Text>
  );

  const look = [
    buttonStyle(prominent ? "borderedProminent" : "bordered"),
    controlSize("regular"),
    tint(prominent ? colors.ACCENT : colors.TEXT),
    disabled(dimmed),
  ];

  const chooses = methods.length > 1;

  return (
    <View
      style={{
        paddingLeft: inset.lead,
        paddingRight: inset.margin,
        paddingTop: SPACE.S1,
        paddingBottom: SPACE.S2,
      }}
    >
      <Island>
        <Menu
          label={words}
          onPrimaryAction={onPress}
          modifiers={[...look, menuIndicator(chooses ? "visible" : "hidden")]}
        >
          {(chooses ? methods : []).map((method) => (
            <Toggle
              key={method.label}
              label={method.label}
              isOn={method.on}
              onIsOnChange={() => method.onPress()}
            />
          ))}
        </Menu>
      </Island>
    </View>
  );
}
