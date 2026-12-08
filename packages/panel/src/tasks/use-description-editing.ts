import type { DescriptionCommentAnchors } from "@repo/features/description-comment-wire";
import type { DescriptionEditRequest } from "@repo/features/description-edit";
import {
  backToSent,
  DOCUMENT_EDITOR_STATE,
  type DocumentEditor,
  editorAnswered,
  editorCloseAsked,
  editorCloses,
  editorKeptAside,
  editorKeptMine,
  editorLeft,
  editorOpened,
  editorRebased,
  editorRefused,
  editorRetried,
  editorSent,
  editorTookTheirs,
  editorTyped,
  leavingSave,
  pendingSave,
  waitingWords,
} from "@repo/features/description-edit-model";
import { type ConflictWords, KEEP_MINE } from "@repo/features/description-edit-words";
import { FAILURE_CONDITION, FAILURE_SURFACE } from "@repo/features/shown-failure";
import type { TasksEditAnswer } from "@repo/features/tasks-view";
import { VERB } from "@repo/features/words";
import { ACT_KIND } from "@repo/host/acts";
import { STATUS_TONE, useWait } from "@repo/ui";
import { MutationObserver, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createStore, type Store, useCreateStore, useSelector } from "@tanstack/react-store";
import { Duration, Effect } from "effect";
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { actMutation, pressMutation } from "../act-mutations.js";
import type {
  DescriptionEditorPlacement,
  EditorHistory,
  HistoryStep,
} from "../description-editor/contract.js";
import { useMutationCalls } from "../mutation-calls.js";
import { type ToastNotice, useToast, useWithdrawToast } from "../toast.js";
import {
  appStateQuery,
  type SignedInAccount,
  sameAccount,
  selectSignedIn,
} from "../use-app-state.js";
import type { DescriptionEditMutation } from "./description-edit-mutation.js";
import { conflictWords, type EditPlace } from "./edit-ref.js";
import { useDescriptionDraft } from "./use-description-draft.js";

const SAVE_PAUSE = Duration.seconds(1);

const WAITING_SHOWN = Duration.seconds(3);

type LeftSave = (request: DescriptionEditRequest) => Promise<TasksEditAnswer>;

const leftUnsavedStore = createStore<ReadonlyMap<string, DocumentEditor>>(new Map());

const wordsOwnerStore = createStore<SignedInAccount | undefined>(undefined);

const openUnsavedStore = createStore<readonly string[]>([]);

const savingLeftStore = createStore<readonly symbol[]>([]);

const titlesUnsavedStore = createStore<readonly string[]>([]);

function mark<Key>(marks: Store<readonly Key[]>, key: Key, unsaved: boolean): void {
  marks.setState((held) => {
    const others = held.filter((standing) => standing !== key);

    return unsaved ? [...others, key] : others;
  });
}

const LEFT_UNSAVED = {
  WORDS: "Your description edits could not be saved.",
  KEEP_MINE,
} as const;

interface LeftTask {
  readonly taskId: string;
  readonly owner: SignedInAccount | undefined;
  readonly signedIn: () => SignedInAccount | undefined;
  readonly save: LeftSave;
  readonly place: EditPlace;
  readonly toast: (notice: ToastNotice) => void;
}

function takeLeft(taskId: string): DocumentEditor | undefined {
  const held = leftUnsavedStore.state;
  const kept = held.get(taskId);

  if (kept === undefined) return undefined;
  const rest = new Map(held);
  rest.delete(taskId);
  leftUnsavedStore.setState(() => rest);

  return kept;
}

function failureOf<Answered extends object>(answered: Answered): Answered | undefined {
  return "failure" in answered ? answered : undefined;
}

function keepLeft(left: LeftTask, now: DocumentEditor, saving: symbol, cause?: unknown): void {
  const { taskId } = left;

  if (!sameAccount(left.signedIn(), left.owner)) {
    mark(savingLeftStore, saving, false);

    return;
  }

  const kept = editorLeft(now);
  const held = new Map(leftUnsavedStore.state);

  if (kept === undefined) held.delete(taskId);
  else held.set(taskId, kept);
  leftUnsavedStore.setState(() => held);
  mark(savingLeftStore, saving, false);

  if (kept === undefined) return;
  const { state } = kept;
  const conflict = state.kind === DOCUMENT_EDITOR_STATE.CONFLICT;

  const press = () => {
    const standing = takeLeft(taskId);

    if (standing !== undefined) saveLeft(left, editorKeptMine(standing));
  };

  left.toast({
    replayUnmasked: !conflict,
    words: LEFT_UNSAVED.WORDS,
    ...(conflict && { detail: conflictWords(state.by, left.place).note }),
    tone: STATUS_TONE.DANGER,
    subject: taskId,
    persists: true,
    action: {
      label: conflict ? LEFT_UNSAVED.KEEP_MINE : VERB.TRY_AGAIN,
      replayUnmasked: true,
      onPress: press,
    },
    failure: conflict
      ? {
          surface: FAILURE_SURFACE.DESCRIPTION_SAVE,
          cause: FAILURE_CONDITION.CONFLICT,
          about: { taskId },
          refused: true,
        }
      : {
          surface: FAILURE_SURFACE.DESCRIPTION_SAVE,
          cause: cause ?? FAILURE_CONDITION.NOT_KEPT,
          about: { taskId },
        },
  });
}

function saveLeft(
  left: LeftTask,
  now: DocumentEditor,
  saving = Symbol(left.taskId),
  cause?: unknown,
): void {
  if (!sameAccount(left.signedIn(), left.owner)) {
    mark(savingLeftStore, saving, false);

    return;
  }

  mark(savingLeftStore, saving, true);
  const request = leavingSave(now);

  if (request === undefined) {
    keepLeft(left, now, saving, cause);

    return;
  }

  const sent = editorSent(now, request);
  left.save(request).then(
    (answered) => keepLeft(left, editorAnswered(sent, answered), saving, failureOf(answered)),
    (refused: Error) => keepLeft(left, editorRefused(sent, refused.message), saving, refused),
  );
}

export const EDITOR_PLACE = {
  TITLE: "title",
  EMPTY: "empty",
} as const;

export type EditorHost = number | (typeof EDITOR_PLACE)[keyof typeof EDITOR_PLACE];

interface KeptHistory {
  readonly taskId: string;
  readonly history: EditorHistory;
}

export interface DescriptionEditing {
  readonly editor: DocumentEditor | undefined;
  readonly placement: DescriptionEditorPlacement | undefined;
  readonly open: (placement?: DescriptionEditorPlacement) => void;
  readonly typeText: (text: string, anchors?: DescriptionCommentAnchors) => void;
  readonly close: (select?: EditorHost) => void;
  readonly selecting: EditorHost | undefined;
  readonly selected: () => void;
  readonly cursor: EditorHost | undefined;
  readonly select: (host: EditorHost) => void;
  readonly holdWords: (handOver: (() => void) | undefined) => void;
  readonly holdingWords: () => void;
  readonly rebase: (base: string, text: string) => void;
  readonly keepMine: () => void;
  readonly takeTheirs: () => void;
  readonly conflict: ConflictWords | undefined;
  readonly retry: () => void;
  readonly saves: number;
  readonly waiting: boolean;
  readonly history: EditorHistory | undefined;
  readonly step: HistoryStep | undefined;
  readonly keepHistory: (history: EditorHistory) => void;
  readonly stepHistory: (step: HistoryStep) => void;
}

export function useDescriptionWordsUnsaved(): boolean {
  const open = useSelector(openUnsavedStore, (held) => held.length > 0);
  const saving = useSelector(savingLeftStore, (held) => held.length > 0);
  const left = useSelector(leftUnsavedStore, (held) => held.size > 0);
  const titles = useSelector(titlesUnsavedStore, (held) => held.length > 0);

  return open || saving || left || titles;
}

export function useDescriptionWordsOwner(): void {
  const account = useQuery({ ...appStateQuery, select: selectSignedIn }).data;
  const withdrawToast = useWithdrawToast();
  useLayoutEffect(() => {
    const held = wordsOwnerStore.state;
    wordsOwnerStore.setState(() => account);

    if (sameAccount(held, account)) return;

    for (const taskId of leftUnsavedStore.state.keys()) withdrawToast(taskId);
    leftUnsavedStore.setState(() => new Map());
  }, [withdrawToast, account]);
}

export function useMarkTitleUnsaved(): (unsaved: boolean) => void {
  const key = useId();

  return useCallback((unsaved: boolean) => mark(titlesUnsavedStore, key, unsaved), [key]);
}

export function useDescriptionEditing(
  taskId: string,
  text: string | undefined,
  edit: DescriptionEditMutation,
  place: EditPlace,
): DescriptionEditing {
  const queryClient = useQueryClient();
  const { mutateAsync: save } = useMutationCalls(edit);
  const [editor, setEditor] = useState<DocumentEditor | undefined>(undefined);
  const [placement, setPlacement] = useState<DescriptionEditorPlacement | undefined>(undefined);
  const [selecting, setSelecting] = useState<EditorHost | undefined>(undefined);
  const [cursor, setCursor] = useState<EditorHost | undefined>(undefined);
  const [saves, setSaves] = useState(0);
  const [waiting, setWaiting] = useState(false);
  const waitShown = useWait();
  const [holding, setHolding] = useState(false);
  const [closedWith, setClosedWith] = useState<KeptHistory | undefined>(undefined);
  const [step, setStep] = useState<HistoryStep | undefined>(undefined);
  const owner = useQuery({ ...appStateQuery, select: selectSignedIn }).data;
  const signedInNow = () => selectSignedIn(queryClient.getQueryData(appStateQuery.queryKey));
  const wroteAs = useRef(owner);
  const toast = useToast();
  const withdrawToast = useWithdrawToast();
  const heldWords = useRef<(() => void) | undefined>(undefined);
  const pause = useWait();
  const pausedOn = useCreateStore<number | undefined>(undefined);
  const pausedAt = useSelector(pausedOn);
  const latest = useRef(editor);
  latest.current = editor;
  const deviceDraft = useDescriptionDraft(taskId);

  const { mutate: settleDraft } = useMutation(
    pressMutation(ACT_KIND.TASKS_DESCRIPTION_DRAFT_SETTLE),
  );

  const takesUp = useRef(true);
  const settlesOnSave = useRef<string | undefined>(undefined);
  const keptWaiting = useRef<string | undefined>(undefined);

  const { mutate: keepWords } = useMutation(pressMutation(ACT_KIND.TASKS_DESCRIPTION_DRAFT_KEEP));

  const letGoKept = () => {
    const kept = keptWaiting.current;

    if (kept === undefined) return;
    keptWaiting.current = undefined;
    settleDraft({ taskId, draft: kept });
  };

  const keptWhileWaiting = (held: DocumentEditor) => {
    const waiting = waitingWords(held);

    if (waiting === undefined) {
      if (backToSent(held)) letGoKept();

      return;
    }

    const words = waiting.description.value;

    if (keptWaiting.current === words) return;
    keptWaiting.current = words;

    keepWords(
      { taskId, edit: waiting },
      {
        onSettled: (kept) => {
          if (kept !== true && keptWaiting.current === words) keptWaiting.current = undefined;
        },
      },
    );
  };

  const stamp = useRef(0);
  const opening = useRef(0);
  const flight = useRef<Promise<TasksEditAnswer> | undefined>(undefined);
  const writes = useRef(edit);
  const drawnPlace = useRef(place);
  useEffect(() => {
    writes.current = edit;
    drawnPlace.current = place;
  });

  const send = () => {
    const held = latest.current;

    if (held === undefined || !sameAccount(signedInNow(), wroteAs.current)) return;
    keptWhileWaiting(held);
    const request = pendingSave(held);

    if (request === undefined) return;
    const sentFrom = opening.current;
    const settles = settlesOnSave.current;
    const superseded = keptWaiting.current;
    keptWaiting.current = undefined;

    const landed = (next: (now: DocumentEditor) => DocumentEditor) =>
      setEditor((now) => (now !== undefined && opening.current === sentFrom ? next(now) : now));

    latest.current = editorSent(held, request);
    setEditor(latest.current);
    flight.current = save(request);
    flight.current.then(
      (answered) => {
        landed((now) => editorAnswered(now, answered));

        if (opening.current !== sentFrom) return;

        if (!("saved" in answered)) {
          keptWaiting.current ??= superseded;

          return;
        }

        setSaves((count) => count + 1);

        if (superseded !== undefined) settleDraft({ taskId, draft: superseded });

        if (settles === undefined) return;

        if (settlesOnSave.current === settles) settlesOnSave.current = undefined;
        settleDraft({ taskId, draft: settles });
      },
      (refused: Error) => {
        landed((now) => editorRefused(now, refused.message));

        if (opening.current === sentFrom) keptWaiting.current ??= superseded;
      },
    );
  };

  const changed = (next: (now: DocumentEditor) => DocumentEditor) => {
    if (latest.current === undefined) return;
    latest.current = next(latest.current);
    setEditor(latest.current);
    stamp.current += 1;
    const at = stamp.current;
    pause.start(
      Effect.andThen(
        Effect.sleep(SAVE_PAUSE),
        Effect.sync(() => pausedOn.setState(() => at)),
      ),
    );
  };

  const sendingNow = editor?.sending !== undefined;
  useEffect(() => {
    setWaiting(false);

    if (!sendingNow) return undefined;
    waitShown.start(
      Effect.andThen(
        Effect.sleep(WAITING_SHOWN),
        Effect.sync(() => setWaiting(true)),
      ),
    );

    return waitShown.stop;
  }, [sendingNow, waitShown]);

  const unsaved = editor !== undefined && (holding || editor.draft !== editor.base);
  useEffect(() => {
    if (!unsaved) return;
    mark(openUnsavedStore, taskId, true);

    return () => mark(openUnsavedStore, taskId, false);
  }, [taskId, unsaved]);

  useEffect(() => {
    if (sameAccount(wroteAs.current, owner)) {
      wroteAs.current = owner;

      return;
    }

    setClosedWith(undefined);

    if (latest.current === undefined) return;
    opening.current += 1;
    latest.current = undefined;
    setEditor(undefined);
    setHolding(false);
  }, [owner]);

  useEffect(() => {
    if (pausedAt === stamp.current) send();
  });

  const shownDraft = () =>
    deviceDraft !== undefined &&
    latest.current?.state.kind === DOCUMENT_EDITOR_STATE.CONFLICT &&
    latest.current.draft === deviceDraft.draft
      ? deviceDraft.draft
      : undefined;

  useEffect(() => {
    if (editor === undefined || !editor.closing) return;

    if (editorCloses(editor)) setEditor(undefined);
    else send();
  });

  useEffect(() => {
    opening.current += 1;
    const kept = text === undefined ? undefined : takeLeft(taskId);

    if (kept !== undefined) withdrawToast(taskId);
    wroteAs.current = signedInNow();
    latest.current = kept;
    setEditor(kept);
    setSelecting(undefined);
    setCursor(undefined);
    setClosedWith(undefined);
    setStep(undefined);
    takesUp.current = kept === undefined;
    settlesOnSave.current = undefined;
    keptWaiting.current = undefined;

    return () => {
      heldWords.current?.();
      const held = latest.current;

      if (held === undefined) return;
      const leaving = new MutationObserver(queryClient, writes.current);

      const left: LeftTask = {
        taskId,
        owner: wroteAs.current,
        signedIn: signedInNow,
        save: (request) => leaving.mutate(request),
        place: drawnPlace.current,
        toast,
      };

      if (held.sending === undefined) {
        saveLeft(left, held);

        return;
      }

      const waiting = waitingWords(held);
      const kept = keptWaiting.current;

      if (waiting !== undefined && sameAccount(signedInNow(), wroteAs.current)) {
        new MutationObserver(
          queryClient,
          actMutation(ACT_KIND.TASKS_DESCRIPTION_DRAFT_KEEP),
        ).mutate({ taskId, edit: waiting });
      } else if (kept !== undefined && backToSent(held)) {
        new MutationObserver(
          queryClient,
          actMutation(ACT_KIND.TASKS_DESCRIPTION_DRAFT_SETTLE),
        ).mutate({ taskId, draft: kept });
      }

      const saving = Symbol(taskId);
      mark(savingLeftStore, saving, true);
      flight.current?.then(
        (answered) => saveLeft(left, editorAnswered(held, answered), saving, failureOf(answered)),
        (refused: Error) => saveLeft(left, editorRefused(held, refused.message), saving, refused),
      );
    };
  }, [taskId]);

  useEffect(() => {
    if (deviceDraft === undefined || !takesUp.current) return;

    if (text === undefined || latest.current !== undefined) return;
    takesUp.current = false;
    opening.current += 1;
    wroteAs.current = signedInNow();
    latest.current = editorKeptAside({
      draft: deviceDraft.draft,
      base: deviceDraft.base,
      ...(deviceDraft.anchors !== undefined && { anchors: deviceDraft.anchors }),
      current: text,
      ...(deviceDraft.by !== undefined && text === deviceDraft.current && { by: deviceDraft.by }),
    });
    setEditor(latest.current);
  });

  const open = (place?: DescriptionEditorPlacement) => {
    if (text === undefined) return;

    if (editor !== undefined && !editorCloses(editorCloseAsked(editor))) return;
    takesUp.current = false;
    opening.current += 1;
    wroteAs.current = signedInNow();
    setEditor(editorOpened(text));
    setPlacement(place);
    setSelecting(undefined);
    setStep(undefined);
  };

  const history =
    closedWith !== undefined && closedWith.taskId === taskId && closedWith.history.markdown === text
      ? closedWith.history
      : undefined;

  return {
    editor,
    placement,
    open,
    typeText: (words, anchors) => {
      setHolding(false);
      changed((now) => editorTyped(now, words, anchors));
    },
    close: (select) => {
      if (latest.current === undefined) return;

      if (select !== undefined) setSelecting(select);
      latest.current = editorCloseAsked(latest.current);
      setEditor(latest.current);
      send();
    },
    selecting,
    selected: () => setSelecting(undefined),
    cursor,
    select: setCursor,
    holdWords: (handOver) => {
      heldWords.current = handOver;

      if (handOver === undefined) setHolding(false);
    },
    holdingWords: () => setHolding(true),
    rebase: (base, words) => {
      if (latest.current === undefined) return;
      latest.current = editorRebased(latest.current, base, words);
      setEditor(latest.current);
    },
    keepMine: () => {
      settlesOnSave.current = shownDraft();
      changed(editorKeptMine);
    },
    takeTheirs: () => {
      const shown = shownDraft();

      if (shown !== undefined) settleDraft({ taskId, draft: shown });
      letGoKept();
      setEditor((now) => (now === undefined ? now : editorTookTheirs(now)));
    },
    conflict:
      editor?.state.kind === DOCUMENT_EDITOR_STATE.CONFLICT
        ? conflictWords(editor.state.by, place)
        : undefined,
    retry: () => {
      if (latest.current === undefined) return;
      latest.current = editorRetried(latest.current);
      send();
    },
    saves,
    waiting,
    history,
    step,
    keepHistory: (left) => {
      if (sameAccount(signedInNow(), wroteAs.current)) setClosedWith({ taskId, history: left });
    },
    stepHistory: (next) => {
      if (editor !== undefined || history === undefined) return;
      open();
      setStep(next);
    },
  };
}
