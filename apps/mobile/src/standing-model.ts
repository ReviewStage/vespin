import { type IosTab, iosTabOfGroup } from "@repo/features/ios-app-links";
import type { EffectCallback } from "react";

export interface StandingNavigator {
  readonly getState: () =>
    | {
        readonly index: number;
        readonly routes: readonly { readonly key: string; readonly name: string }[];
      }
    | undefined;
  readonly addListener: (event: "focus" | "blur" | "state", heard: () => void) => () => void;
}

export interface StandingScreen {
  readonly navigation: StandingNavigator & { readonly isFocused: () => boolean };
  readonly tabs: StandingNavigator | undefined;
  readonly routeKey: string | undefined;
  readonly tab: IosTab | undefined;
}

function frontOf(navigator: StandingNavigator) {
  const state = navigator.getState();

  return state?.routes[state.index];
}

function tabInFront(tabs: StandingNavigator): IosTab | undefined {
  return iosTabOfGroup(frontOf(tabs)?.name);
}

export function anotherTabInFront(
  tabs: StandingNavigator | undefined,
  own: IosTab | undefined,
): boolean {
  return tabs !== undefined && own !== undefined && tabInFront(tabs) !== own;
}

function stands({ navigation, tabs, routeKey, tab }: StandingScreen): boolean {
  if (navigation.isFocused()) return true;

  if (tabs === undefined || routeKey === undefined || tab === undefined) return false;

  return frontOf(navigation)?.key === routeKey && tabInFront(tabs) === tab;
}

export function whileStanding(screen: StandingScreen, effect: EffectCallback): () => void {
  let standing = false;
  let cleanup: ReturnType<EffectCallback>;

  const settle = () => {
    const now = stands(screen);

    if (now === standing) return;
    standing = now;

    if (now) {
      cleanup = effect();
    } else {
      cleanup?.();
      cleanup = undefined;
    }
  };

  settle();

  const stops = [
    screen.navigation.addListener("focus", settle),
    screen.navigation.addListener("blur", settle),
    screen.navigation.addListener("state", settle),
    screen.tabs?.addListener("state", settle),
  ];

  return () => {
    for (const stop of stops) stop?.();
    cleanup?.();
  };
}
