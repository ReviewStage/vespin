import { useEffect, useEffectEvent, useRef } from "react";

type OpenedFollow = AsyncIteratorObject<unknown, unknown, unknown>;

function refused(what: string): (cause: unknown) => void {
  return (error) => console.error(`${what} did not go.`, error);
}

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

  open().then(drain).catch(refused("Following a live read"));

  return () => {
    held = false;
    stream?.return?.().catch(refused("Letting a live read go"));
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

export function useLiveFollows(
  keys: readonly string[],
  open: (key: string) => Promise<OpenedFollow>,
  scope?: string,
) {
  const opening = useEffectEvent(open);
  const held = useRef(new Map<string, () => void>());
  const heldScope = useRef(scope);
  useEffect(() => {
    const now = held.current;
    const moved = heldScope.current !== scope;
    heldScope.current = scope;

    for (const [key, release] of now) {
      if (!moved && keys.includes(key)) continue;
      release();
      now.delete(key);
    }

    for (const key of keys) {
      if (!now.has(key))
        now.set(
          key,
          holdFollow(() => opening(key)),
        );
    }
  });
  useEffect(() => {
    const now = held.current;

    return () => {
      for (const release of now.values()) release();
      now.clear();
    };
  }, []);
}
