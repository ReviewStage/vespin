import { signedInAccountId } from "@repo/credentials/snapshot";
import type { DescriptionEditRequest } from "@repo/features/description-edit";
import {
  DOCUMENT_EDITOR_STATE,
  type DocumentEditor,
  editorAnswered,
  editorKeptMine,
  editorOpened,
  editorRefused,
  editorRetried,
  editorSent,
  editorTookTheirs,
  pendingSave,
} from "@repo/features/description-edit-model";
import { KEEP_MINE, lastEditConflict } from "@repo/features/description-edit-words";
import { TASK_BOUNDS } from "@repo/features/task-wire";
import type { TasksEditAnswer } from "@repo/features/tasks-view";
import { ACT_UNREACHED_WORDS } from "@repo/features/words";
import { ACT_KIND } from "@repo/host/acts";
import { alertFailure, askToChoose, BUZZ, type Buzz, buzz } from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { setStringAsync } from "expo-clipboard";
import { type RefObject, useCallback, useEffect, useRef, useState } from "react";
import { appStateQuery } from "../host/app-state-query.js";
import { useHostActs } from "../host/host-provider.js";
import { useWrite, WRITE_SUBJECT } from "../use-write.js";

export const COPY_MINE_WORDS = "Copy my text";

export function problemOf(
  editor: DocumentEditor,
  conflict: string | undefined,
): string | undefined {
  if (conflict !== undefined) return conflict;

  const past = editor.draft.length > TASK_BOUNDS.MAX_BODY_CHARS;

  return past && editor.state.kind === DOCUMENT_EDITOR_STATE.FAILED ? editor.state.note : undefined;
}

export function refusalOf(
  editor: DocumentEditor,
  answer: TasksEditAnswer,
  readerId: string | undefined,
): string | undefined {
  if ("saved" in answer) return undefined;

  if ("conflict" in answer) return lastEditConflict(answer.conflict.by, readerId).note;
  const { state } = editorAnswered(editor, answer);

  return state.kind === DOCUMENT_EDITOR_STATE.FAILED ? state.note : undefined;
}

export function copyMine(words: string): void {
  setStringAsync(words)
    .then(() => buzz(BUZZ.LIGHT))
    .catch((cause: unknown) => {
      console.error("The description's words could not be copied.", cause);
      buzz(BUZZ.ERROR);
    });
}

export interface DescriptionSaveSettled {
  readonly settled: DocumentEditor;
  readonly went: boolean;
  readonly standing: boolean;
  readonly save: (request?: DescriptionEditRequest) => void;
}

export interface UseDescriptionSaveOptions {
  readonly taskId: string | undefined;
  readonly body: string;
  readonly went?: Buzz | undefined;
  readonly onSettled: (outcome: DescriptionSaveSettled) => void;
  readonly onTookTheirs: () => void;
}

export interface DescriptionSave {
  readonly editor: DocumentEditor;
  readonly live: RefObject<DocumentEditor>;
  readonly conflict: boolean;
  readonly problem: string | undefined;
  readonly update: (next: DocumentEditor) => void;
  readonly save: (request?: DescriptionEditRequest) => void;
  readonly askConflict: (held: DocumentEditor) => void;
}

export function useDescriptionSave({
  taskId,
  body,
  went,
  onSettled,
  onTookTheirs,
}: UseDescriptionSaveOptions): DescriptionSave {
  const acts = useHostActs();
  const write = useWrite();
  const [editor, setEditor] = useState(() => editorOpened(body));
  const live = useRef(editor);
  const standing = useRef(true);
  const callbacks = useRef({ onSettled, onTookTheirs });

  useEffect(() => {
    callbacks.current = { onSettled, onTookTheirs };
  });

  useEffect(
    () => () => {
      standing.current = false;
    },
    [],
  );

  const { data: readerId } = useQuery({
    ...appStateQuery,
    select: (state) => signedInAccountId(state.account),
  });

  const conflict =
    editor.state.kind === DOCUMENT_EDITOR_STATE.CONFLICT
      ? lastEditConflict(editor.state.by, readerId)
      : undefined;

  const update = useCallback((next: DocumentEditor) => {
    live.current = next;

    if (standing.current) setEditor(next);
  }, []);

  const askConflict = (held: DocumentEditor) => {
    if (held.state.kind !== DOCUMENT_EDITOR_STATE.CONFLICT) return;
    const words = lastEditConflict(held.state.by, readerId);

    askToChoose({
      title: words.note,
      acts: [
        {
          label: KEEP_MINE,
          onPress: () => {
            update(editorKeptMine(live.current));
            saveRef.current();
          },
        },
        { label: COPY_MINE_WORDS, onPress: () => copyMine(live.current.draft) },
        {
          label: words.take,
          destructive: true,
          onPress: () => {
            update(editorTookTheirs(live.current));
            callbacks.current.onTookTheirs();
          },
        },
      ],
    });
  };

  const save = (explicit?: DescriptionEditRequest) => {
    const now = live.current;

    if (taskId === undefined || now.sending !== undefined) return;

    if (now.state.kind === DOCUMENT_EDITOR_STATE.CONFLICT) {
      if (standing.current) askConflict(now);

      return;
    }

    const retried = editorRetried(now);
    const request = explicit ?? pendingSave(retried);

    if (request === undefined) return;
    update(editorSent(retried, request));
    let answered: TasksEditAnswer | undefined;
    let refusal: string | undefined;
    let noticed = false;

    void write(
      () =>
        acts[ACT_KIND.TASKS_EDIT]({ taskId, edit: request }).then((answer) => {
          answered = answer;

          return answer;
        }),
      {
        refused: (answer) => refusalOf(live.current, answer, readerId),
        subject: { kind: WRITE_SUBJECT.TASK_DESCRIPTION, id: taskId },
        went,
        inPlace: (words, said) => {
          refusal = words;
          noticed = said;
        },
      },
    ).then((saved) => {
      const settled =
        answered === undefined
          ? editorRefused(live.current, refusal ?? ACT_UNREACHED_WORDS)
          : editorAnswered(live.current, answered);

      update(settled);
      callbacks.current.onSettled({
        settled,
        went: saved,
        standing: standing.current,
        save: (next) => saveRef.current(next),
      });

      if (!standing.current) return;

      if (settled.state.kind === DOCUMENT_EDITOR_STATE.CONFLICT) {
        askConflict(settled);

        return;
      }

      if (settled.state.kind !== DOCUMENT_EDITOR_STATE.FAILED || noticed) return;
      alertFailure({
        message: refusal ?? settled.state.note,
        retry: () => {
          if (standing.current) saveRef.current();
        },
      });
    });
  };

  const saveRef = useRef(save);

  useEffect(() => {
    saveRef.current = save;
  });

  return {
    editor,
    live,
    conflict: conflict !== undefined,
    problem: problemOf(editor, conflict?.note),
    update,
    save,
    askConflict,
  };
}
