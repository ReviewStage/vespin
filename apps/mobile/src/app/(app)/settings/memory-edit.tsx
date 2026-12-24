import {
  MEMORY_EDITOR_WORDS,
  MEMORY_PAGE_WORDS,
  MEMORY_SAVE_FAILED,
  memorySaveRefusal,
} from "@repo/features/memory-settings-words";
import { MEMORY_BOUNDS } from "@repo/features/memory-wire";
import { ACT_KIND } from "@repo/host/acts";
import { selectWorkspaceMemories, selectWorkspaces } from "@repo/host/app-state-reads";
import { HELD_STANDING } from "@repo/host/held-read";
import {
  alertFailure,
  BUZZ,
  ConfirmAsk,
  EmptyState,
  GLYPH,
  ListSection,
  SCREEN_GROUND,
  Screen,
  SettingsForm,
  TRY_AGAIN_WORDS,
  useColors,
  WordsField,
} from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useMemo, useRef, useState } from "react";
import { useChosenWorkspace } from "../../../chosen-workspace.js";
import { useCloseSheet } from "../../../close-sheet.js";
import { appStateQuery } from "../../../host/app-state-query.js";
import { useHostActs } from "../../../host/host-provider.js";
import { useLiveFollow } from "../../../host/live-follow.js";
import { useHeld } from "../../../host/use-held.js";
import { logRefused } from "../../../log-refused.js";
import { SETTINGS_ROUTE } from "../../../settings-button.js";
import { DISCARD_WORDS, useKeptWords } from "../../../use-kept-words.js";
import { useWrite } from "../../../use-write.js";

export { ScreenBoundary as ErrorBoundary } from "../../../screen-boundary.js";

const WORDS_TEST_ID = "memory-words";

const MEMORY_SYMBOL = GLYPH.MEMORY;

export default function MemoryEditScreen() {
  const { workspace, memory, words, refused } = useLocalSearchParams<{
    workspace?: string;
    memory?: string;
    words?: string;
    refused?: string;
  }>();

  const { data: read } = useQuery({ ...appStateQuery, select: selectWorkspaces });
  const workspaces = read ?? [];
  const { chosen } = useChosenWorkspace(workspaces);

  const target =
    workspace === undefined ? chosen : workspaces.find((each) => each.id === workspace);

  if (target === undefined && workspace !== undefined && read !== undefined) {
    return (
      <Screen ground={SCREEN_GROUND.GROUPED}>
        <EmptyState title={MEMORY_EDITOR_WORDS.WORKSPACE_GONE} symbol={MEMORY_SYMBOL} />
      </Screen>
    );
  }

  if (target === undefined) return null;

  return (
    <MemoryEditor
      key={target.id}
      workspaceId={target.id}
      memoryId={memory}
      draft={words}
      refused={refused}
    />
  );
}

function MemoryEditor({
  workspaceId,
  memoryId,
  draft,
  refused,
}: {
  readonly workspaceId: string;
  readonly memoryId: string | undefined;
  readonly draft: string | undefined;
  readonly refused: string | undefined;
}) {
  const colors = useColors();
  const router = useRouter();
  const close = useCloseSheet();
  const acts = useHostActs();
  const write = useWrite();

  const held = useHeld(useMemo(() => selectWorkspaceMemories(workspaceId), [workspaceId]));
  const rows = held.standing === HELD_STANDING.LIVE ? held.value : undefined;
  const live = memoryId === undefined ? undefined : rows?.find((each) => each.id === memoryId);
  const [memory, setMemory] = useState(live);

  if (memory === undefined && live !== undefined) setMemory(live);
  const [words, setWords] = useState<string | undefined>(draft);
  const [saving, setSaving] = useState(false);

  const reading = memoryId !== undefined && rows === undefined;
  const failed = reading && held.standing === HELD_STANDING.NEVER_FAILED;

  const gone =
    memoryId !== undefined &&
    rows !== undefined &&
    (memory === undefined || (!saving && live === undefined));

  const out = useRef(false);
  useLiveFollow(workspaceId, (id) => acts[ACT_KIND.MEMORIES_FOLLOW]({ workspaceId: id }));

  const saved = memory?.text ?? "";
  const text = (words ?? saved).trim();
  const unchanged = draft !== undefined && words === draft;
  const tooLong = text.length > MEMORY_BOUNDS.MAX_CHARS;
  const changed = !reading && !gone && text !== saved.trim();
  const kept = useKeptWords(!reading && !saving && text !== saved.trim());

  const save = () => {
    if (out.current || saving || !changed || text === "" || tooLong) return;
    out.current = true;
    setSaving(true);

    void write(
      () =>
        acts[ACT_KIND.MEMORIES_SAVE]({
          workspaceId,
          text,
          ...(memory !== undefined && { replaces: memory.id }),
        }),
      {
        refused: memorySaveRefusal,
        unanswered: MEMORY_SAVE_FAILED,
        inPlace: (refusal) => {
          alertFailure({
            message: refusal,
            retry: () =>
              router.push({
                pathname: SETTINGS_ROUTE.MEMORY_EDIT,
                params: {
                  workspace: workspaceId,
                  ...(memory !== undefined && { memory: memory.id }),
                  words: text,
                  refused: refusal,
                },
              }),
          });
        },
        went: BUZZ.SUCCESS,
      },
    ).then((went) => {
      out.current = false;

      if (!went) setSaving(false);
    });

    kept.release();
    close();
  };

  const title = memoryId === undefined ? MEMORY_EDITOR_WORDS.ADD : MEMORY_EDITOR_WORDS.EDIT;

  return (
    <>
      <Stack.Screen options={{ title }} />
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button
          variant="prominent"
          tintColor={colors.ACCENT}
          disabled={saving || !changed || text === "" || tooLong}
          onPress={save}
        >
          {MEMORY_EDITOR_WORDS.SAVE}
        </Stack.Toolbar.Button>
      </Stack.Toolbar>
      <ConfirmAsk
        title={DISCARD_WORDS.QUESTION}
        act={DISCARD_WORDS.DISCARD}
        destructive
        presented={kept.asking}
        onAct={kept.discard}
        onDismiss={kept.stay}
      />
      <Screen ground={SCREEN_GROUND.GROUPED}>
        {failed ? (
          <EmptyState
            title={MEMORY_PAGE_WORDS.FAILED}
            symbol={GLYPH.FAILED}
            readFailed
            retry={() =>
              void acts[ACT_KIND.MEMORIES_RETRY]({ workspaceId }).catch(
                logRefused("Reading the memories again"),
              )
            }
          />
        ) : reading && held.standing === HELD_STANDING.KEPT ? (
          <EmptyState
            title={MEMORY_PAGE_WORDS.READING}
            symbol={MEMORY_SYMBOL}
            action={{
              label: TRY_AGAIN_WORDS,
              onPress: () =>
                void acts[ACT_KIND.MEMORIES_RETRY]({ workspaceId }).catch(
                  logRefused("Reading the memories again"),
                ),
            }}
          />
        ) : reading ? (
          <EmptyState title={MEMORY_PAGE_WORDS.READING} symbol={MEMORY_SYMBOL} loading />
        ) : gone ? (
          <EmptyState title={MEMORY_EDITOR_WORDS.GONE} symbol={MEMORY_SYMBOL} />
        ) : (
          <SettingsForm>
            <ListSection
              footer={tooLong ? MEMORY_EDITOR_WORDS.TOO_LONG : unchanged ? refused : undefined}
            >
              <WordsField
                placeholder={MEMORY_EDITOR_WORDS.PLACEHOLDER}
                initialWords={draft ?? saved}
                autoFocus
                onWords={setWords}
                testId={WORDS_TEST_ID}
                label={title}
                disabled={saving}
              />
            </ListSection>
          </SettingsForm>
        )}
      </Screen>
    </>
  );
}
