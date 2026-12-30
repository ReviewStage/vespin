import { createShakeUndoRegistry, type ShakeUndoAction } from "@repo/ui-native";
import { useEffect } from "react";
import { onAccountEnd } from "../account-session.js";
import { shakeUndoModule } from "./shake-undo-module.js";

const registry = createShakeUndoRegistry(shakeUndoModule ?? undefined);

export function registerShakeUndo(actionName: ShakeUndoAction, undo: () => void): () => void {
  return registry.register(actionName, undo);
}

onAccountEnd(() => registry.clear());

export function useShakeUndo(): void {
  useEffect(() => {
    if (shakeUndoModule === null) return undefined;

    const subscription = shakeUndoModule.addListener("onUndo", ({ id }) => {
      registry.perform(id);
    });

    return () => subscription.remove();
  }, []);
}
