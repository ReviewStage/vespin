import { type NativeModule, requireNativeModule } from "expo";
import type { TapPoint } from "./repeat-taps.js";

type NativeInteractionsEvents = {
  onTapped: (tap: TapPoint & { readonly at: number }) => void;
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
  tapped: (at: number, point: TapPoint) => void,
  menuShown: (ms: number) => void,
): void {
  nativeInteractionsModule.addListener("onTapped", ({ at, x, y }) => tapped(at, { x, y }));
  nativeInteractionsModule.addListener("onMenuShown", ({ ms }) => menuShown(ms));
}
