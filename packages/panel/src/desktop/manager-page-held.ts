import { MANAGER_VIEW, type ManagerView } from "@repo/features/manager-overview-model";
import { ConversationPlace } from "@repo/ui/conversation";
import { Store, useSelector } from "@tanstack/react-store";
import { useMemo } from "react";
import type { ManagerStep } from "../places/task-step.js";
import { selectDeveloperMode, useAppStateSlice } from "../use-app-state.js";

export function shownManagerView(view: ManagerView, developer: boolean): ManagerView {
  return view === MANAGER_VIEW.TRANSCRIPT && !developer ? MANAGER_VIEW.MESSAGES : view;
}

export function showsThreadBeside(view: ManagerView): boolean {
  return view !== MANAGER_VIEW.OVERVIEW;
}

export class ManagerPageHeld {
  readonly view = new Store<ManagerView>(MANAGER_VIEW.MESSAGES);
  readonly inboxThread = new Store<string | undefined>(undefined);
  readonly mailThread = new Store<string | undefined>(undefined);
  readonly besideThread = new Store<string | undefined>(undefined);
  readonly threadWidth = new Store<number | undefined>(undefined);
  readonly chat = new ConversationPlace();
  readonly #threads = new Map<string, ConversationPlace>();

  threadPlace(root: string): ConversationPlace {
    const place = this.#threads.get(root) ?? new ConversationPlace();
    this.#threads.set(root, place);

    return place;
  }

  stand(step: ManagerStep): void {
    this.view.setState(() => step.view);

    if (showsThreadBeside(step.view)) this.besideThread.setState(() => step.threads?.itemId);
  }
}

const UNHELD = new ManagerPageHeld();

export class ManagerPagesHeld {
  readonly #held = new Map<string, ManagerPageHeld>();

  of(agentId: string): ManagerPageHeld {
    const held = this.#held.get(agentId) ?? new ManagerPageHeld();
    this.#held.set(agentId, held);

    return held;
  }
}

export function useManagerStep(
  pages: ManagerPagesHeld,
  agentId: string | undefined,
): ManagerStep | undefined {
  const held = agentId === undefined ? UNHELD : pages.of(agentId);
  const developer = useAppStateSlice(selectDeveloperMode) === true;
  const view = shownManagerView(useSelector(held.view), developer);
  const thread = useSelector(held.besideThread);

  return useMemo(() => {
    if (agentId === undefined) return undefined;
    const open = showsThreadBeside(view) ? thread : undefined;

    return { view, threads: open === undefined ? undefined : { agentId, itemId: open } };
  }, [agentId, view, thread]);
}
