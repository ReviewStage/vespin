import { useCallback, useContext, useEffect, useRef } from "react";
import { RowListScrollContext } from "./row-open.js";

type LaidOut = { readonly nativeEvent: { readonly layout: { readonly height: number } } };

export function useUnderBar(onUnderBar: ((under: boolean) => void) | undefined) {
  const scroll = useContext(RowListScrollContext);
  const height = useRef<number | undefined>(undefined);
  const scrolled = useRef(0);

  const look = useCallback(() => {
    if (height.current !== undefined) onUnderBar?.(scrolled.current >= height.current);
  }, [onUnderBar]);

  useEffect(
    () =>
      scroll?.watch((now) => {
        scrolled.current = now;
        look();
      }),
    [scroll, look],
  );

  return ({ nativeEvent }: LaidOut) => {
    height.current = nativeEvent.layout.height;
    look();
  };
}
