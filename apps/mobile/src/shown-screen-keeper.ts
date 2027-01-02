import { usePathname, useSegments } from "expo-router";
import { useLayoutEffect } from "react";
import { noteTapAnswered } from "./repeat-taps.js";
import { screenNameOf } from "./replay-account.js";
import { noteScreen } from "./shown-screen.js";

export function ShownScreenKeeper(): null {
  const screen = screenNameOf(useSegments());
  const path = usePathname();

  useLayoutEffect(() => noteScreen(screen, performance.now()), [screen]);
  useLayoutEffect(noteTapAnswered, [path]);

  return null;
}
