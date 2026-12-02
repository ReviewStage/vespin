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
  useLiveFollowsOf(keys, Object.is, open, scope);
}

/**
 * Holds a follow for each of `keys`, as `useLiveFollows` does, for keys of
 * more than one part, such as a button by its agent and its id, which `same`
 * tells apart part by part rather than as one string built of them.
 */
export function useLiveFollowsOf<Key>(
  keys: readonly Key[],
  same: (one: Key, other: Key) => boolean,
  open: (key: Key) => Promise<OpenedFollow>,
  scope?: string,
) {
  const opening = useEffectEvent(open);
  const sameAs = useEffectEvent(same);
  const held = useRef<{ key: Key; release: () => void }[]>([]);
  const heldScope = useRef(scope);
  useEffect(() => {
    const moved = heldScope.current !== scope;
    heldScope.current = scope;

    held.current = held.current.filter(({ key, release }) => {
      if (!moved && keys.some((each) => sameAs(each, key))) return true;
      release();

      return false;
    });

    for (const key of keys) {
      if (!held.current.some((each) => sameAs(each.key, key)))
        held.current.push({ key, release: holdFollow(() => opening(key)) });
    }
  });
  useEffect(() => {
    const now = held;

    return () => {
      for (const { release } of now.current) release();
      now.current = [];
    };
  }, []);
}
