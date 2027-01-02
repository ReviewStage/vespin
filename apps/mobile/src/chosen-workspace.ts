import type { Workspace } from "@repo/features/workspace-wire";
import { heldValue, useHeldValue } from "@repo/ui-native";
import { Predicate } from "effect";
import { Settings } from "react-native";
import { switches } from "./switch-watch.js";

const CHOSEN_WORKSPACE_KEY = "chosenWorkspace";

function launchChoice(): string | undefined {
  const kept: unknown = Settings.get(CHOSEN_WORKSPACE_KEY);

  return Predicate.isString(kept) ? kept : undefined;
}

const choice = heldValue(launchChoice());

function choose(id: string): void {
  if (choice.read() === id) return;

  switches.workspacePressed(id);
  Settings.set({ [CHOSEN_WORKSPACE_KEY]: id });
  choice.set(id);
}

export function chooseOver(over: string, next: string): void {
  if (choice.read() === over) choose(next);
}

type UseChosenWorkspaceResult = {
  readonly chosen: Workspace | undefined;
  readonly choose: (id: string) => void;
};

export function useChosenWorkspace(workspaces: readonly Workspace[]): UseChosenWorkspaceResult {
  const kept = useHeldValue(choice);
  const chosen = workspaces.find((workspace) => workspace.id === kept) ?? workspaces[0];

  return { chosen, choose };
}
