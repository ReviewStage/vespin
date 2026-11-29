// outside-read.ts -- when a reader that writes for readers outside the app, Spotlight's index and the share sheet's snapshot, reads the task list where it is kept on disk: each time the app leaves the foreground, until it has written.

import { useCallback, useEffect, useMemo, useState } from "react";
import { AppState } from "react-native";

/**
 * Where the task list is kept on disk, a reader that writes for readers
 * outside the app holds no window of the list while the app stands in
 * front: its window is the account's whole list, which every move of it,
 * an agent's every step among them, would draw again on the JS thread,
 * though nothing outside the app reads what it writes until the member has
 * left the app. So it reads as the app leaves the foreground, and lets its
 * windows go once it has written.
 */
export interface OutsideRead {
  /** Whether the app left the foreground since the reader last wrote, so it reads now. */
  readonly due: boolean;
  /** When the app last left the foreground (`Date.now()`), which a window bound by time reads from; none before it has. */
  readonly leftAt: number | undefined;
  /** Tells that what was read for the latest leaving is written, so the reader lets its windows go until the app leaves again. */
  readonly written: () => void;
}

/** The app's leavings of the foreground, counted, and when it last left. */
interface Left {
  readonly count: number;
  readonly at: number | undefined;
}

/** When a reader that writes for readers outside the app reads the task list: each time the app leaves the foreground, until it wrote. */
export function useOutsideRead(): OutsideRead {
  const [left, setLeft] = useState<Left>({ count: 0, at: undefined });
  const [wrote, setWrote] = useState(0);

  useEffect(() => {
    // Note that only `background` counts, since the app stands `inactive` beneath a system alert or Control Center, still in front.
    const listening = AppState.addEventListener("change", (state) => {
      if (state === "background") setLeft(({ count }) => ({ count: count + 1, at: Date.now() }));
    });

    return () => listening.remove();
  }, []);

  const written = useCallback(() => setWrote(left.count), [left.count]);

  return useMemo(
    () => ({ due: left.count !== wrote, leftAt: left.at, written }),
    [left, wrote, written],
  );
}
