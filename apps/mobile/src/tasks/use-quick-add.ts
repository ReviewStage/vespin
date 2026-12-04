import { startFailureNote } from "@repo/features/tasks-model";
import { ACT_KIND } from "@repo/host/acts";
import type { QuickAddPending } from "@repo/ui-native";
import { createContext, useContext, useEffect, useEffectEvent, useRef, useState } from "react";
import { useHostActs } from "../host/host-provider.js";

export interface QuickAddInto {
  readonly workspaceId: string | undefined;
  readonly repository?: string | undefined;
  readonly sectionId?: string | undefined;
  readonly parentTaskId?: string | undefined;
}

export interface QuickAdd {
  readonly drafting: boolean;
  readonly words: string;
  readonly setWords: (words: string) => void;
  readonly pending: readonly QuickAddPending[];
  readonly note: string | undefined;
  readonly open: () => void;
  readonly close: () => void;
  readonly add: (name: string) => void;
}

function refusedWords(name: string, why: string): string {
  return `Could not add “${name}”. ${why}`;
}

export function useQuickAdd(
  into: QuickAddInto,
  placeStarted: (taskId: string, sectionId: string) => void,
): QuickAdd {
  const acts = useHostActs();
  const [drafting, setDrafting] = useState(false);
  const [words, setWords] = useState("");
  const [pending, setPending] = useState<readonly QuickAddPending[]>([]);
  const [note, setNote] = useState<string | undefined>(undefined);
  const ids = useRef(0);
  const [draftedIn, setDraftedIn] = useState(into.workspaceId);

  if (draftedIn !== into.workspaceId) {
    setDraftedIn(into.workspaceId);
    setDrafting(false);
    setWords("");
    setNote(undefined);
  }

  const start = async (name: string): Promise<string | undefined> => {
    const answer = await acts[ACT_KIND.TASKS_START]({
      name,
      ...(into.workspaceId === undefined ? undefined : { workspaceId: into.workspaceId }),
      ...(into.repository === undefined ? undefined : { repository: into.repository }),
      ...(into.parentTaskId === undefined ? undefined : { parentTaskId: into.parentTaskId }),
      planning: false,
      quiet: true,
    }).catch((cause: unknown) => {
      console.error("A quick add's start did not go.", cause);

      return { refused: cause instanceof Error ? cause.message : String(cause) } as const;
    });

    if ("refused" in answer) return answer.refused;

    if ("failure" in answer) return startFailureNote(answer.failure);

    if (into.sectionId !== undefined) placeStarted(answer.taskId, into.sectionId);

    return undefined;
  };

  const add = (name: string) => {
    ids.current += 1;
    const id = ids.current;
    setPending((out) => [...out, { id, name }]);
    setNote(undefined);

    void start(name).then((refused) => {
      setPending((out) => out.filter((each) => each.id !== id));

      if (refused !== undefined) setNote(refusedWords(name, refused));
    });
  };

  return {
    drafting,
    words,
    setWords,
    pending,
    note,
    open: () => {
      setNote(undefined);
      setDrafting(true);
    },
    close: () => {
      setWords("");
      setDrafting(false);
    },
    add,
  };
}

export interface SubTaskOpener {
  current: (() => void) | undefined;
}

export const SubTaskOpenerContext = createContext<SubTaskOpener | undefined>(undefined);

export function useSubTaskOpener(): SubTaskOpener {
  return useRef<(() => void) | undefined>(undefined);
}

export function useOpensSubTasks(open: () => void): void {
  const opener = useContext(SubTaskOpenerContext);
  const opens = useEffectEvent(open);

  useEffect(() => {
    if (opener === undefined) return;
    const own = () => opens();
    opener.current = own;

    return () => {
      if (opener.current === own) opener.current = undefined;
    };
  }, [opener]);
}
