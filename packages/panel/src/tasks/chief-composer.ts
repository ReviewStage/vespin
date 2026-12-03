import { type RefObject, useEffect, useRef, useSyncExternalStore } from "react";
import { EDITOR_ROOT_SELECTOR } from "../description-editor/contract.js";

let asked = 0;

const ASK_WAITS_MS = 2000;

let pendingUntil: number | undefined;

const hearers = new Set<() => void>();

function hearAsks(hear: () => void): () => void {
  hearers.add(hear);

  return () => hearers.delete(hear);
}

function asksNow(): number {
  return asked;
}

// Whether an ask is still waiting on a box to take the caret.
function askPending(): boolean {
  return pendingUntil !== undefined && performance.now() <= pendingUntil;
}

// Note that the caret goes after the box's words, so words laid in for the reader to finish are finished where they stop.
function caretAtEnd(field: HTMLElement): void {
  const selection = field.ownerDocument.getSelection();

  if (selection === null) return;
  const end = field.ownerDocument.createRange();
  end.selectNodeContents(field);
  end.collapse(false);
  selection.removeAllRanges();
  selection.addRange(end);
}

export function askChiefComposer(): void {
  asked += 1;
  pendingUntil = performance.now() + ASK_WAITS_MS;

  for (const hear of hearers) hear();
}

// Note that a page mounted by the ask's own move hears the ask still waiting, so a chat that reopens on another tab turns to its messages.
export function useChiefAsks(heard: () => void, hears: boolean): void {
  const asks = useSyncExternalStore(hearAsks, asksNow, asksNow);
  const seen = useRef(askPending() ? asks - 1 : asks);
  const heardNow = useRef(heard);
  heardNow.current = heard;

  useEffect(() => {
    if (asks === seen.current) return;
    seen.current = asks;

    if (hears) heardNow.current();
  }, [asks, hears]);
}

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
      caretAtEnd(field);
      pendingUntil = undefined;
    };

    take();

    return () => cancelAnimationFrame(frame);
  }, [box, asks, hears]);
}
