/**
 * chief-composer.ts -- ⌘N's ask that the reader's Chief of Staff's box take the caret, and the hook its chat hears it by.
 *
 * ⌘N messages the reader's Chief of Staff: it opens their Chief of Staff's
 * chat (`desktop-shell.tsx`) and asks its box for the caret. A chat opened by
 * the press takes the caret as its box mounts, as every agent's box does;
 * one already standing takes it on the ask, which this carries as a count
 * raised per press, an event rather than state, so a box mounting after a
 * press takes nothing from a count raised before it.
 */

import { type RefObject, useEffect, useRef, useSyncExternalStore } from "react";
import { EDITOR_ROOT_SELECTOR } from "../description-editor/contract.js";

/** How many times ⌘N asked for the box, since the window opened. */
let asked = 0;

/** Who hears an ask: each Chief of Staff's chat drawn. */
const hearers = new Set<() => void>();

/** Hears each ask until the answer it gives is called. */
function hearAsks(hear: () => void): () => void {
  hearers.add(hear);

  return () => hearers.delete(hear);
}

/** How many asks stand so far. */
function asksNow(): number {
  return asked;
}

/** Asks the reader's Chief of Staff's box, wherever it stands drawn, for the caret. */
export function askChiefComposer(): void {
  asked += 1;

  for (const hear of hearers) hear();
}

/**
 * Hands the words of the box under `box` the caret at each ask made while
 * it stands, where it `hears` them: the reader's Chief of Staff's chat on
 * screen. Its first draw is its box's own `takesFocus` to decide.
 */
export function useChiefComposerAsks(box: RefObject<HTMLElement | null>, hears: boolean): void {
  const asks = useSyncExternalStore(hearAsks, asksNow, asksNow);
  const seen = useRef(asks);

  useEffect(() => {
    if (asks === seen.current) return;
    seen.current = asks;

    if (hears) box.current?.querySelector<HTMLElement>(EDITOR_ROOT_SELECTOR)?.focus();
  }, [box, asks, hears]);
}
