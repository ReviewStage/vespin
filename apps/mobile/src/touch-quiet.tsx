import type { ReactNode } from "react";
import { type GestureResponderEvent, StyleSheet, View } from "react-native";

const styles = StyleSheet.create({
  fill: { flex: 1 },
});

let down = 0;

let touchedAt = Number.NEGATIVE_INFINITY;

function touched({ nativeEvent }: GestureResponderEvent): void {
  down = nativeEvent.touches.length;
  touchedAt = performance.now();
}

function released(): void {
  down = 0;
  touchedAt = performance.now();
}

export function touchQuietFor(ms: number): boolean {
  return down === 0 && performance.now() - touchedAt >= ms;
}

export function TouchWatch({ children }: { readonly children: ReactNode }) {
  return (
    <View
      style={styles.fill}
      onTouchStartCapture={touched}
      onTouchMoveCapture={touched}
      onTouchEndCapture={touched}
      onTouchCancelCapture={released}
    >
      {children}
    </View>
  );
}
