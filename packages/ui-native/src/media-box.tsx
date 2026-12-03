import type { ReactElement } from "react";
import { StyleSheet, View } from "react-native";
import type { MediaFrame } from "./media-frame.js";

const styles = StyleSheet.create({
  box: { width: "100%" },
});

export function MediaBox({
  frame,
  children,
}: {
  readonly frame: MediaFrame | undefined;
  readonly children: ReactElement;
}) {
  if (frame === undefined) return children;

  return <View style={[styles.box, { maxWidth: frame.width }]}>{children}</View>;
}
