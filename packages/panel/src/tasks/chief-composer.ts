import { useKeptShown, whileKeptShown } from "@repo/ui";
import { type RefObject, useEffect, useRef, useSyncExternalStore } from "react";
import { EDITOR_ROOT_SELECTOR } from "../description-editor/contract.js";
import {
  agentPageLoaded,
  landPlaces,
  managerChatLoaded,
  PLACE_ON_DEMAND,
} from "../desktop/pages-on-demand.js";

let asked = 0;

let answered = 0;

const ASK_WAITS_MS = 2000;

const LANDING_WAITS_MS = 10_000;

const CHIEF_PLACES = [PLACE_ON_DEMAND.PAGE, PLACE_ON_DEMAND.CHAT] as const;

let pendingUntil: number | undefined;

let askedAt = Number.NEGATIVE_INFINITY;

const hearers = new Set<() => void>();

function hearAsks(hear: () => void): () => void {
  hearers.add(hear);

  return () => hearers.delete(hear);
}

function asksNow(): number {
  return asked;
}

function askFresh(): boolean {
  return performance.now() <= askedAt + ASK_WAITS_MS;
}

export function caretAtEnd(field: HTMLElement): void {
  const selection = field.ownerDocument.getSelection();

  if (selection === null) return;
  const end = field.ownerDocument.createRange();
  end.selectNodeContents(field);
  end.collapse(false);
  selection.removeAllRanges();
  selection.addRange(end);
}

function takeAsk(box: RefObject<HTMLElement | null>): () => void {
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
}

function askNow(): void {
  asked += 1;
  askedAt = performance.now();
  pendingUntil = askedAt + ASK_WAITS_MS;

  for (const hear of hearers) hear();
}

function askOnceLanded(): void {
  const pressedAt = performance.now();

  void landPlaces(CHIEF_PLACES).then(() => {
    if (performance.now() <= pressedAt + LANDING_WAITS_MS) askNow();
  });
}

export function askChiefComposer(): void {
  if (agentPageLoaded() && managerChatLoaded()) askNow();
  else askOnceLanded();
}

export function useChiefAsks(heard: () => void, hears: boolean): void {
  const page = useKeptShown();
  const asks = useSyncExternalStore(hearAsks, asksNow, asksNow);
  const heardNow = useRef(heard);
  heardNow.current = heard;

  useEffect(
    () =>
      whileKeptShown(page, () => {
        if (!hears || asks === answered || !askFresh()) return undefined;
        answered = asks;
        heardNow.current();

        return undefined;
      }),
    [asks, hears, page],
  );
}

export function useChiefComposerAsks(box: RefObject<HTMLElement | null>, hears: boolean): void {
  const page = useKeptShown();
  const asks = useSyncExternalStore(hearAsks, asksNow, asksNow);

  useEffect(() => {
    if (!hears) return;

    return whileKeptShown(page, () => {
      if (pendingUntil === undefined) return undefined;

      return takeAsk(box);
    });
  }, [box, asks, hears, page]);
}
