import { PRODUCT_PICTURE_KIND } from "@repo/features/analytics";
import { editorRetried, editorTyped, pendingSave } from "@repo/features/description-edit-model";
import { PICTURE_OWNER } from "@repo/features/picture-source-wire";
import { loadingWords, readFailedWords } from "@repo/features/words";
import {
  BAR_TITLE,
  BUTTON_LOOK,
  BUZZ,
  ConfirmAsk,
  type DocumentFieldHandle,
  DocumentPage,
  EmptyState,
  GLYPH,
  glyphSymbol,
  TRY_AGAIN_WORDS,
  useColors,
} from "@repo/ui-native";
import { Stack } from "expo-router";
import { useEffect, useMemo, useRef } from "react";
import { useCloseSheet } from "../close-sheet.js";
import { LinkWorkspace } from "../tasks/link-standings.js";
import { useDescriptionPictures } from "../tasks/use-description-pictures.js";
import { COPY_MINE_WORDS, useDescriptionSave } from "../tasks/use-description-save.js";
import { type TaskOverview, useTaskOverview } from "../tasks/use-tasks.js";
import { useDocumentMentions } from "../use-document-mentions.js";
import { DISCARD_CHANGES_WORDS, useKeptWords } from "../use-kept-words.js";
import { PicturesProvider } from "../use-pictures.js";

export const DESCRIPTION_EDIT_WORDS = {
  TITLE: "Edit description",
  CANCEL: "Cancel",
  SAVE: "Save",
  PLACEHOLDER: "Write the description",
  COPY_MINE: COPY_MINE_WORDS,
  READING: loadingWords("the description"),
  UNREAD: readFailedWords("the description"),
  TRY_AGAIN: TRY_AGAIN_WORDS,
} as const;

const WORDS = DESCRIPTION_EDIT_WORDS;

export const EDIT_DESCRIPTION_ROUTE = "/edit-description";

const WORDS_TEST_ID = "description-words";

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

function DescriptionEditor({
  overview,
  body,
}: {
  readonly overview: TaskOverview;
  readonly body: string;
}) {
  const { task } = overview;
  const field = useRef<DocumentFieldHandle>(null);
  const leaveRef = useRef<() => void>(() => undefined);

  const { editor, live, conflict, problem, update, save } = useDescriptionSave({
    taskId: task.id,
    body,
    went: BUZZ.SUCCESS,
    onSettled: ({ settled, went, standing }) => {
      if (standing && went && settled.draft === settled.base) leaveRef.current();
    },
    onTookTheirs: () => leaveRef.current(),
  });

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

  useEffect(() => {
    leaveRef.current = () => {
      kept.release();
      close();
    };
  });

  const saveTyped = () => {
    field.current?.flush();
    save();
  };

  const cancelTyped = () => {
    field.current?.flush();
    close();
  };

  const ready =
    editor.sending === undefined && (conflict || pendingSave(editorRetried(editor)) !== undefined);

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
          problem={problem}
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
