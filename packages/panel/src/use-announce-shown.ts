import { type Announce, useKeptAnnounce } from "@repo/ui";
import { useEffect } from "react";

export function useAnnounceShown(level: Announce, words: string): void {
  const say = useKeptAnnounce();
  useEffect(() => say(level, words), [level, words, say]);
}
