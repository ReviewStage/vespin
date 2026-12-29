import { AppState, type AppStateStatus } from "react-native";

export interface AppStates {
  readonly currentState: string | null | undefined;
  readonly addEventListener: (
    event: "change",
    listener: (state: AppStateStatus) => void,
  ) => { readonly remove: () => void };
}

export function appActiveOver(states: AppStates) {
  return (listener: (active: boolean) => void): (() => void) => {
    let active = states.currentState !== "background";
    listener(active);

    const subscription = states.addEventListener("change", (state) => {
      const next = state === "active" || (active && state !== "background");

      if (next === active) return;
      active = next;
      listener(active);
    });

    return () => subscription.remove();
  };
}

export const onAppActiveChanged = appActiveOver(AppState);
