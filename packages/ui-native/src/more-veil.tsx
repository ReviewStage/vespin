import { StyleSheet, View } from "react-native";
import { NativeText as Text } from "./native-text.js";
import { BRAND_COLOR } from "./tokens/brand-colors.js";
import { RADIUS_OFF_GRID } from "./tokens/space.js";
import { TEXT_SIZE } from "./tokens/type.js";

const VEIL_ALPHA = "8f";

const styles = StyleSheet.create({
  veil: {
    ...StyleSheet.absoluteFill,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: RADIUS_OFF_GRID.BLOCK,
    backgroundColor: `${BRAND_COLOR.DARK.WELL}${VEIL_ALPHA}`,
  },
  count: { fontSize: TEXT_SIZE.TITLE_2, fontWeight: "600", color: BRAND_COLOR.LIGHT.ON_ACCENT },
});

export interface GridTile {
  readonly heard: string;
  readonly more: number;
}

export function MoreVeil({ more = 0 }: { readonly more: number | undefined }) {
  if (more === 0) return null;

  return (
    <View style={styles.veil} pointerEvents="none">
      <Text style={styles.count}>{`+${more}`}</Text>
    </View>
  );
}
