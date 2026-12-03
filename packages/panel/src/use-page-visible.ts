import { useSyncExternalStore } from "react";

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
