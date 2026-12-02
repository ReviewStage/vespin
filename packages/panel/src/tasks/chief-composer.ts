/**
 * chief-composer.ts -- ⌘N's ask that the reader's Chief of Staff's box take the caret, and the hooks its page and chat hear it by.
 *
 * ⌘N messages the reader's Chief of Staff: it opens their Chief of Staff's
 * page (`desktop-shell.tsx`) and asks its box for the caret. The page goes
 * back to its chat where another view stood (`desktop-agent-page.tsx`), and
 * the chat's box takes the caret: one already standing at the ask, and one
 * the ask mounts once its field is drawn, since a phone's box takes no caret
 * of its own as it mounts. The page hears each ask as a count raised per
 * press, an event, so a page mounting after a press goes back to nothing;
 * the box's ask stands pending for a moment, until a box takes it, so it
 * reaches the box the press itself opened and not one opened much later.
 */

import { type RefObject, useEffect, useRef, useSyncExternalStore } from "react";
import { EDITOR_ROOT_SELECTOR } from "../description-editor/contract.js";

/** How many times ⌘N asked for the box, since the window opened. */
let asked = 0;

/** How long an ask waits for a box to take it, in milliseconds: the time the press's move takes to draw the chat and its field. */
const ASK_WAITS_MS = 2000;

/** Until when the last ask waits for a box to take the caret, on the clock `performance.now` reads; none once one took it or it gave up. */
let pendingUntil: number | undefined;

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
  pendingUntil = performance.now() + ASK_WAITS_MS;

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

/**
 * Hands the words of the box under `box` the caret at the ask pending, where
 * it `hears` it: the reader's Chief of Staff's chat on screen. Note that a
 * box the ask mounts may draw its field a frame or more after it mounts, so
 * the hand waits a frame at a time for it while the ask stands.
 */
export function useChiefComposerAsks(box: RefObject<HTMLElement | null>, hears: boolean): void {
  const asks = useSyncExternalStore(hearAsks, asksNow, asksNow);

  useEffect(() => {
    if (!hears || pendingUntil === undefined) return;
    let frame = 0;

    const take = () => {
      if (pendingUntil === undefined || performance.now() > pendingUntil) {
        pendingUntil = undefined;

        return;
      }

      const field = box.current?.querySelector<HTMLElement>(EDITOR_ROOT_SELECTOR);

      if (field === null || field === undefined) {
        frame = requestAnimationFrame(take);

        return;
      }

      field.focus();
      pendingUntil = undefined;
    };

    take();

    return () => cancelAnimationFrame(frame);
  }, [box, asks, hears]);
}
