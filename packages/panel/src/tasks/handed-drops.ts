import { DROP_PAYLOAD, type Dropped } from "@repo/ui";
import { useEffect, useRef } from "react";

export interface HandedDrop {
  readonly files: readonly File[];
  readonly words: string | undefined;
}

const HANDED_FOR_MS = 10_000;

interface Held {
  readonly drop: HandedDrop;
  readonly at: number;
}

const handed = new Map<string, Held>();
const offers = new Set<() => void>();

function joinedWords(was: string | undefined, now: string | undefined): string | undefined {
  if (was === undefined) return now;

  return now === undefined ? was : `${was}\n${now}`;
}

function heldNow(to: string): HandedDrop | undefined {
  const held = handed.get(to);

  if (held === undefined) return undefined;

  if (Date.now() - held.at <= HANDED_FOR_MS) return held.drop;
  handed.delete(to);

  return undefined;
}

export function handDrop(to: string, drop: HandedDrop): void {
  const was = heldNow(to);

  handed.set(to, {
    drop:
      was === undefined
        ? drop
        : { files: [...was.files, ...drop.files], words: joinedWords(was.words, drop.words) },
    at: Date.now(),
  });

  for (const offer of offers) offer();
}

export function useHandedDrops(
  to: string | undefined,
  take: (drop: HandedDrop) => boolean,
  ready: boolean,
): void {
  const latest = useRef(take);
  latest.current = take;

  useEffect(() => {
    if (to === undefined || !ready) return undefined;

    const offer = () => {
      const drop = heldNow(to);

      if (drop === undefined || !latest.current(drop)) return;
      handed.delete(to);
    };

    offer();
    offers.add(offer);

    return () => {
      offers.delete(offer);
    };
  }, [to, ready]);
}

export function useDropsHanded(to: string | undefined, handed: () => void): void {
  const latest = useRef(handed);
  latest.current = handed;

  useEffect(() => {
    if (to === undefined) return undefined;

    const hear = () => {
      if (heldNow(to) !== undefined) latest.current();
    };

    hear();
    offers.add(hear);

    return () => {
      offers.delete(hear);
    };
  }, [to]);
}

export const DROPPED_KINDS = [DROP_PAYLOAD.FILES, DROP_PAYLOAD.LINK, DROP_PAYLOAD.TEXT];

export function handedOf(dropped: Dropped): HandedDrop {
  if (dropped.kind === DROP_PAYLOAD.FILES) return { files: dropped.files, words: undefined };

  const words = dropped.kind === DROP_PAYLOAD.LINK ? dropped.link : dropped.text.trim();

  return { files: [], words: words === "" ? undefined : words };
}
