/**
 * native-interactions-module.ts -- the app's interactions module (`modules/native-interactions/`) as JavaScript calls it: lowering the keyboard whatever field holds it, and hearing when a tap lifted and how long a row's menu took to be built (`InputWatch.swift`).
 *
 * The module is the app's own, autolinked from `modules/`, so it stands in
 * every build of the app, and is required here as Expo's local modules are.
 */

import { type NativeModule, requireNativeModule } from "expo";

/** What the module tells: a tap lifted, at its stamp on the performance clock; a row's menu built, so long after its finger landed. */
type NativeInteractionsEvents = {
  onTapped: (tap: { readonly at: number }) => void;
  onMenuShown: (menu: { readonly ms: number }) => void;
};

declare class NativeInteractionsModule extends NativeModule<NativeInteractionsEvents> {
  /** Lowers the keyboard, ending editing in every window, a SwiftUI search field among them; answers whether any field let go. */
  lowerKeyboard(): Promise<boolean>;
}

const nativeInteractionsModule =
  requireNativeModule<NativeInteractionsModule>("NativeInteractions");

/** Lowers the keyboard, as a pick from a list of results does in Mail and Notes. */
export function lowerKeyboard(): void {
  // Note that nothing waits on the keyboard's going, so the promise is left to settle on its own.
  void nativeInteractionsModule.lowerKeyboard();
}

/**
 * Hears each tap the touch watch saw lift, anywhere in the app's windows,
 * with when it lifted on the performance clock, and each row's menu built,
 * with how long after its finger landed; answers how to stop hearing them.
 * Note that a build whose module tells neither hears nothing.
 */
export function hearInputs(
  tapped: (at: number) => void,
  menuShown: (ms: number) => void,
): () => void {
  const taps = nativeInteractionsModule.addListener("onTapped", ({ at }) => tapped(at));
  const menus = nativeInteractionsModule.addListener("onMenuShown", ({ ms }) => menuShown(ms));

  return () => {
    taps.remove();
    menus.remove();
  };
}
