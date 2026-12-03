import { HOST_CAPABILITY } from "@repo/settings";
import { type ShortcutChord, WORKSPACE_CHORDS, workspaceIndexFor } from "@repo/settings/shortcuts";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useLayoutEffect, useRef } from "react";
import { overlayHoldsKeyboard } from "../app-commands.js";
import type { TasksControl } from "../tasks/use-tasks-tab.js";
import { appStateQuery, selectCapability } from "../use-app-state.js";

const NO_CHORDS: readonly ShortcutChord[] = [];

export function useWorkspaceChords(): readonly ShortcutChord[] {
  const desktop =
    useQuery({ ...appStateQuery, select: selectCapability(HOST_CAPABILITY.DESKTOP_APP) }).data ===
    true;

  return desktop ? WORKSPACE_CHORDS : NO_CHORDS;
}

export function useWorkspaceKeys(tasks: TasksControl, available: boolean): void {
  const chords = useWorkspaceChords();
  const answers = available && chords.length > 0;
  const latest = useRef(tasks);
  useLayoutEffect(() => {
    latest.current = tasks;
  });

  useEffect(() => {
    if (!answers) return undefined;

    const down = (event: KeyboardEvent) => {
      if (event.defaultPrevented || overlayHoldsKeyboard()) return;
      const index = workspaceIndexFor(event);

      if (index === undefined) return;
      const { workspaces, workspace, onChooseWorkspace } = latest.current;
      const chosen = workspaces[index];

      if (chosen === undefined) return;
      event.preventDefault();

      if (event.repeat || chosen.id === workspace?.id) return;
      onChooseWorkspace(chosen.id);
    };

    window.addEventListener("keydown", down);

    return () => window.removeEventListener("keydown", down);
  }, [answers]);
}
