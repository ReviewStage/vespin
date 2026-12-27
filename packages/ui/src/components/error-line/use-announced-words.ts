import { type RefObject, useEffect, useRef } from "react";
import { ANNOUNCE, type Announce, announce, type Retire } from "../announcer/announcer.js";

export function useAnnouncedWords(
  level: Announce = ANNOUNCE.POLITE,
): RefObject<HTMLSpanElement | null> {
  const words = useRef<HTMLSpanElement>(null);
  const said = useRef<string | undefined>(undefined);
  const taken = useRef<Retire>(() => undefined);
  useEffect(() => {
    const now = words.current?.textContent ?? "";
    const first = said.current === undefined;

    if (now === said.current) return;
    said.current = now;
    taken.current();

    if (!first) taken.current = announce(level, now);
  });
  useEffect(() => () => taken.current(), []);

  return words;
}
