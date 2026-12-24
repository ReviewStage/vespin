import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { type DraftStores, draftStores } from "../kept-draft-files.js";

const DRAFT_PAUSE_MS = 250;

interface PendingNote {
  readonly note: string;
  readonly itemId: string;
  readonly stores: DraftStores;
}

export function useDraftNote(
  itemId: string,
  shared: string,
  publish: (note: string) => void,
  listenAway: (flush: () => void) => () => void,
) {
  const [pending, setPending] = useState<PendingNote>();

  const waiting = useRef<{ draft: PendingNote; timer: ReturnType<typeof setTimeout> } | undefined>(
    undefined,
  );

  const publishRef = useRef(publish);

  useLayoutEffect(() => {
    publishRef.current = publish;
  }, [publish]);

  const flush = useCallback((sent?: string) => {
    const next = waiting.current;

    if (next === undefined) return;
    waiting.current = undefined;
    clearTimeout(next.timer);

    if (next.draft.stores === draftStores()) publishRef.current(sent ?? next.draft.note);
    setPending(undefined);
  }, []);

  useLayoutEffect(() => {
    const stop = listenAway(flush);

    return () => {
      stop();
      flush();
    };
  }, [itemId, listenAway, flush]);

  const onNote = useCallback(
    (note: string) => {
      if (waiting.current !== undefined) clearTimeout(waiting.current.timer);
      const draft = { note, itemId, stores: draftStores() };
      waiting.current = { draft, timer: setTimeout(flush, DRAFT_PAUSE_MS) };
      setPending(draft);
    },
    [itemId, flush],
  );

  return {
    note: pending?.itemId === itemId && pending.stores === draftStores() ? pending.note : shared,
    onNote,
    flush,
  };
}
