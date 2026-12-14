import { scheduleAfterPushTransition } from "@repo/ui-native";
import { type NativeStackNavigationProp, useNavigation } from "expo-router";
import { useEffect, useLayoutEffect, useState } from "react";

export function useAfterPushTransition(): boolean {
  const navigation = useNavigation<NativeStackNavigationProp<Record<string, undefined>>>();
  const [settled, setSettled] = useState(false);

  useLayoutEffect(() => {
    if (settled) return undefined;

    return scheduleAfterPushTransition(
      {
        onStart: (listener) =>
          navigation.addListener("transitionStart", (event) => listener(event.data.closing)),
        onEnd: (listener) =>
          navigation.addListener("transitionEnd", (event) => listener(event.data.closing)),
        afterInteractions: (run) => {
          let frame = requestAnimationFrame(() => {
            frame = requestAnimationFrame(run);
          });

          return () => cancelAnimationFrame(frame);
        },
        setTimeout: (run, ms) => {
          const timer = setTimeout(run, ms);

          return () => clearTimeout(timer);
        },
      },
      () => setSettled(true),
      { expectTransition: navigation.canGoBack() },
    );
  }, [navigation, settled]);

  return settled;
}

export function usePushStood(): boolean {
  const navigation = useNavigation<NativeStackNavigationProp<Record<string, undefined>>>();
  const [stood, setStood] = useState(false);

  useEffect(
    () =>
      navigation.addListener("transitionEnd", (event) => {
        if (!event.data.closing) setStood(true);
      }),
    [navigation],
  );

  return stood;
}

export function usePushStarted(): boolean {
  const navigation = useNavigation<NativeStackNavigationProp<Record<string, undefined>>>();
  const [started, setStarted] = useState(false);

  useLayoutEffect(() => {
    const start = (event: { readonly data: { readonly closing: boolean } }) => {
      if (!event.data.closing) setStarted(true);
    };

    const stopStart = navigation.addListener("transitionStart", start);
    const stopEnd = navigation.addListener("transitionEnd", start);

    return () => {
      stopStart();
      stopEnd();
    };
  }, [navigation]);

  return started;
}
