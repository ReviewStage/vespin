import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { AppState } from "react-native";

const DRAFT_PAUSE_MS = 250;

interface PendingNote {
  readonly note: string;
  readonly itemId: string;
  readonly shared: string;
}

export function useDraftNote(itemId: string, shared: string, publish: (note: string) => void) {
  const [pending, setPending] = useState<PendingNote>();

  const waiting = useRef<
    | {
        draft: PendingNote;
        publish: (note: string) => void;
        timer: ReturnType<typeof setTimeout>;
      }
    | undefined
  >(undefined);

  const takePending = useCallback(() => {
    const next = waiting.current;

    if (next === undefined) return undefined;
    waiting.current = undefined;
    clearTimeout(next.timer);
    setPending(undefined);

    return next;
  }, []);

  const flush = useCallback(
    (sent?: string) => {
      const next = takePending();

      if (next !== undefined) next.publish(sent ?? next.draft.note);
    },
    [takePending],
  );

  useLayoutEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "inactive" || state === "background") flush();
    });

    return () => {
      subscription.remove();
      flush();
    };
  }, [itemId, flush]);

  useLayoutEffect(() => {
    const draft = waiting.current?.draft;

    if (draft?.itemId === itemId && draft.shared !== shared) takePending();
  }, [itemId, shared, takePending]);

  const onNote = useCallback(
    (note: string) => {
      if (waiting.current !== undefined) clearTimeout(waiting.current.timer);
      const draft = { note, itemId, shared };
      waiting.current = { draft, publish, timer: setTimeout(flush, DRAFT_PAUSE_MS) };
      setPending(draft);
    },
    [itemId, shared, publish, flush],
  );

  return {
    note: pending?.itemId === itemId && pending.shared === shared ? pending.note : shared,
    onNote,
    flush,
  };
}
