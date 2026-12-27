import { BUZZ, buzz } from "@repo/ui-native";
import { setStringAsync } from "expo-clipboard";

export function copyWords(words: string, failed: string): void {
  setStringAsync(words)
    .then(() => buzz(BUZZ.LIGHT))
    .catch((cause: unknown) => {
      console.error(failed, cause);
      buzz(BUZZ.ERROR);
    });
}
