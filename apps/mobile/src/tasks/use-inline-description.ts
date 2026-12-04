import { signedInAccountId } from "@repo/credentials/snapshot";
import {
  DOCUMENT_EDITOR_STATE,
  type DocumentEditor,
  editorAnswered,
  editorCloseAsked,
  editorCloses,
  editorKeptMine,
  editorOpened,
  editorRefused,
  editorRetried,
  editorSent,
  editorTookTheirs,
  editorTyped,
  leavingSave,
  pendingSave,
} from "@repo/features/description-edit-model";
import { KEEP_MINE, lastEditConflict } from "@repo/features/description-edit-words";
import type { TasksEditAnswer } from "@repo/features/tasks-view";
import { ACT_UNREACHED_WORDS } from "@repo/features/words";
import { ACT_KIND } from "@repo/host/acts";
import {
  askToChoose,
  type CaretAtWord,
  type DocumentFieldHandle,
  type DocumentPageMentions,
  NOTICE_KIND,
  useFailureNotices,
} from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { type RefObject, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { AppState } from "react-native";
import { appStateQuery } from "../host/app-state-query.js";
import { useHostActs } from "../host/host-provider.js";
import {
  copyMine,
  DESCRIPTION_EDIT_WORDS,
  problemOf,
  refusalOf,
} from "../screens/description-edit-screens.js";
import { useDocumentMentions } from "../use-document-mentions.js";
import { useWrite, WRITE_SUBJECT } from "../use-write.js";

const SAVE_PAUSE_MS = 1_000;

const KNOWN_TEXTS = 8;

export const INLINE_EDIT_MOST_CHARS = Number.POSITIVE_INFINITY;

interface PressedAt {
  readonly at: number;
  readonly x: number;
  readonly y: number;
}

export interface InlineDescription {
  readonly editing: boolean;
  readonly start: (at?: PressedAt) => void;
  readonly done: () => void;
  readonly focused: (focused: boolean) => void;
  readonly field: RefObject<DocumentFieldHandle | null>;
  readonly draft: string;
  readonly onChange: (words: string) => void;
  readonly editable: boolean;
  readonly sending: string | undefined;
  readonly problem: string | undefined;
  readonly onAtWord: (word: CaretAtWord | undefined) => void;
  readonly mentions: DocumentPageMentions | undefined;
}

interface InlineChromeState {
  readonly editing: boolean;
  readonly mentions: DocumentPageMentions | undefined;
}

export interface InlineChrome {
  readonly get: () => InlineChromeState;
  readonly subscribe: (listener: () => void) => () => void;
  readonly start: (at?: PressedAt) => void;
  readonly done: () => void;
  readonly publish: (state: InlineChromeState) => void;
  readonly bind: (doors: {
    readonly start: (at?: PressedAt) => void;
    readonly done: () => void;
  }) => () => void;
}

const IDLE: InlineChromeState = { editing: false, mentions: undefined };

function chromeMade(): InlineChrome {
  let state = IDLE;
  let doors: { readonly start: (at?: PressedAt) => void; readonly done: () => void } | undefined;
  const listeners = new Set<() => void>();

  return {
    get: () => state,
    subscribe: (listener) => {
      listeners.add(listener);

      return () => listeners.delete(listener);
    },
    start: (at) => doors?.start(at),
    done: () => doors?.done(),
    publish: (next) => {
      if (next.editing === state.editing && next.mentions === state.mentions) return;

      state = next;

      for (const listener of listeners) listener();
    },
    bind: (bound) => {
      doors = bound;

      return () => {
        if (doors === bound) doors = undefined;

        state = IDLE;

        for (const listener of listeners) listener();
      };
    },
  };
}

export function useInlineChrome(): InlineChrome {
  return useState(chromeMade)[0];
}

export function useInlineEditing(chrome: InlineChrome): boolean {
  return useSyncExternalStore(chrome.subscribe, () => chrome.get().editing);
}

export function useInlineMentions(chrome: InlineChrome): DocumentPageMentions | undefined {
  return useSyncExternalStore(chrome.subscribe, () => chrome.get().mentions);
}

export function useInlineDescription(
  taskId: string | undefined,
  workspaceId: string | undefined,
  body: string,
  chrome: InlineChrome,
): InlineDescription {
  const acts = useHostActs();
  const write = useWrite();
  const notices = useFailureNotices();
  const [editing, setEditing] = useState(false);
  const [editor, setEditor] = useState(() => editorOpened(body));
  const live = useRef(editor);
  const field = useRef<DocumentFieldHandle | null>(null);
  const standing = useRef(true);

  const { data: readerId } = useQuery({
    ...appStateQuery,
    select: (state) => signedInAccountId(state.account),
  });

  const update = (next: DocumentEditor) => {
    live.current = next;
    setEditor(next);
  };

  const { mentions: offered, onAtWord } = useDocumentMentions(
    { workspaceId, taskId, description: editing ? editor.draft : undefined },
    field,
    editing,
  );

  const conflict =
    editor.state.kind === DOCUMENT_EDITOR_STATE.CONFLICT
      ? lastEditConflict(editor.state.by, readerId)
      : undefined;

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
            save();
          },
        },
        { label: DESCRIPTION_EDIT_WORDS.COPY_MINE, onPress: () => copyMine(live.current.draft) },
        {
          label: words.take,
          destructive: true,
          onPress: () => {
            update(editorTookTheirs(live.current));
            setEditing(false);
          },
        },
      ],
    });
  };

  const save = (request = pendingSave(editorRetried(live.current))) => {
    const now = live.current;

    if (taskId === undefined || now.sending !== undefined || request === undefined) return;

    if (now.state.kind === DOCUMENT_EDITOR_STATE.CONFLICT) {
      askConflict(now);

      return;
    }

    update(editorSent(editorRetried(now), request));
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
        inPlace: (words, said) => {
          refusal = words;
          noticed = said;
        },
      },
    ).then(() => {
      const settled =
        answered === undefined
          ? editorRefused(live.current, refusal ?? ACT_UNREACHED_WORDS)
          : editorAnswered(live.current, answered);

      update(settled);

      if (!standing.current) {
        if (settled.state.kind === DOCUMENT_EDITOR_STATE.EDITING) save(leavingSave(settled));

        return;
      }

      if (settled.state.kind === DOCUMENT_EDITOR_STATE.CONFLICT) {
        askConflict(settled);

        return;
      }

      if (settled.state.kind !== DOCUMENT_EDITOR_STATE.FAILED || noticed) return;
      notices.say({
        kind: NOTICE_KIND.REFUSED,
        words: refusal ?? settled.state.note,
        retry: () => {
          if (standing.current) save();
        },
      });
    });
  };

  const saveRef = useRef(save);

  useEffect(() => {
    saveRef.current = save;
  });

  useEffect(() => {
    if (!editing || editor.sending !== undefined || pendingSave(editor) === undefined) return;

    const timer = setTimeout(() => saveRef.current(), SAVE_PAUSE_MS);

    return () => clearTimeout(timer);
  }, [editing, editor]);

  useEffect(() => {
    if (editing && editorCloses(editor)) setEditing(false);
  }, [editing, editor]);

  useEffect(() => {
    const listener = AppState.addEventListener("change", (state) => {
      if (state !== "active") {
        field.current?.flush();
        saveRef.current(leavingSave(live.current));
      }
    });

    return () => {
      listener.remove();
      field.current?.flush();
      saveRef.current(leavingSave(live.current));
      standing.current = false;
    };
  }, []);

  const known = useRef<readonly string[]>([body]);

  useEffect(() => {
    if (!known.current.includes(editor.base)) {
      known.current = [editor.base, ...known.current].slice(0, KNOWN_TEXTS);
    }
  }, [editor.base]);

  useEffect(() => {
    const now = live.current;

    if (
      known.current.includes(body) ||
      editing ||
      now.sending !== undefined ||
      pendingSave(now) !== undefined ||
      now.draft === body
    )
      return;
    update(editorOpened(body));
  }, [editing, body]);

  const start = () => {
    field.current?.focus();
  };

  const done = () => {
    field.current?.flush();
    field.current?.blur();
    update(editorCloseAsked(live.current));
    save();

    if (editorCloses(live.current)) setEditing(false);
  };

  const focused = (on: boolean) => {
    if (on) {
      if (live.current.closing) update({ ...live.current, closing: false });
      setEditing(true);

      return;
    }

    if (
      editing &&
      !live.current.closing &&
      live.current.state.kind !== DOCUMENT_EDITOR_STATE.CONFLICT
    )
      done();
  };

  useEffect(() => {
    chrome.publish({ editing, mentions: offered });
  });

  const doors = useRef({ start, done });

  useEffect(() => {
    doors.current = { start, done };
  });

  useEffect(
    () =>
      chrome.bind({
        start: () => doors.current.start(),
        done: () => doors.current.done(),
      }),
    [chrome],
  );

  return {
    editing,
    start,
    done,
    focused,
    field,
    draft: editor.draft,
    onChange: (words) => update(editorTyped(live.current, words)),
    editable: true,
    sending: editor.sending?.description.value,
    problem: problemOf(editor, conflict?.note),
    onAtWord,
    mentions: offered,
  };
}
