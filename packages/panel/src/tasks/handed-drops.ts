import { DROP_PAYLOAD, type Dropped } from "@repo/ui";
import { useEffect, useLayoutEffect, useRef } from "react";

export interface HandedDrop {
  readonly files: readonly File[];
  readonly words: string | undefined;
}

const UNHEARD_FOR_MS = 10_000;

const handed = new Map<string, HandedDrop>();
const unheard = new Map<string, number>();
const hearers = new Set<() => void>();
const offers = new Set<() => void>();

function fresh(at: number): boolean {
  return Date.now() - at <= UNHEARD_FOR_MS;
}

function joinedWords(was: string | undefined, now: string | undefined): string | undefined {
  if (was === undefined) return now;

  return now === undefined ? was : `${was}\n${now}`;
}

export function useHandedDropsOwner(account: string | undefined): void {
  useLayoutEffect(() => {
    handed.clear();
    unheard.clear();
  }, [account]);
}

export function handDrop(to: string, drop: HandedDrop): boolean {
  if (drop.files.length === 0 && drop.words === undefined) return false;
  const was = handed.get(to);

  handed.set(
    to,
    was === undefined
      ? drop
      : { files: [...was.files, ...drop.files], words: joinedWords(was.words, drop.words) },
  );
  unheard.set(to, Date.now());

  for (const hear of hearers) hear();

  for (const offer of offers) offer();

  return true;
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
      const drop = handed.get(to);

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

export function useDropsHanded(to: string | undefined, heard: () => void): void {
  const latest = useRef(heard);
  latest.current = heard;

  useEffect(() => {
    if (to === undefined) return undefined;

    const hear = () => {
      const at = unheard.get(to);

      if (at === undefined) return;
      unheard.delete(to);

      if (fresh(at)) latest.current();
    };

    hear();
    hearers.add(hear);

    return () => {
      hearers.delete(hear);
    };
  }, [to]);
}

export const DROPPED_KINDS = [DROP_PAYLOAD.FILES, DROP_PAYLOAD.LINK, DROP_PAYLOAD.TEXT];

export function handedOf(dropped: Dropped): HandedDrop {
  if (dropped.kind === DROP_PAYLOAD.FILES) return { files: dropped.files, words: undefined };

  const words = dropped.kind === DROP_PAYLOAD.LINK ? dropped.link : dropped.text.trim();

  return { files: [], words: words === "" ? undefined : words };
}
