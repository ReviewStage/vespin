import { signedInAccountId } from "@repo/credentials/snapshot";
import {
  memoriesListed,
  memoryKeeper,
  memorySavedLine,
  memorySourceDoor,
  memoryUseLine,
} from "@repo/features/memory-list-model";
import {
  ADD_MEMORY,
  forgetQuestion,
  MEMORY_ACT,
  MEMORY_GROUP,
  MEMORY_KEEPER_FIELD,
  MEMORY_PAGE_WORDS,
  MEMORY_PINNED_CAPTION,
  MEMORY_PINS_FULL,
  MEMORY_RECALLS_WORDS,
  MEMORY_SAVE_FAILED,
  MEMORY_SCOPE,
  memorySaveRefusal,
} from "@repo/features/memory-settings-words";
import { MEMORY_BOUNDS, type MemorySummary } from "@repo/features/memory-wire";
import { PEOPLE_FILTER_WORDS, peopleCounted } from "@repo/features/people-filter-model";
import { searchTokens } from "@repo/features/search-tokens";
import type { Workspace } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import {
  selectAccount,
  selectWorkspaceMemories,
  selectWorkspaces,
} from "@repo/host/app-state-reads";
import {
  type BarMenu,
  BUZZ,
  buzz,
  ConfirmAsk,
  EmptyState,
  GLYPH,
  glyphSymbol,
  ListSection,
  NoteRow,
  SCREEN_GROUND,
  Screen,
  SettingsForm,
  useColors,
  useMinute,
} from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { setStringAsync } from "expo-clipboard";
import { Stack, useRouter } from "expo-router";
import { useMemo, useState } from "react";
import { useChosenWorkspace } from "../../../chosen-workspace.js";
import { appStateQuery } from "../../../host/app-state-query.js";
import { useHostActs } from "../../../host/host-provider.js";
import { useLiveFollow } from "../../../host/live-follow.js";
import { logRefused } from "../../../log-refused.js";
import { useHeldMembers } from "../../../member-pictures.js";
import { LINK_OPENS, useOpenLink } from "../../../open-link.js";
import { SETTINGS_ROUTE } from "../../../settings-button.js";
import { stackBarMenu } from "../../../stack-bar-menu.js";
import { useWrite } from "../../../use-write.js";

export { ScreenBoundary as ErrorBoundary } from "../../../screen-boundary.js";

const MEMORY_SYMBOL = GLYPH.MEMORY;

const CLEAR_FILTER = "Clear filter";

const NOBODY_KEPT: ReadonlySet<string> = new Set();

const NO_MEMORIES: readonly MemorySummary[] = [];

function copyMemory(memory: MemorySummary) {
  setStringAsync(memory.text).then(
    () => buzz(BUZZ.LIGHT),
    (cause: unknown) => console.error("The memory was not copied.", cause),
  );
}

export default function MemoryScreen() {
  const { data: workspaces = [] } = useQuery({ ...appStateQuery, select: selectWorkspaces });
  const { chosen } = useChosenWorkspace(workspaces);

  if (chosen === undefined) return null;

  return <MemoryPage key={chosen.id} workspace={chosen} />;
}

function MemoryPage({ workspace }: { readonly workspace: Workspace }) {
  const colors = useColors();
  const router = useRouter();
  const acts = useHostActs();
  const write = useWrite();
  const workspaceId = workspace.id;
  const [query, setQuery] = useState("");
  const [kept, setKept] = useState(NOBODY_KEPT);
  const [asked, setAsked] = useState<MemorySummary | undefined>(undefined);
  useLiveFollow(workspaceId, (id) => acts[ACT_KIND.MEMORIES_FOLLOW]({ workspaceId: id }));

  const { data: held } = useQuery({
    ...appStateQuery,
    select: useMemo(() => selectWorkspaceMemories(workspaceId), [workspaceId]),
  });

  const { data: account } = useQuery({ ...appStateQuery, select: selectAccount });
  const { members, former } = useHeldMembers(workspaceId);
  const openLink = useOpenLink(workspaceId, LINK_OPENS.OUT_OF_SHEET);
  const readerId = account === undefined ? undefined : signedInAccountId(account);
  const memories = held?.rows;
  const found = searchTokens(query);
  const now = useMinute();

  const people = { readerId, members, former };
  const rows = memories ?? NO_MEMORIES;
  const { pinned, other } = memoriesListed(rows, people, found, kept);

  const pinsFull =
    rows.filter((memory) => memory.pinned === true).length >= MEMORY_BOUNDS.MAX_PINNED;

  const clearFilter = () => setKept(NOBODY_KEPT);

  const toggleKeeper = (key: string) =>
    setKept((was) => {
      const next = new Set(was);

      if (!next.delete(key)) next.add(key);

      return next;
    });

  const question = forgetQuestion(1, 0);

  const forget = (memory: MemorySummary) =>
    void write(() => acts[ACT_KIND.MEMORIES_FORGET]({ workspaceId, id: memory.id }), {
      refused: (answer) => ("failure" in answer ? MEMORY_PAGE_WORDS.FORGET_FAILED : undefined),
      retry: true,
    });

  const pin = (memory: MemorySummary) =>
    void write(
      () =>
        acts[ACT_KIND.MEMORIES_SAVE]({
          workspaceId,
          text: memory.text,
          replaces: memory.id,
          pinned: memory.pinned !== true,
        }),
      {
        refused: (answer) => memorySaveRefusal(answer, true),
        unanswered: MEMORY_SAVE_FAILED,
        retry: true,
      },
    );

  const memoryRow = (memory: MemorySummary) => {
    const isPinned = memory.pinned === true;
    const source = memorySourceDoor(memory, workspace.slug ?? workspaceId);

    return (
      <NoteRow
        key={memory.id}
        words={memory.text}
        line={[
          memorySavedLine(memory, memoryKeeper(memory, people), now),
          memoryUseLine(memory, now),
        ].join("\n")}
        edit={
          memory.forgettable
            ? {
                label: MEMORY_ACT.EDIT,
                onPress: () =>
                  router.push({
                    pathname: SETTINGS_ROUTE.MEMORY_EDIT,
                    params: { memory: memory.id },
                  }),
              }
            : undefined
        }
        acts={[
          {
            label: isPinned ? MEMORY_ACT.UNPIN : MEMORY_ACT.PIN,
            symbol: isPinned ? GLYPH.UNPIN : GLYPH.PIN,
            disabled: !isPinned && pinsFull,
            detail: !isPinned && pinsFull ? MEMORY_PINS_FULL : undefined,
            onPress: () => pin(memory),
          },
          { label: MEMORY_ACT.COPY, symbol: GLYPH.COPY, onPress: () => copyMemory(memory) },
          ...(source === undefined
            ? []
            : [
                {
                  label: source.label,
                  symbol: memory.source === null ? GLYPH.AGENT : GLYPH.TASK,
                  onPress: () => openLink(source.address),
                },
              ]),
        ]}
        remove={
          memory.forgettable
            ? { label: MEMORY_ACT.FORGET, onPress: () => setAsked(memory) }
            : undefined
        }
      />
    );
  };

  const body =
    memories === undefined ? (
      held?.failed === true ? (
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
      ) : (
        <EmptyState title={MEMORY_PAGE_WORDS.READING} symbol={MEMORY_SYMBOL} loading />
      )
    ) : memories.length === 0 ? (
      <EmptyState title={MEMORY_PAGE_WORDS.EMPTY} symbol={MEMORY_SYMBOL} />
    ) : pinned.length + other.length === 0 ? (
      <EmptyState
        title={MEMORY_PAGE_WORDS.NO_MATCH}
        symbol={GLYPH.SEARCH}
        action={kept.size === 0 ? undefined : { label: CLEAR_FILTER, onPress: clearFilter }}
      />
    ) : (
      <SettingsForm privateContent>
        {pinned.length === 0 ? null : (
          <ListSection
            title={MEMORY_GROUP.PINNED}
            footer={MEMORY_PINNED_CAPTION[MEMORY_SCOPE.WORKSPACE]}
          >
            {pinned.map(memoryRow)}
          </ListSection>
        )}
        {other.length === 0 ? null : (
          <ListSection
            title={pinned.length === 0 ? undefined : MEMORY_GROUP.OTHER}
            footer={MEMORY_RECALLS_WORDS}
          >
            {other.map(memoryRow)}
          </ListSection>
        )}
      </SettingsForm>
    );

  const filterMenu: BarMenu = {
    label: PEOPLE_FILTER_WORDS.FILTER,
    symbol: GLYPH.FILTER,
    disabled: rows.length === 0,
    choices: [],
    actions: [],
    groups: [
      {
        title: MEMORY_KEEPER_FIELD,
        choices: peopleCounted(rows.map((memory) => memoryKeeper(memory, people))).map(
          ({ key, label, count }) => ({
            label,
            detail: String(count),
            on: kept.has(key),
            onPress: () => toggleKeeper(key),
          }),
        ),
        items: [],
      },
      {
        items:
          kept.size === 0
            ? []
            : [{ label: CLEAR_FILTER, symbol: GLYPH.RESTORE, onPress: clearFilter }],
      },
    ],
  };

  return (
    <>
      <Stack.Screen>
        <Stack.SearchBar
          placeholder={MEMORY_PAGE_WORDS.SEARCH}
          onChangeText={(event) => setQuery(event.nativeEvent.text)}
          onCancelButtonPress={() => setQuery("")}
        />
      </Stack.Screen>
      <Stack.Toolbar placement="right">
        {stackBarMenu(filterMenu, undefined, kept.size === 0 ? colors.TEXT : colors.ACCENT)}
        <Stack.Toolbar.Button
          icon={glyphSymbol(GLYPH.ADD)}
          tintColor={colors.TEXT}
          accessibilityLabel={ADD_MEMORY}
          disabled={memories === undefined}
          onPress={() => router.push(SETTINGS_ROUTE.MEMORY_EDIT)}
        >
          {ADD_MEMORY}
        </Stack.Toolbar.Button>
      </Stack.Toolbar>
      <Screen ground={SCREEN_GROUND.GROUPED}>{body}</Screen>
      <ConfirmAsk
        title={question.title}
        message={question.body}
        act={question.verb}
        destructive
        presented={asked !== undefined}
        onDismiss={() => setAsked(undefined)}
        onAct={() => {
          if (asked === undefined) return;
          const memory = asked;
          setAsked(undefined);
          forget(memory);
        }}
      />
    </>
  );
}
