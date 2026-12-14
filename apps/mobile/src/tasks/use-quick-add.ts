import { startFailureNote } from "@repo/features/tasks-model";
import { ACT_KIND } from "@repo/host/acts";
import type { QuickAddPending } from "@repo/ui-native";
import { type NativeStackNavigationProp, useFocusEffect, useNavigation } from "expo-router";
import { useCallback, useEffectEvent, useRef, useState, useSyncExternalStore } from "react";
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
      console.error("Failed to start the quick add.", cause);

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

const SUB_TASK_ASK_WAITS_MS = 5000;

interface SubTaskAsk {
  readonly taskId: string;
  readonly until: number;
}

let subTaskAsk: SubTaskAsk | undefined;

const subTaskHearers = new Set<() => void>();

function hearSubTaskAsks(hear: () => void): () => void {
  subTaskHearers.add(hear);

  return () => subTaskHearers.delete(hear);
}

function subTaskAskNow(): SubTaskAsk | undefined {
  return subTaskAsk;
}

function tellSubTaskAsk(ask: SubTaskAsk | undefined): void {
  subTaskAsk = ask;

  for (const hear of subTaskHearers) hear();
}

export function askSubTaskAdd(taskId: string): void {
  tellSubTaskAsk({ taskId, until: Date.now() + SUB_TASK_ASK_WAITS_MS });
}

const SETTLE_WAITS_MS = 700;

type StackNavigation = NativeStackNavigationProp<Record<string, undefined>>;

export function useSubTaskAddAsks(taskId: string, open: () => void): void {
  const asked = useSyncExternalStore(hearSubTaskAsks, subTaskAskNow, subTaskAskNow);
  const navigation = useNavigation<StackNavigation>();
  const opens = useEffectEvent(open);

  useFocusEffect(
    useCallback(() => {
      if (asked === undefined || asked.taskId !== taskId) return undefined;
      let done = false;

      const settle = () => {
        if (done) return;
        done = true;
        tellSubTaskAsk(undefined);

        if (Date.now() <= asked.until) opens();
      };

      const stop = navigation.addListener("transitionEnd", (event) => {
        if (!event.data.closing) settle();
      });

      const waited = setTimeout(settle, SETTLE_WAITS_MS);

      return () => {
        stop();
        clearTimeout(waited);
      };
    }, [asked, taskId, navigation]),
  );
}
