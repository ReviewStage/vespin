import { useSyncExternalStore } from "react";
import { Dimensions, type ScaledSize } from "react-native";
import { type WindowSizeClass, windowSizeClass } from "./window-size-class.js";

const SETTLE_MS = 250;

const listeners = new Set<() => void>();
let settled: WindowSizeClass = sizeClassOf(Dimensions.get("window"));
let settling: ReturnType<typeof setTimeout> | undefined;
let pending: WindowSizeClass | undefined;
let following: { remove(): void } | undefined;

function sizeClassOf(window: ScaledSize): WindowSizeClass {
  return windowSizeClass(window.width, window.height);
}

function stopSettling() {
  clearTimeout(settling);
  settling = undefined;
  pending = undefined;
}

function onWindowChange({ window }: { readonly window: ScaledSize }) {
  const next = sizeClassOf(window);

  if (next === pending) return;
  stopSettling();

  if (next === settled) return;
  pending = next;
  settling = setTimeout(() => {
    stopSettling();
    settled = next;

    for (const listener of listeners) listener();
  }, SETTLE_MS);
}

function subscribe(listener: () => void) {
  if (listeners.size === 0) {
    settled = sizeClassOf(Dimensions.get("window"));
    following = Dimensions.addEventListener("change", onWindowChange);
  }

  listeners.add(listener);

  return () => {
    listeners.delete(listener);

    if (listeners.size > 0) return;
    following?.remove();
    following = undefined;
    stopSettling();
  };
}

export function useWindowSizeClass(): WindowSizeClass {
  return useSyncExternalStore(subscribe, () => settled);
}

export function windowSizeClassNow(): WindowSizeClass {
  return listeners.size > 0 ? settled : sizeClassOf(Dimensions.get("window"));
}
