import { startFailureNote } from "@repo/features/tasks-model";
import { ACT_KIND } from "@repo/host/acts";
import type { QuickAddPending } from "@repo/ui-native";
import { type NativeStackNavigationProp, useNavigation } from "expo-router";
import { useFocusEffect } from "expo-router/react-navigation";
import { useCallback, useEffectEvent, useRef, useState, useSyncExternalStore } from "react";
import { useHostActs } from "../host/host-provider.js";

export interface QuickAddInto {
  readonly workspaceId: string | undefined;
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

interface QuickAddHeld {
  readonly drafting: boolean;
  readonly words: string;
  readonly pending: readonly QuickAddPending[];
  readonly note: string | undefined;
}

const NOTHING_ADDED: QuickAddHeld = { drafting: false, words: "", pending: [], note: undefined };

function placeKey({ sectionId, parentTaskId }: QuickAddInto): string {
  return sectionId ?? parentTaskId ?? "";
}

function draftsDropped(held: ReadonlyMap<string, QuickAddHeld>): ReadonlyMap<string, QuickAddHeld> {
  return new Map(
    [...held].map(([key, { pending }]) => [key, { ...NOTHING_ADDED, pending }] as const),
  );
}

export function useQuickAdds(
  workspaceId: string | undefined,
  placeStarted: (taskId: string, sectionId: string) => void,
): (into: QuickAddInto) => QuickAdd {
  const acts = useHostActs();
  const [held, setHeld] = useState<ReadonlyMap<string, QuickAddHeld>>(new Map());
  const ids = useRef(0);
  const [draftedIn, setDraftedIn] = useState(workspaceId);

  if (draftedIn !== workspaceId) {
    setDraftedIn(workspaceId);
    setHeld(draftsDropped);
  }

  const start = async (name: string, into: QuickAddInto): Promise<string | undefined> => {
    const answer = await acts[ACT_KIND.TASKS_START]({
      name,
      ...(into.workspaceId === undefined ? undefined : { workspaceId: into.workspaceId }),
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

  return (into) => {
    const key = placeKey(into);

    const change = (next: (was: QuickAddHeld) => Partial<QuickAddHeld>) =>
      setHeld((all) => {
        const was = all.get(key) ?? NOTHING_ADDED;

        return new Map(all).set(key, { ...was, ...next(was) });
      });

    return {
      ...(held.get(key) ?? NOTHING_ADDED),
      setWords: (words) => change(() => ({ words })),
      open: () => change(() => ({ note: undefined, drafting: true })),
      close: () => change(() => ({ words: "", drafting: false })),
      add: (name) => {
        ids.current += 1;
        const id = ids.current;
        change(({ pending }) => ({ pending: [...pending, { id, name }], note: undefined }));

        void start(name, into).then((refused) =>
          change(({ pending, note }) => ({
            pending: pending.filter((each) => each.id !== id),
            note: refused === undefined ? note : refusedWords(name, refused),
          })),
        );
      },
    };
  };
}

export function useQuickAdd(
  into: QuickAddInto,
  placeStarted: (taskId: string, sectionId: string) => void,
): QuickAdd {
  return useQuickAdds(into.workspaceId, placeStarted)(into);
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
