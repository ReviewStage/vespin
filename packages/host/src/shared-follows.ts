import type { OpenedStream } from "./follow-stream.js";

export type HostFollow = <View>(
  open: () => Promise<OpenedStream<View>>,
  take: (view: View) => void,
) => () => void;

export type HoldFollow = (key: string, open: () => Promise<OpenedStream<unknown>>) => () => void;

interface SharedFollow {
  holders: number;
  readonly stop: () => void;
}

export function sharedFollows(follow: HostFollow): HoldFollow {
  const held = new Map<string, SharedFollow>();

  return (key, open) => {
    const shared = held.get(key) ?? { holders: 0, stop: follow(open, () => undefined) };
    shared.holders += 1;
    held.set(key, shared);
    let released = false;

    return () => {
      if (released) return;
      released = true;
      shared.holders -= 1;

      if (shared.holders > 0) return;
      held.delete(key);
      shared.stop();
    };
  };
}
