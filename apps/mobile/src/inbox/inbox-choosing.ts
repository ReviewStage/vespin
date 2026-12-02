import { heldValue, useHeldValue } from "@repo/ui-native";

type Choosing = { readonly on: false } | { readonly on: true; readonly chosen: readonly string[] };

const OFF: Choosing = { on: false };

const now = heldValue<Choosing>(OFF);

interface InboxChoosing {
  readonly choosing: Choosing;
  readonly start: () => void;
  readonly stop: () => void;
  readonly choose: (chosen: readonly string[]) => void;
}

export function useInboxChoosing(): InboxChoosing {
  const choosing = useHeldValue(now);

  return {
    choosing,
    start: () => now.set({ on: true, chosen: [] }),
    stop: () => now.set(OFF),
    choose: (chosen) => now.set({ on: true, chosen }),
  };
}

export function useInboxChoosingOn(): boolean {
  return useHeldValue(now, (choosing) => choosing.on);
}
