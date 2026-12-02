import { useSyncExternalStore } from "react";

/**
 * use-page-visible.ts -- whether the window's page is visible, as the document says, and whether the reader can be looking at it.
 *
 * Not while the window is hidden or minimized, or its browser tab is in the
 * background; read anew as the document says it was shown or hidden. Looked
 * at, besides, only while the window has focus, as the Inbox feed reads a
 * card by view (`feed-view-reads.ts`).
 */

/** Hears the window's page shown or hidden. */
function onVisibilityChange(changed: () => void): () => void {
  document.addEventListener("visibilitychange", changed);

  return () => document.removeEventListener("visibilitychange", changed);
}

/** Hears the window's page shown or hidden, and the window taking or losing focus. */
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

/** Whether the window's page is visible. */
export function usePageVisible(): boolean {
  return useSyncExternalStore(onVisibilityChange, () => document.visibilityState === "visible");
}

/** Whether the reader can be looking at the window: its page visible and the window focused. */
export function useWindowLooked(): boolean {
  return useSyncExternalStore(
    onLookChange,
    () => document.visibilityState === "visible" && document.hasFocus(),
  );
}
