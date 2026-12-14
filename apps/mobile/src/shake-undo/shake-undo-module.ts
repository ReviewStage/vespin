import { type NativeModule, requireOptionalNativeModule } from "expo";

type ShakeUndoEvents = {
  onUndo(event: { readonly id: string }): void;
};

declare class ShakeUndoModule extends NativeModule<ShakeUndoEvents> {
  register(id: string, actionName: string): void;
  withdraw(id: string): void;
  clear(): void;
}

export const shakeUndoModule = requireOptionalNativeModule<ShakeUndoModule>("ShakeUndo");
