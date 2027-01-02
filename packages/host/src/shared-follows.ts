import { keepIdentity } from "@repo/wire";
import type { OpenedStream } from "./follow-stream.js";

export type HostFollow = <View>(
  open: () => Promise<OpenedStream<View>>,
  take: (view: View) => void,
) => () => void;

export type HoldFollow = (
  key: string,
  open: () => Promise<OpenedStream<unknown>>,
  hear?: () => void,
) => () => void;

interface SharedFollow {
  readonly holders: Set<{ readonly hear: (() => void) | undefined }>;
  readonly stop: () => void;
}

export function sharedFollows(
  follow: HostFollow,
  latest?: Map<string, unknown>,
  letGo?: (key: string) => void,
): HoldFollow {
  const held = new Map<string, SharedFollow>();

  const opened = (key: string, open: () => Promise<OpenedStream<unknown>>): SharedFollow => {
    const holders: SharedFollow["holders"] = new Set();

    const stop = follow(open, (view) => {
      if (latest === undefined || holders.size === 0) return;
      latest.set(key, keepIdentity(latest.get(key), view));

      for (const { hear } of holders) hear?.();
    });

    return { holders, stop };
  };

  return (key, open, hear) => {
    const shared = held.get(key) ?? opened(key, open);
    const holder = { hear };
    shared.holders.add(holder);
    held.set(key, shared);

    return () => {
      if (!shared.holders.delete(holder) || shared.holders.size > 0) return;
      held.delete(key);

      letGo?.(key);
      latest?.delete(key);
      shared.stop();
    };
  };
}
