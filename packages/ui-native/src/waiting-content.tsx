import { WAITING_SEND_WORDS } from "@repo/features/inbox-undelivered";
import type { ReactNode } from "react";
import { type StyleProp, StyleSheet, View, type ViewStyle } from "react-native";
import { useServiceReached } from "./offline-read-model.js";
import { SPACE } from "./tokens/space.js";

const styles = StyleSheet.create({
  waiting: { opacity: 0.55 },
  heard: { position: "absolute", top: 0, start: 0, width: SPACE.S1, height: SPACE.S1 },
});

export function waitingDim(waiting: boolean | undefined): ViewStyle | undefined {
  return waiting === true ? styles.waiting : undefined;
}

function WaitingHeard() {
  const reached = useServiceReached();

  return (
    <View
      accessible
      accessibilityLabel={reached ? WAITING_SEND_WORDS.SENDING : WAITING_SEND_WORDS.OFFLINE}
      pointerEvents="none"
      style={styles.heard}
    />
  );
}

export function WaitingContent({
  waiting,
  style,
  children,
}: {
  readonly waiting: boolean | undefined;
  readonly style?: StyleProp<ViewStyle> | undefined;
  readonly children: ReactNode;
}) {
  return (
    <View style={[style, waitingDim(waiting)]}>
      {children}
      {waiting === true ? <WaitingHeard /> : null}
    </View>
  );
}
