import type { ReviewThread } from "@repo/features/agent-wire";
import {
  CHANGES_WORDS,
  changesLine,
  fileNotice,
  filterFiles,
  folderAndName,
  gitHubFileDiffLink,
  startsCollapsed,
  treeOrder,
} from "@repo/features/changed-files";
import { iosPullRequestFileRoute, iosPullRequestThreadRoute } from "@repo/features/ios-app-links";
import { GITHUB_PAGE, gitHubPageLink } from "@repo/features/link-grammar";
import {
  BAR_TITLE,
  BUTTON_LOOK,
  ChangedFileRow,
  changesSubtitle,
  DiffView,
  EmptyState,
  footerToneOf,
  GLYPH,
  glyphSymbol,
  LIST_LOOK,
  ListSection,
  RowList,
  Screen,
  StackSubtitle,
  useColors,
  useWindowSizeClass,
  WINDOW_SIZE_CLASS,
} from "@repo/ui-native";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { openInSafari } from "../open-link.js";
import type { PullRequestKey } from "../pull-requests/use-pull-request.js";
import { usePullRequestChanges } from "../pull-requests/use-pull-request-changes.js";
import { usePullRequestThreads } from "../pull-requests/use-pull-request-threads.js";
import { useFileViewed, usePullRequestViewed } from "../pull-requests/use-pull-request-viewed.js";
import { useOnOwnTab } from "../tab-route.js";

function unplaced(threads: readonly ReviewThread[]): readonly ReviewThread[] {
  return threads.map((thread) => ({ ...thread, line: null, startLine: null }));
}

const FILES_WORDS = {
  TITLE: "Files changed",
  FIND: "Find a file",
  NONE_FOUND: "No files match.",
  MORE: "More",
  HIDE_VIEWED: "Hide viewed",
  ALL_VIEWED: "Every file is viewed.",
} as const;

const FILE_WORDS = {
  MORE: "More",
  VIEWED: "Viewed",
  PREVIOUS: "Previous file",
  NEXT: "Next file",
  WRAP: "Wrap lines",
  OPEN_ON_GITHUB: "Open on GitHub",
  NOT_FOUND: "This file isn't in the pull request's changes.",
  FOLDED: "Diff folded",
  FOLDED_WHY: "Deleted, generated, and very large files start folded.",
  SHOW_DIFF: "Show diff",
} as const;

function usePullRequestKey(): PullRequestKey {
  const {
    workspace = "",
    owner = "",
    name = "",
    number = "",
  } = useLocalSearchParams<{ workspace: string; owner: string; name: string; number: string }>();

  return { workspaceId: workspace, repository: `${owner}/${name}`, number: Number(number) };
}

function gitHubAddressOf(key: PullRequestKey, read: string | undefined): string {
  return (
    read ??
    gitHubPageLink({
      kind: GITHUB_PAGE.PULL_REQUEST,
      repository: key.repository,
      number: key.number,
    })
  );
}

function viewedWords(viewed: number): string {
  return viewed === 0 ? "" : ` · ${viewed} viewed`;
}

function tallyOf(files: readonly { readonly additions: number; readonly deletions: number }[]) {
  return {
    files: files.length,
    additions: files.reduce((sum, file) => sum + file.additions, 0),
    deletions: files.reduce((sum, file) => sum + file.deletions, 0),
  };
}

export function PullRequestFilesScreen() {
  const key = usePullRequestKey();
  const router = useRouter();
  const onOwnTab = useOnOwnTab();
  const colors = useColors();
  const regular = useWindowSizeClass() === WINDOW_SIZE_CLASS.REGULAR;
  const changes = usePullRequestChanges(key);
  const viewed = usePullRequestViewed(key);
  const [search, setSearch] = useState("");
  const [hideViewed, setHideViewed] = useState(false);
  const files = changes.files;
  const tally = files === undefined ? undefined : tallyOf(files);

  const viewedCount =
    files === undefined ? 0 : files.filter((file) => viewed.viewed(file.path)).length;

  const bar = (
    <>
      <Stack.Screen
        options={{
          title: FILES_WORDS.TITLE,
          headerTitleStyle: { ...BAR_TITLE.SCREEN, color: colors.TEXT },
        }}
      >
        <Stack.SearchBar
          placeholder={FILES_WORDS.FIND}
          placement="stacked"
          allowToolbarIntegration={false}
          hideWhenScrolling={false}
          hideNavigationBar={false}
          onChangeText={(event) => setSearch(event.nativeEvent.text)}
          onCancelButtonPress={() => setSearch("")}
        />
      </Stack.Screen>
      <StackSubtitle
        words={tally === undefined ? "" : `${changesLine(tally)}${viewedWords(viewedCount)}`}
        inked={
          tally === undefined
            ? undefined
            : [...changesSubtitle(colors, tally), { words: viewedWords(viewedCount) }]
        }
        leading={regular}
      />
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Menu icon={glyphSymbol(GLYPH.MORE)} accessibilityLabel={FILES_WORDS.MORE}>
          <Stack.Toolbar.Label>{FILES_WORDS.MORE}</Stack.Toolbar.Label>
          <Stack.Toolbar.MenuAction isOn={hideViewed} onPress={() => setHideViewed(!hideViewed)}>
            {FILES_WORDS.HIDE_VIEWED}
          </Stack.Toolbar.MenuAction>
        </Stack.Toolbar.Menu>
      </Stack.Toolbar>
    </>
  );

  const searched = files === undefined ? [] : filterFiles(treeOrder(files), search);
  const kept = hideViewed ? searched.filter((file) => !viewed.viewed(file.path)) : searched;

  const refused =
    viewed.note ?? (files !== undefined && changes.failed ? CHANGES_WORDS.FAILED : undefined);

  const footer = refused ?? (changes.truncated ? CHANGES_WORDS.TRUNCATED : undefined);

  const byPath = new Map(kept.map((file) => [file.path, file]));

  const empty =
    files === undefined ? (
      changes.failed ? (
        <EmptyState
          title={CHANGES_WORDS.FAILED}
          symbol={GLYPH.FAILED}
          readFailed
          retry={() => void changes.refresh()}
        />
      ) : (
        <EmptyState title={CHANGES_WORDS.READING} symbol={GLYPH.CHANGES} loading />
      )
    ) : files.length === 0 ? (
      <EmptyState title={CHANGES_WORDS.EMPTY} symbol={GLYPH.CHANGES} />
    ) : kept.length === 0 && searched.length > 0 ? (
      <EmptyState title={FILES_WORDS.ALL_VIEWED} symbol={GLYPH.CHECK} />
    ) : kept.length === 0 ? (
      <EmptyState title={FILES_WORDS.NONE_FOUND} symbol={GLYPH.SEARCH} />
    ) : undefined;

  return (
    <>
      {bar}
      <Screen>
        <RowList
          look={LIST_LOOK.PLAIN}
          searchStands
          searched={search}
          empty={empty}
          onRefresh={async () => {
            viewed.refresh();
            await changes.refresh();
          }}
          onSelect={(path) => {
            if (byPath.has(path)) router.push(onOwnTab(iosPullRequestFileRoute(key, path)));
          }}
        >
          <ListSection footer={footer} footerTone={footerToneOf(refused)}>
            {kept.map((file) => (
              <ChangedFileRow key={file.path} file={file} viewed={viewed.viewed(file.path)} />
            ))}
          </ListSection>
        </RowList>
      </Screen>
    </>
  );
}

export function PullRequestFileScreen() {
  const key = usePullRequestKey();
  const { path = "" } = useLocalSearchParams<{ path: string }>();
  const router = useRouter();
  const colors = useColors();
  const regular = useWindowSizeClass() === WINDOW_SIZE_CLASS.REGULAR;
  const changes = usePullRequestChanges(key);
  const viewed = useFileViewed(key, path);
  const live = usePullRequestThreads(key);
  const onOwnTab = useOnOwnTab();
  const [wrap, setWrap] = useState(true);
  const [unfolded, setUnfolded] = useState<ReadonlySet<string>>(new Set());
  const ordered = changes.files === undefined ? [] : treeOrder(changes.files);
  const at = ordered.findIndex((file) => file.path === path);
  const file = ordered[at];
  const { folder, name } = folderAndName(path);
  const url = gitHubAddressOf(key, changes.url);
  const openOnGitHub = () => void gitHubFileDiffLink(url, path).then(openInSafari);

  const stepTo = (next: string | undefined) => {
    if (next !== undefined) router.setParams({ path: next });
  };

  const bar = (
    <>
      <Stack.Screen
        options={{ title: name, headerTitleStyle: { ...BAR_TITLE.SCREEN, color: colors.TEXT } }}
      />
      <StackSubtitle words={folder} leading={regular} />
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button
          accessibilityLabel={FILE_WORDS.PREVIOUS}
          disabled={at <= 0}
          icon={glyphSymbol(GLYPH.PREVIOUS_ITEM)}
          onPress={() => stepTo(ordered[at - 1]?.path)}
        >
          {FILE_WORDS.PREVIOUS}
        </Stack.Toolbar.Button>
        <Stack.Toolbar.Button
          accessibilityLabel={FILE_WORDS.NEXT}
          disabled={at === -1 || at >= ordered.length - 1}
          icon={glyphSymbol(GLYPH.NEXT_ITEM)}
          onPress={() => stepTo(ordered[at + 1]?.path)}
        >
          {FILE_WORDS.NEXT}
        </Stack.Toolbar.Button>
        <Stack.Toolbar.Menu icon={glyphSymbol(GLYPH.MORE)} accessibilityLabel={FILE_WORDS.MORE}>
          <Stack.Toolbar.Label>{FILE_WORDS.MORE}</Stack.Toolbar.Label>
          <Stack.Toolbar.MenuAction
            isOn={viewed.viewed}
            disabled={viewed.toggle === undefined || file === undefined}
            onPress={() => viewed.toggle?.()}
          >
            {FILE_WORDS.VIEWED}
          </Stack.Toolbar.MenuAction>
          <Stack.Toolbar.MenuAction isOn={wrap} onPress={() => setWrap(!wrap)}>
            {FILE_WORDS.WRAP}
          </Stack.Toolbar.MenuAction>
          <Stack.Toolbar.MenuAction
            icon={glyphSymbol(GLYPH.OPEN_EXTERNALLY)}
            onPress={openOnGitHub}
          >
            {FILE_WORDS.OPEN_ON_GITHUB}
          </Stack.Toolbar.MenuAction>
        </Stack.Toolbar.Menu>
      </Stack.Toolbar>
    </>
  );

  const current =
    live.headSha === undefined || changes.headSha === undefined || live.headSha === changes.headSha;

  const placed = live.answered && live.headSha !== undefined && live.headSha === changes.headSha;

  const threads = useMemo(
    () => (placed ? live.threads : unplaced(live.threads)),
    [placed, live.threads],
  );

  useEffect(() => {
    if (!current) void changes.refresh();
  }, [current, live.headSha]);

  const notice = file === undefined ? undefined : fileNotice(file);
  const folded = file !== undefined && startsCollapsed(file) && !unfolded.has(file.path);

  if (file !== undefined && notice === undefined && !folded && file.patch !== null) {
    return (
      <>
        {bar}
        <DiffView
          patch={file.patch}
          path={file.path}
          wrap={wrap}
          unreadable={
            <Screen>
              <EmptyState
                title={CHANGES_WORDS.UNREADABLE}
                symbol={GLYPH.FILE}
                action={{
                  label: FILE_WORDS.OPEN_ON_GITHUB,
                  onPress: openOnGitHub,
                  look: BUTTON_LOOK.BORDERED,
                }}
              />
            </Screen>
          }
          threads={threads}
          onThreadPress={(thread) => {
            const first = thread.comments[0]?.url;

            if (thread.id !== undefined)
              router.push(onOwnTab(iosPullRequestThreadRoute(key, thread.id)));
            else if (first !== undefined) openInSafari(first);
          }}
          testID="pull-request-diff"
        />
      </>
    );
  }

  const state =
    changes.files === undefined ? (
      changes.failed ? (
        <EmptyState
          title={CHANGES_WORDS.FAILED}
          symbol={GLYPH.FAILED}
          retry={() => void changes.refresh()}
        />
      ) : (
        <EmptyState title={CHANGES_WORDS.READING} symbol={GLYPH.CHANGES} loading />
      )
    ) : file === undefined ? (
      <EmptyState title={FILE_WORDS.NOT_FOUND} symbol={GLYPH.CHANGES} />
    ) : notice !== undefined ? (
      <EmptyState
        title={notice}
        symbol={GLYPH.FILE}
        action={{
          label: FILE_WORDS.OPEN_ON_GITHUB,
          onPress: openOnGitHub,
          look: BUTTON_LOOK.BORDERED,
        }}
      />
    ) : (
      <EmptyState
        title={FILE_WORDS.FOLDED}
        description={FILE_WORDS.FOLDED_WHY}
        symbol={GLYPH.CHANGES}
        action={{
          label: FILE_WORDS.SHOW_DIFF,
          onPress: () => setUnfolded(new Set([...unfolded, file.path])),
          look: BUTTON_LOOK.BORDERED,
        }}
      />
    );

  return (
    <>
      {bar}
      <Screen>{state}</Screen>
    </>
  );
}
