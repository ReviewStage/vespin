import { useIsFocused } from "expo-router";
import { useEffect, useEffectEvent, useRef } from "react";
import { StyleSheet, useWindowDimensions, View } from "react-native";
import { useSafeAreaFrame, useSafeAreaInsets } from "react-native-safe-area-context";
import { reportHomeTurn } from "./crash-reports.js";
import { type HomeTurn, isLandscape, turnLeftBehind } from "./home-turn-model.js";

const SETTLED_MS = 1000;

const sizeOf = ({ width, height }: HomeTurn["frame"]) => ({ width, height });

export function HomeTurnWatch() {
  const { width, height } = useWindowDimensions();
  const frame = sizeOf(useSafeAreaFrame());
  const { top, right, bottom, left } = useSafeAreaInsets();
  const inFront = useIsFocused();
  const laidOut = useRef<HomeTurn["laidOut"] | undefined>(undefined);
  const landscape = isLandscape(frame);
  const turn = useRef({ landscape, covered: false });

  const check = useEffectEvent(() => {
    if (laidOut.current === undefined) return;

    const seen: HomeTurn = {
      frame,
      window: { width, height },
      laidOut: laidOut.current,
      insets: { top, right, bottom, left },
      turnedCovered: turn.current.covered,
    };

    if (turnLeftBehind(seen)) reportHomeTurn(seen);
  });

  useEffect(() => {
    if (turn.current.landscape !== landscape) turn.current = { landscape, covered: !inFront };

    if (!inFront) return undefined;
    const settled = setTimeout(check, SETTLED_MS);

    return () => clearTimeout(settled);
  }, [landscape, inFront]);

  return (
    <View
      collapsable={false}
      pointerEvents="none"
      style={StyleSheet.absoluteFill}
      onLayout={({ nativeEvent }) => {
        laidOut.current = sizeOf(nativeEvent.layout);
      }}
    />
  );
}
