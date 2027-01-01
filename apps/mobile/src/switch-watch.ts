import { switchWatch } from "@repo/features/switch-watch";
import { AppState } from "react-native";

export function onBackground(left: () => void): () => void {
  const away = AppState.addEventListener("change", (next) => {
    if (next === "background") left();
  });

  return () => away.remove();
}

export const switches = switchWatch(onBackground);
