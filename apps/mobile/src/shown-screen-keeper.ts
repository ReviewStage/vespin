import { useSegments } from "expo-router";
import { useLayoutEffect } from "react";
import { screenNameOf } from "./replay-account.js";
import { noteScreen } from "./shown-screen.js";

export function ShownScreenKeeper(): null {
  const screen = screenNameOf(useSegments());

  useLayoutEffect(() => noteScreen(screen, performance.now()), [screen]);

  return null;
}
