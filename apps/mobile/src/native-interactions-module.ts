import { type NativeModule, requireNativeModule } from "expo";

type NativeInteractionsEvents = {
  onTapped: (tap: { readonly at: number }) => void;
  onMenuShown: (menu: { readonly ms: number }) => void;
};

export interface PickedNativeFile {
  readonly uri: string;
  readonly name: string;
  readonly mimeType: string;
}

declare class NativeInteractionsModule extends NativeModule<NativeInteractionsEvents> {
  lowerKeyboard(): Promise<boolean>;
  cameraAvailable(): Promise<boolean>;
  pickFiles(allowMultiple: boolean): Promise<readonly PickedNativeFile[]>;
}

const nativeInteractionsModule =
  requireNativeModule<NativeInteractionsModule>("NativeInteractions");

export function lowerKeyboard(): void {
  void nativeInteractionsModule.lowerKeyboard();
}

export function cameraAvailable(): Promise<boolean> {
  return nativeInteractionsModule.cameraAvailable();
}

export function pickFiles(allowMultiple: boolean): Promise<readonly PickedNativeFile[]> {
  return nativeInteractionsModule.pickFiles(allowMultiple);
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
