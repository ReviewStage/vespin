import { type NativeModule, requireNativeModule } from "expo";

type NativeInteractionsEvents = {
  onTapped: (tap: { readonly at: number }) => void;
  onMenuShown: (menu: { readonly ms: number }) => void;
};

declare class NativeInteractionsModule extends NativeModule<NativeInteractionsEvents> {
  lowerKeyboard(): Promise<boolean>;
}

const nativeInteractionsModule =
  requireNativeModule<NativeInteractionsModule>("NativeInteractions");

export function lowerKeyboard(): void {
  void nativeInteractionsModule.lowerKeyboard();
}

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
