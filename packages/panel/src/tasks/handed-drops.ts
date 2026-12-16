import type { ListRowDrop } from "@repo/ui";
import { useEffect, useRef, useState } from "react";

export interface HandedDrop {
  readonly files: readonly File[];
  readonly words: string | undefined;
}

const CARRIED = {
  FILES: "Files",
  TEXT: "text/plain",
  LINKS: "text/uri-list",
} as const;

const CARRIED_TYPES: readonly string[] = Object.values(CARRIED);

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

function firstLink(list: string): string {
  return (
    list
      .split(/\r?\n/u)
      .map((line) => line.trim())
      .find((line) => line !== "" && !line.startsWith("#")) ?? ""
  );
}

export interface DroppedData {
  readonly files: ArrayLike<File>;
  readonly getData: (format: string) => string;
}

export function droppedOf(transfer: DroppedData): HandedDrop | undefined {
  const files = Array.from(transfer.files);

  if (files.length > 0) return { files, words: undefined };
  const text = transfer.getData(CARRIED.TEXT).trim();
  const words = text === "" ? firstLink(transfer.getData(CARRIED.LINKS)) : text;

  return words === "" ? undefined : { files: [], words };
}

function carriesDrop(transfer: DataTransfer): boolean {
  return transfer.types.some((type) => CARRIED_TYPES.includes(type));
}

export function useRowDrop(
  take: ((drop: HandedDrop) => void) | undefined,
): ListRowDrop | undefined {
  const [over, setOver] = useState(false);

  if (take === undefined) return undefined;

  return {
    over,
    onDragOver: (event) => {
      if (!carriesDrop(event.dataTransfer)) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "copy";
      setOver(true);
    },
    onDragLeave: (event) => {
      const into = event.relatedTarget;

      if (!(into instanceof Node && event.currentTarget.contains(into))) setOver(false);
    },
    onDrop: (event) => {
      setOver(false);
      const drop = droppedOf(event.dataTransfer);

      if (drop === undefined) return;
      event.preventDefault();
      take(drop);
    },
  };
}
