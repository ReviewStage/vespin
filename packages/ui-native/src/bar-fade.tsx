import { StyleSheet, View } from "react-native";
import { clearOf } from "./tokens/colors.js";

const HELD_SHARE = 0.6;

const styles = StyleSheet.create({
  fade: { position: "absolute", top: 0, left: 0, right: 0 },
});

export function BarFade({ ground, height }: { readonly ground: string; readonly height: number }) {
  const held = `${Math.round(HELD_SHARE * 100)}%`;

  return (
    <View
      pointerEvents="none"
      style={[
        styles.fade,
        {
          height,
          backgroundImage: `linear-gradient(to bottom, ${ground}, ${ground} ${held}, ${clearOf(ground)})`,
        },
      ]}
    />
  );
}
