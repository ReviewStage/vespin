import { type ComponentRef, useEffect, useEffectEvent, useRef } from "react";
import { Dimensions, findNodeHandle, StyleSheet, useWindowDimensions, View } from "react-native";
import { useSafeAreaFrame, useSafeAreaInsets } from "react-native-safe-area-context";
import { reportHomeTurn } from "./crash-reports.js";
import { crashReportsModule } from "./crash-reports-module.js";
import { type HomeTurnLook, isLandscape, turnLeftBehind } from "./home-turn-model.js";
import { useOnScreen } from "./use-on-screen.js";

const FIRST_LOOK_MS = 1000;

const LATER_LOOK_MS = 4000;

const sizeOf = ({ width, height }: HomeTurnLook["frame"]) => ({ width, height });

export function HomeTurnWatch() {
  const windowDrawn = sizeOf(useWindowDimensions());
  const frame = sizeOf(useSafeAreaFrame());
  const { top, right, bottom, left } = useSafeAreaInsets();
  const onScreen = useOnScreen();
  const mark = useRef<ComponentRef<typeof View>>(null);
  const laidOut = useRef<HomeTurnLook["laidOut"] | undefined>(undefined);
  const landscape = isLandscape(frame);
  const turn = useRef({ landscape, away: false });

  const look = useEffectEvent(async (): Promise<HomeTurnLook | undefined> => {
    const viewTag = findNodeHandle(mark.current);

    if (viewTag == null || laidOut.current === undefined) return undefined;

    const seen = {
      frame,
      windowDrawn,
      windowNow: sizeOf(Dimensions.get("window")),
      laidOut: laidOut.current,
      insets: { top, right, bottom, left },
    };

    return { ...seen, views: await crashReportsModule.framesAround(viewTag) };
  });

  useEffect(() => {
    if (turn.current.landscape !== landscape) turn.current = { landscape, away: !onScreen };

    if (!onScreen) return undefined;
    const turnedAway = turn.current.away;
    let ended = false;
    let first: HomeTurnLook | undefined;
    let next: ReturnType<typeof setTimeout>;

    const lookLater = async () => {
      const later = await look();

      if (ended || first === undefined) return;
      reportHomeTurn({ first, later, turnedAway });
      first = undefined;
    };

    const lookFirst = async () => {
      const seen = await look();

      if (ended || seen === undefined || !turnLeftBehind(seen)) return;
      first = seen;
      next = setTimeout(lookLater, LATER_LOOK_MS);
    };

    next = setTimeout(lookFirst, FIRST_LOOK_MS);

    return () => {
      ended = true;
      clearTimeout(next);

      if (first !== undefined) reportHomeTurn({ first, later: undefined, turnedAway });
    };
  }, [landscape, onScreen]);

  return (
    <View
      ref={mark}
      collapsable={false}
      pointerEvents="none"
      style={StyleSheet.absoluteFill}
      onLayout={({ nativeEvent }) => {
        laidOut.current = sizeOf(nativeEvent.layout);
      }}
    />
  );
}
