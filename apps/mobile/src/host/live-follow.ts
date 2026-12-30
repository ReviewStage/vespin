import { useEffect, useEffectEvent } from "react";
import { logRefused } from "../log-refused.js";

type OpenedFollow = AsyncIteratorObject<unknown, unknown, unknown>;

function holdFollow(open: () => Promise<OpenedFollow>): () => void {
  let held = true;
  let stream: OpenedFollow | undefined;

  const drain = async (opened: OpenedFollow) => {
    stream = opened;

    if (!held) {
      await opened.return?.();

      return;
    }

    for await (const _ of opened) {
      if (!held) break;
    }
  };

  open().then(drain).catch(logRefused("Following a live read"));

  return () => {
    held = false;
    stream?.return?.().catch(logRefused("Letting a live read go"));
  };
}

export function useLiveFollow(
  key: string | undefined,
  open: (key: string) => Promise<OpenedFollow>,
) {
  const opening = useEffectEvent(open);
  useEffect(() => {
    if (key === undefined) return;

    return holdFollow(() => opening(key));
  }, [key]);
}
