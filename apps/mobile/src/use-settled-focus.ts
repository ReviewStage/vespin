// use-settled-focus.ts -- whether a field that holds the keyboard has settled into it, so what a composer reads ahead for its native lists lands after the keyboard has risen rather than on the tap that takes it.

import { useEffect, useState } from "react";

/** How long a field's taking the keyboard may wait for the JavaScript thread to idle before what it reads ahead is read anyway, in milliseconds: past the keyboard's rise, and before a first `@` or `/` is likely typed. */
const SETTLE_TIMEOUT = 600;

/**
 * Whether a field that holds the keyboard has settled into it: true once the
 * JavaScript thread first idles after the field took the keyboard, or once
 * `SETTLE_TIMEOUT` has passed, so the work that follows a focus lands after
 * the keyboard has risen rather than on the tap; false while it does not.
 */
export function useSettledFocus(focused: boolean): boolean {
  const [settled, setSettled] = useState(false);

  useEffect(() => {
    if (!focused) return setSettled(false);
    const idle = requestIdleCallback(() => setSettled(true), { timeout: SETTLE_TIMEOUT });

    return () => cancelIdleCallback(idle);
  }, [focused]);

  return focused && settled;
}
