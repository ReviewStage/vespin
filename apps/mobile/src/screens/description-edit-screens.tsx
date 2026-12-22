import { signedInAccountId } from "@repo/credentials/snapshot";
import { PRODUCT_PICTURE_KIND } from "@repo/features/analytics";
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
  editorTyped,
  pendingSave,
} from "@repo/features/description-edit-model";
import { KEEP_MINE, lastEditConflict } from "@repo/features/description-edit-words";
import { PICTURE_OWNER } from "@repo/features/picture-source-wire";
import { TASK_BOUNDS } from "@repo/features/task-wire";
import type { TasksEditAnswer } from "@repo/features/tasks-view";
import { ACT_UNREACHED_WORDS, loadingWords, readFailedWords } from "@repo/features/words";
import { ACT_KIND } from "@repo/host/acts";
import {
  alertFailure,
  askToChoose,
  BAR_TITLE,
  BUTTON_LOOK,
  BUZZ,
  buzz,
  ConfirmAsk,
  type DocumentFieldHandle,
  DocumentPage,
  EmptyState,
  GLYPH,
  glyphSymbol,
  TRY_AGAIN_WORDS,
  useColors,
} from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { setStringAsync } from "expo-clipboard";
import { Stack } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { useCloseSheet } from "../close-sheet.js";
import { appStateQuery } from "../host/app-state-query.js";
import { useHostActs } from "../host/host-provider.js";
import { LinkWorkspace } from "../tasks/link-standings.js";
import { useDescriptionPictures } from "../tasks/use-description-pictures.js";
import { type TaskOverview, useTaskOverview } from "../tasks/use-tasks.js";
import { useDocumentMentions } from "../use-document-mentions.js";
import { DISCARD_CHANGES_WORDS, useKeptWords } from "../use-kept-words.js";
import { PicturesProvider } from "../use-pictures.js";
import { useWrite, WRITE_SUBJECT } from "../use-write.js";

export const DESCRIPTION_EDIT_WORDS = {
  TITLE: "Edit description",
  CANCEL: "Cancel",
  SAVE: "Save",
  PLACEHOLDER: "Write the description",
  COPY_MINE: "Copy my text",
  READING: loadingWords("the description"),
  UNREAD: readFailedWords("the description"),
  TRY_AGAIN: TRY_AGAIN_WORDS,
} as const;

const WORDS = DESCRIPTION_EDIT_WORDS;

export const EDIT_DESCRIPTION_ROUTE = "/edit-description";

const WORDS_TEST_ID = "description-words";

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

function EditorBar({
  ready,
  onSave,
  onCancel,
}: {
  readonly ready: boolean;
  readonly onSave: () => void;
  readonly onCancel: () => void;
}) {
  const colors = useColors();

  const options = useMemo(
    () => ({
      headerShown: true,
      title: WORDS.TITLE,
      headerTintColor: colors.TEXT,
      headerTitleStyle: { ...BAR_TITLE.SCREEN, color: colors.TEXT },
      headerShadowVisible: false,
      contentStyle: { backgroundColor: colors.GROUND },
    }),
    [colors],
  );

  return (
    <>
      <Stack.Screen options={options} />
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.Button
          icon={glyphSymbol(GLYPH.CLOSE)}
          accessibilityLabel={WORDS.CANCEL}
          onPress={onCancel}
        >
          {WORDS.CANCEL}
        </Stack.Toolbar.Button>
      </Stack.Toolbar>
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button
          variant="prominent"
          tintColor={colors.ACCENT}
          disabled={!ready}
          onPress={onSave}
        >
          {WORDS.SAVE}
        </Stack.Toolbar.Button>
      </Stack.Toolbar>
    </>
  );
}

export function copyMine(words: string): void {
  setStringAsync(words)
    .then(() => buzz(BUZZ.LIGHT))
    .catch((cause: unknown) => {
      console.error("The description's words could not be copied.", cause);
      buzz(BUZZ.ERROR);
    });
}

function DescriptionEditor({
  overview,
  body,
}: {
  readonly overview: TaskOverview;
  readonly body: string;
}) {
  const { task } = overview;
  const acts = useHostActs();
  const write = useWrite();
  const [editor, setEditor] = useState(() => editorOpened(body));
  const live = useRef(editor);
  const standing = useRef(true);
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

  const field = useRef<DocumentFieldHandle>(null);

  const { mentions, onAtWord } = useDocumentMentions(
    { workspaceId: overview.workspace?.id, taskId: task.id, description: editor.draft },
    field,
  );

  const files = useMemo(
    () => ({ taskId: task.id, types: overview.document?.fileTypes }),
    [task.id, overview.document?.fileTypes],
  );

  const media = useDescriptionPictures(body, files);

  const kept = useKeptWords(editor.draft !== editor.base);
  const close = useCloseSheet(kept);

  const conflict =
    editor.state.kind === DOCUMENT_EDITOR_STATE.CONFLICT
      ? lastEditConflict(editor.state.by, readerId)
      : undefined;

  const update = (next: DocumentEditor) => {
    live.current = next;
    setEditor(next);
  };

  const leave = () => {
    kept.release();
    close();
  };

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
        { label: WORDS.COPY_MINE, onPress: () => copyMine(live.current.draft) },
        {
          label: words.take,
          destructive: true,
          onPress: () => {
            update(editorTookTheirs(live.current));
            leave();
          },
        },
      ],
    });
  };

  const save = () => {
    const now = live.current;

    if (now.sending !== undefined) return;

    if (now.state.kind === DOCUMENT_EDITOR_STATE.CONFLICT) {
      askConflict(now);

      return;
    }

    const retried = editorRetried(now);
    const request = pendingSave(retried);

    if (request === undefined) return;
    update(editorSent(retried, request));
    let answered: TasksEditAnswer | undefined;
    let refusal: string | undefined;
    let noticed = false;

    void write(
      () =>
        acts[ACT_KIND.TASKS_EDIT]({ taskId: task.id, edit: request }).then((answer) => {
          answered = answer;

          return answer;
        }),
      {
        refused: (answer) => refusalOf(live.current, answer, readerId),
        subject: { kind: WRITE_SUBJECT.TASK_DESCRIPTION, id: task.id },
        went: BUZZ.SUCCESS,
        inPlace: (words, said) => {
          refusal = words;
          noticed = said;
        },
      },
    ).then((went) => {
      if (!standing.current) return;

      const settled =
        answered === undefined
          ? editorRefused(live.current, refusal ?? ACT_UNREACHED_WORDS)
          : editorAnswered(live.current, answered);

      update(settled);

      if (went && settled.draft === settled.base) {
        leave();

        return;
      }

      if (settled.state.kind === DOCUMENT_EDITOR_STATE.CONFLICT) {
        askConflict(settled);

        return;
      }

      if (settled.state.kind !== DOCUMENT_EDITOR_STATE.FAILED || noticed) return;
      alertFailure({
        message: refusal ?? settled.state.note,
        retry: () => {
          if (standing.current) save();
        },
      });
    });
  };

  const saveTyped = () => {
    field.current?.flush();
    save();
  };

  const cancelTyped = () => {
    field.current?.flush();
    close();
  };

  const ready =
    editor.sending === undefined &&
    (conflict !== undefined || pendingSave(editorRetried(editor)) !== undefined);

  return (
    <LinkWorkspace id={task.workspaceId}>
      <EditorBar ready={ready} onSave={saveTyped} onCancel={cancelTyped} />
      <ConfirmAsk
        title={DISCARD_CHANGES_WORDS.QUESTION}
        act={DISCARD_CHANGES_WORDS.DISCARD}
        destructive
        presented={kept.asking}
        onAct={kept.discard}
        onDismiss={kept.stay}
      />
      <PicturesProvider
        owner={PICTURE_OWNER.TASK}
        ownerId={task.id}
        kind={PRODUCT_PICTURE_KIND.DESCRIPTION}
      >
        <DocumentPage
          ref={field}
          value={editor.draft}
          onChange={(words) => update(editorTyped(live.current, words))}
          placeholder={WORDS.PLACEHOLDER}
          editable={editor.sending === undefined}
          problem={problemOf(editor, conflict?.note)}
          repository={task.repository}
          onAtWord={onAtWord}
          media={media}
          mentions={mentions}
          testID={WORDS_TEST_ID}
        />
      </PicturesProvider>
    </LinkWorkspace>
  );
}

export function DescriptionEditScreen({ taskId }: { readonly taskId: string }) {
  const overview = useTaskOverview(taskId);
  const close = useCloseSheet();
  const body = overview?.document?.description.body;
  const retry = overview?.documentRetry;

  if (overview !== undefined && body !== undefined) {
    return <DescriptionEditor key={overview.task.id} overview={overview} body={body} />;
  }

  return (
    <>
      <EditorBar ready={false} onSave={() => undefined} onCancel={close} />
      {retry === undefined ? (
        <EmptyState title={WORDS.READING} symbol={GLYPH.FILE_TEXT} loading />
      ) : (
        <EmptyState
          title={WORDS.UNREAD}
          symbol={GLYPH.FAILED}
          readFailed
          action={{ label: WORDS.TRY_AGAIN, onPress: retry, look: BUTTON_LOOK.BORDERED }}
        />
      )}
    </>
  );
}
