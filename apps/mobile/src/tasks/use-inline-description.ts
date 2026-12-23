import {
  DOCUMENT_EDITOR_STATE,
  editorCloseAsked,
  editorCloses,
  editorOpened,
  editorTyped,
  leavingSave,
  pendingSave,
} from "@repo/features/description-edit-model";
import type { CaretAtWord, DocumentFieldHandle, DocumentPageMentions } from "@repo/ui-native";
import { type RefObject, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { AppState } from "react-native";
import { useDocumentMentions } from "../use-document-mentions.js";
import { useDescriptionSave } from "./use-description-save.js";

const SAVE_PAUSE_MS = 1_000;

const KNOWN_TEXTS = 8;

export const INLINE_EDIT_MOST_CHARS = 25_000;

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
  const [editing, setEditing] = useState(false);
  const field = useRef<DocumentFieldHandle | null>(null);

  const { editor, live, problem, update, save } = useDescriptionSave({
    taskId,
    body,
    onSettled: ({ settled, standing, save: saveAgain }) => {
      if (!standing && settled.state.kind === DOCUMENT_EDITOR_STATE.EDITING) {
        const leaving = leavingSave(settled);

        if (leaving !== undefined) saveAgain(leaving);
      }
    },
    onTookTheirs: () => setEditing(false),
  });

  const { mentions: offered, onAtWord } = useDocumentMentions(
    { workspaceId, taskId, description: editing ? editor.draft : undefined },
    field,
    editing,
  );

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
    const saveLeaving = () => {
      field.current?.flush();
      const leaving = leavingSave(live.current);

      if (leaving !== undefined) saveRef.current(leaving);
    };

    const listener = AppState.addEventListener("change", (state) => {
      if (state !== "active") saveLeaving();
    });

    return () => {
      listener.remove();
      saveLeaving();
    };
  }, [live]);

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
  }, [editing, body, live, update]);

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
    problem,
    onAtWord,
    mentions: offered,
  };
}
