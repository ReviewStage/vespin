import { type NativeStackNavigationProp, useNavigation, useRoute } from "expo-router";
import { useEffect, useLayoutEffect, useState } from "react";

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

export function usePushLanded(): boolean {
  const navigation = useNavigation<NativeStackNavigationProp<Record<string, undefined>>>();
  const { key } = useRoute();
  const [landed, setLanded] = useState(() => navigation.getState()?.routes[0]?.key === key);

  useLayoutEffect(
    () =>
      landed
        ? undefined
        : navigation.addListener("transitionEnd", (event) => {
            if (!event.data.closing) setLanded(true);
          }),
    [navigation, landed],
  );

  return landed;
}
