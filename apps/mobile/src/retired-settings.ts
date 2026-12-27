import { Settings } from "react-native";

const RETIRED_KEYS = ["newTaskDrafts", "notificationAskDismissed"] as const;

export function forgetRetiredSettings(): void {
  const kept = RETIRED_KEYS.filter((key) => Settings.get(key) !== undefined);

  if (kept.length > 0) Settings.set(Object.fromEntries(kept.map((key) => [key, null])));
}
