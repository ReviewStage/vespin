/**
 * chief-composer.ts -- ⌘N's ask that the reader's Chief of Staff's box take the caret, and the hooks its page and chat hear it by.
 *
 * ⌘N messages the reader's Chief of Staff: it opens their Chief of Staff's
 * page (`desktop-shell.tsx`) and asks its box for the caret. The page goes
 * back to its chat where another view stood (`desktop-agent-page.tsx`), and
 * a chat the ask mounts takes the caret as its box mounts, as every agent's
 * box does; one already standing takes it on the ask, which this carries as
 * a count raised per press, an event rather than state, so a page or a box
 * mounting after a press takes nothing from a count raised before it.
 */

import { type RefObject, useEffect, useRef, useSyncExternalStore } from "react";
import { EDITOR_ROOT_SELECTOR } from "../description-editor/contract.js";

/** How many times ⌘N asked for the box, since the window opened. */
let asked = 0;

/** Who hears an ask: each Chief of Staff's page and chat drawn. */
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
 * Runs `heard` at each ask made while its caller stands, where it `hears`
 * them: the reader's Chief of Staff's page or chat. Its first draw asks
 * nothing, as a page or box mounting answers for itself.
 */
export function useChiefAsks(heard: () => void, hears: boolean): void {
  const asks = useSyncExternalStore(hearAsks, asksNow, asksNow);
  const seen = useRef(asks);
  const heardNow = useRef(heard);
  heardNow.current = heard;

  useEffect(() => {
    if (asks === seen.current) return;
    seen.current = asks;

    if (hears) heardNow.current();
  }, [asks, hears]);
}

/** Hands the words of the box under `box` the caret at each ask, where it `hears` them: the reader's Chief of Staff's chat on screen. */
export function useChiefComposerAsks(box: RefObject<HTMLElement | null>, hears: boolean): void {
  useChiefAsks(() => box.current?.querySelector<HTMLElement>(EDITOR_ROOT_SELECTOR)?.focus(), hears);
}
