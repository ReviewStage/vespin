// memory-edit.tsx -- Settings' page a memory's words are written on: a new one from Memory's +, or one the reader may change from its row, saved through the host as the panel's card saves it.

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
  BUZZ,
  ConfirmAsk,
  EmptyState,
  GLYPH,
  ListSection,
  NOTICE_KIND,
  SCREEN_GROUND,
  Screen,
  SettingsForm,
  TRY_AGAIN_WORDS,
  useColors,
  useFailureNotices,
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
import { SETTINGS_ROUTE } from "../../../settings-button.js";
import { DISCARD_WORDS, useKeptWords } from "../../../use-kept-words.js";
import { useWrite } from "../../../use-write.js";

export { ScreenBoundary as ErrorBoundary } from "../../../screen-boundary.js";

/** The name a flow finds the words by. */
const WORDS_TEST_ID = "memory-words";

/** The glyph a memory gone meanwhile stands under, the panel's brain. */
const MEMORY_SYMBOL = GLYPH.MEMORY;

export default function MemoryEditScreen() {
  // Note that a refused save reopens the page holding its words and why, as its notice's Try again opens it.
  const { workspace, memory, words, refused } = useLocalSearchParams<{
    workspace?: string;
    memory?: string;
    words?: string;
    refused?: string;
  }>();

  const { data: read } = useQuery({ ...appStateQuery, select: selectWorkspaces });
  const workspaces = read ?? [];
  const { chosen } = useChosenWorkspace(workspaces);

  // Note that a refused save reopens in the workspace it was for, even where another has been chosen since, and opens nowhere once that workspace is gone, so its words are never saved into another.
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

  // Note that the page is drawn anew for each workspace, so a draft never carries into another.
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

/** Says on the console a read asked again that did not go; the page still says the read failed. */
function retryLost(cause: unknown): void {
  console.error("Reading the memories again did not go.", cause);
}

/**
 * A memory's words, as the panel's card writes them: a new one's from
 * nothing, or one the reader may change from its words as they stand,
 * headed New memory or Edit memory. Save in the bar is lit once the words
 * are new, not empty, and within the panel's bound; it saves through the
 * one save act, an edit naming the memory it replaces, and goes back to
 * Memory as the save is sent. A save refused says why in the failure notice,
 * whose Try again opens the page again holding the refused words, with why
 * under them, so they are edited rather than sent blind. Back, or a swipe down of Settings, asks first while
 * the words differ from what was saved. An edit whose memory was deleted
 * meanwhile says so in place of the words.
 */
function MemoryEditor({
  workspaceId,
  memoryId,
  draft,
  refused,
}: {
  readonly workspaceId: string;
  readonly memoryId: string | undefined;
  /** Words a refused save left, which the page opens holding. */
  readonly draft: string | undefined;
  /** Why that save was refused, said under the words. */
  readonly refused: string | undefined;
}) {
  const colors = useColors();
  const router = useRouter();
  const close = useCloseSheet();
  const acts = useHostActs();
  const write = useWrite();
  const notices = useFailureNotices();

  const held = useHeld(useMemo(() => selectWorkspaceMemories(workspaceId), [workspaceId]));
  // Note that an edit starts only from the service's answer, never from memories the phone kept from an earlier launch, since a save sends its words whole and would write over a correction made meanwhile.
  const rows = held.standing === HELD_STANDING.LIVE ? held.value : undefined;
  const live = memoryId === undefined ? undefined : rows?.find((each) => each.id === memoryId);
  // Note that the memory is kept as it was first read, since a save is drawn over the list the moment it is sent, and the words it held must not change under the field.
  const [memory, setMemory] = useState(live);

  if (memory === undefined && live !== undefined) setMemory(live);
  const [words, setWords] = useState<string | undefined>(draft);
  // Whether a save is out, or went and the page is leaving.
  const [saving, setSaving] = useState(false);

  // An edit waits on the memories' live read, which the page follows itself, since it may be opened before Memory read them, or on what the phone kept.
  const reading = memoryId !== undefined && rows === undefined;
  // A read that failed before any rows came says so, with Try again, as Memory does, rather than reading forever.
  const failed = reading && held.standing === HELD_STANDING.NEVER_FAILED;

  const gone =
    memoryId !== undefined &&
    rows !== undefined &&
    (memory === undefined || (!saving && live === undefined));

  // Whether a save is out, read at the press itself.
  const out = useRef(false);
  useLiveFollow(workspaceId, (id) => acts[ACT_KIND.MEMORIES_FOLLOW]({ workspaceId: id }));

  const saved = memory?.text ?? "";
  const text = (words ?? saved).trim();
  // Whether the words are still the ones a refused save left, under which its refusal stands until they change.
  const unchanged = draft !== undefined && words === draft;
  const tooLong = text.length > MEMORY_BOUNDS.MAX_CHARS;
  const changed = !reading && !gone && text !== saved.trim();
  // Note that words typed before the memory was deleted still ask before they are left, and that nothing asks while a save is out, since leaving then discards nothing: the save goes on, and a refusal says why in the failure notice.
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
        // Note that a refusal's Try again opens the page again holding the words and why, since the page went back as the save was sent, and a person whose save was refused wants to change it rather than send it again.
        inPlace: (refusal) => {
          notices.say({
            kind: NOTICE_KIND.REFUSED,
            words: refusal,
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

    // Note that the page goes back as the save is sent rather than once it lands, as the panel's declared writes act at once: a correction draws over its memory at once, and a refusal says why in the failure notice.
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
            retry={() => void acts[ACT_KIND.MEMORIES_RETRY]({ workspaceId }).catch(retryLost)}
          />
        ) : reading && held.standing === HELD_STANDING.KEPT ? (
          // Note that an edit waiting on the live read over memories the phone kept offers to read them again, since a refresh that fails leaves the kept memories standing and says nothing, and the edit would otherwise wait on it for good.
          <EmptyState
            title={MEMORY_PAGE_WORDS.READING}
            symbol={MEMORY_SYMBOL}
            action={{
              label: TRY_AGAIN_WORDS,
              onPress: () => void acts[ACT_KIND.MEMORIES_RETRY]({ workspaceId }).catch(retryLost),
            }}
          />
        ) : reading ? (
          <EmptyState title={MEMORY_PAGE_WORDS.READING} symbol={MEMORY_SYMBOL} loading />
        ) : gone ? (
          <EmptyState title={MEMORY_EDITOR_WORDS.GONE} symbol={MEMORY_SYMBOL} />
        ) : (
          <SettingsForm>
            <ListSection
              // Note that the words' length is said over an earlier refusal, since it is what holds Save now.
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
