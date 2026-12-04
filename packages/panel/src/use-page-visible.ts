import { useEffect, useRef, useSyncExternalStore } from "react";

function onVisibilityChange(changed: () => void): () => void {
  document.addEventListener("visibilitychange", changed);

  return () => document.removeEventListener("visibilitychange", changed);
}

function onLookChange(changed: () => void): () => void {
  document.addEventListener("visibilitychange", changed);
  window.addEventListener("focus", changed);
  window.addEventListener("blur", changed);

  return () => {
    document.removeEventListener("visibilitychange", changed);
    window.removeEventListener("focus", changed);
    window.removeEventListener("blur", changed);
  };
}

export function usePageVisible(): boolean {
  return useSyncExternalStore(onVisibilityChange, () => document.visibilityState === "visible");
}

export function useWindowLooked(): boolean {
  return useSyncExternalStore(
    onLookChange,
    () => document.visibilityState === "visible" && document.hasFocus(),
  );
}

/** Calls `onReturn` each time the window comes back to the reader's eyes, visible and focused again, while it is given. */
export function useWindowReturned(onReturn: (() => void) | undefined): void {
  const looked = useWindowLooked();
  const wasLooked = useRef(looked);

  useEffect(() => {
    if (looked && !wasLooked.current) onReturn?.();
    wasLooked.current = looked;
  }, [looked, onReturn]);
}
