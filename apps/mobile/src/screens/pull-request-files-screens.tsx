import {
  type AgentChangedFile,
  DIFF_SIDE,
  type DiffSide,
  type ReviewThread,
} from "@repo/features/agent-wire";
import {
  CHANGES_WORDS,
  changesLine,
  changesTally,
  filterFiles,
  folderAndName,
  gitHubFileDiffLink,
  treeOrder,
} from "@repo/features/changed-files";
import {
  iosPullRequestFileRoute,
  iosPullRequestLineCommentRoute,
  iosPullRequestThreadRoute,
} from "@repo/features/ios-app-links";
import { GITHUB_PAGE, gitHubPageLink } from "@repo/features/link-grammar";
import {
  PULL_REQUEST_ACTION,
  REVIEW_COMMENT_MODE,
  REVIEW_COMMENT_SIDE,
  type ReviewCommentMode,
} from "@repo/features/pull-request-write-wire";
import { otherRepositoryPullRequests } from "@repo/features/task-agents-model";
import {
  BAR_TITLE,
  ChangedFileRow,
  Composer,
  changesSubtitle,
  DiffView,
  diffLineText,
  EmptyState,
  footerToneOf,
  GLYPH,
  GlassDock,
  glyphSymbol,
  LIST_LOOK,
  ListSection,
  MENU_CHIP_LOOK,
  MenuChip,
  RowList,
  Screen,
  ScriptRow,
  StackSubtitle,
  useColors,
  useWindowSizeClass,
  WINDOW_SIZE_CLASS,
  WriteNoteRow,
  wordsHandedBack,
} from "@repo/ui-native";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { openInSafari } from "../open-link.js";
import { type PullRequestKey, usePullRequestWrites } from "../pull-requests/use-pull-request.js";
import { usePullRequestChanges } from "../pull-requests/use-pull-request-changes.js";
import { usePullRequestThreads } from "../pull-requests/use-pull-request-threads.js";
import { useFileViewed, usePullRequestViewed } from "../pull-requests/use-pull-request-viewed.js";
import { useOnOwnTab } from "../tab-route.js";
import { useAgentPullRequestLines } from "../tasks/task-windows.js";
import { useListedPullRequestOpener } from "../tasks/use-origin-trail.js";
import {
  ChangedFileBar,
  ChangedFileState,
  ChangedFileUnreadable,
  useChangedFile,
} from "./changed-file-screen.js";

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

const FILE_NOT_FOUND = "This file isn't in the pull request's changes.";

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

function sectionWords({
  files,
  searched,
  kept,
  truncated,
}: {
  readonly files: readonly AgentChangedFile[] | undefined;
  readonly searched: readonly AgentChangedFile[];
  readonly kept: readonly AgentChangedFile[];
  readonly truncated: boolean;
}): string | undefined {
  if (files === undefined) return CHANGES_WORDS.READING;

  if (files.length === 0) return CHANGES_WORDS.EMPTY;

  if (searched.length === 0) return FILES_WORDS.NONE_FOUND;

  if (kept.length === 0) return FILES_WORDS.ALL_VIEWED;

  return truncated ? CHANGES_WORDS.TRUNCATED : undefined;
}

function OtherRepositoryFiles({
  pullRequest: key,
  search,
  hideViewed,
}: {
  readonly pullRequest: PullRequestKey;
  readonly search: string;
  readonly hideViewed: boolean;
}) {
  const [shut, setShut] = useState(true);
  const folded = shut && search === "";
  const changes = usePullRequestChanges(key, !folded);
  const viewed = usePullRequestViewed(key, !folded);
  const { files, truncated } = changes;
  const searched = filterFiles(treeOrder(files ?? []), search);
  const kept = hideViewed ? searched.filter((file) => !viewed.viewed(file.path)) : searched;

  const refused = viewed.note ?? (changes.failed ? CHANGES_WORDS.FAILED : undefined);

  return (
    <ListSection
      title={key.repository}
      foldable
      folded={folded}
      onFold={setShut}
      footer={folded ? undefined : (refused ?? sectionWords({ files, searched, kept, truncated }))}
      footerTone={footerToneOf(refused)}
    >
      {kept.map((file) => {
        const route = iosPullRequestFileRoute(key, file.path);

        return (
          <ChangedFileRow key={route} id={route} file={file} viewed={viewed.viewed(file.path)} />
        );
      })}
    </ListSection>
  );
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
  const agentId = useListedPullRequestOpener(key.repository, key.number, true);
  const lines = useAgentPullRequestLines(agentId);
  const others = otherRepositoryPullRequests(lines, key.repository);
  const grouped = others.length > 0;
  const files = changes.files;
  const tally = files === undefined ? undefined : changesTally(files);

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
    viewed.note ??
    ((files !== undefined || grouped) && changes.failed ? CHANGES_WORDS.FAILED : undefined);

  const { truncated } = changes;

  const words = grouped
    ? sectionWords({ files, searched, kept, truncated })
    : truncated
      ? CHANGES_WORDS.TRUNCATED
      : undefined;

  const footer = refused ?? words;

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
          barStands
          searched={search}
          empty={grouped ? undefined : empty}
          onRefresh={async () => {
            viewed.refresh();
            await changes.refresh();
          }}
          onSelect={(route) => router.push(onOwnTab(route))}
        >
          <ListSection
            key={key.repository}
            title={grouped ? key.repository : undefined}
            foldable={grouped}
            footer={footer}
            footerTone={footerToneOf(refused)}
          >
            {kept.map((file) => {
              const route = iosPullRequestFileRoute(key, file.path);

              return (
                <ChangedFileRow
                  key={route}
                  id={route}
                  file={file}
                  viewed={viewed.viewed(file.path)}
                />
              );
            })}
          </ListSection>
          {others.map(({ address }) => (
            <OtherRepositoryFiles
              key={address.repository}
              pullRequest={{ workspaceId: key.workspaceId, ...address }}
              search={search}
              hideViewed={hideViewed}
            />
          ))}
        </RowList>
      </Screen>
    </>
  );
}

export function PullRequestFileScreen() {
  const key = usePullRequestKey();
  const { path = "" } = useLocalSearchParams<{ path: string }>();
  const router = useRouter();
  const changes = usePullRequestChanges(key);
  const viewed = useFileViewed(key, path);
  const live = usePullRequestThreads(key);
  const onOwnTab = useOnOwnTab();
  const view = useChangedFile(changes.files, path);
  const url = gitHubAddressOf(key, changes.url);
  const openOnGitHub = () => openInSafari(gitHubFileDiffLink(url, path));

  const bar = (
    <ChangedFileBar
      view={view}
      viewed={{
        on: viewed.viewed,
        disabled: viewed.toggle === undefined || view.file === undefined,
        toggle: () => viewed.toggle?.(),
      }}
      onOpenOnGitHub={openOnGitHub}
    />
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

  const file = view.file;

  if (file !== undefined && view.patch !== undefined) {
    return (
      <>
        {bar}
        <DiffView
          patch={view.patch}
          path={file.path}
          wrap={view.wrap}
          unreadable={
            <Screen>
              <ChangedFileUnreadable onOpenOnGitHub={openOnGitHub} />
            </Screen>
          }
          split={view.split}
          threads={threads}
          onThreadPress={(thread) => {
            const first = thread.comments[0]?.url;

            if (thread.id !== undefined)
              router.push(onOwnTab(iosPullRequestThreadRoute(key, thread.id)));
            else if (first !== undefined) openInSafari(first);
          }}
          onLineComment={(target) =>
            router.push(
              onOwnTab(
                iosPullRequestLineCommentRoute(key, {
                  path: file.path,
                  ...target,
                  head: changes.headSha,
                }),
              ),
            )
          }
          testID="pull-request-diff"
        />
      </>
    );
  }

  const unread =
    changes.files !== undefined ? undefined : changes.failed ? (
      <EmptyState
        title={CHANGES_WORDS.FAILED}
        symbol={GLYPH.FAILED}
        retry={() => void changes.refresh()}
      />
    ) : (
      <EmptyState title={CHANGES_WORDS.READING} symbol={GLYPH.CHANGES} loading />
    );

  return (
    <>
      {bar}
      <Screen>
        <ChangedFileState
          view={view}
          unread={unread}
          notFound={FILE_NOT_FOUND}
          onOpenOnGitHub={openOnGitHub}
        />
      </Screen>
    </>
  );
}

const COMMENT_WORDS = {
  PLACEHOLDER: "Leave a comment",
  line: (line: number) => `Comment on line ${line}`,
  where: (name: string, line: number) => `${name} · line ${line}`,
  SENDS_AS: "Sends as",
  NO_LINE: "This line isn't in the file's diff anymore.",
  MOVED: "The pull request changed since you picked this line. Go back and pick it again.",
} as const;

const MODE_WORDS = {
  [REVIEW_COMMENT_MODE.REVIEW]: "Add to review",
  [REVIEW_COMMENT_MODE.SINGLE]: "Comment now",
} as const satisfies Record<ReviewCommentMode, string>;

const COMMENT_SIDE_OF = {
  [DIFF_SIDE.LEFT]: REVIEW_COMMENT_SIDE.LEFT,
  [DIFF_SIDE.RIGHT]: REVIEW_COMMENT_SIDE.RIGHT,
} as const satisfies Record<DiffSide, string>;

export function PullRequestLineCommentScreen() {
  const key = usePullRequestKey();

  const {
    path = "",
    line = "",
    side = "",
    head = "",
  } = useLocalSearchParams<{ path: string; line: string; side: string; head: string }>();

  const router = useRouter();
  const colors = useColors();
  const regular = useWindowSizeClass() === WINDOW_SIZE_CLASS.REGULAR;
  const changes = usePullRequestChanges(key);
  const writes = usePullRequestWrites(key);
  const [words, setWords] = useState("");
  const [mode, setMode] = useState<ReviewCommentMode>(REVIEW_COMMENT_MODE.REVIEW);
  const lineNumber = Number(line);
  const diffSide = side === DIFF_SIDE.LEFT ? DIFF_SIDE.LEFT : DIFF_SIDE.RIGHT;
  const file = changes.files?.find((each) => each.path === path);
  const patch = file?.patch ?? null;
  const quoted = patch === null ? undefined : diffLineText(patch, lineNumber, diffSide);
  const { name } = folderAndName(path);
  const headSha = head === "" ? changes.headSha : head;
  const matched = headSha !== undefined && changes.headSha === headSha;
  const moved = !matched && changes.files !== undefined;

  const send = (typed: string) => {
    const body = typed.trim();

    if (headSha === undefined || !matched || body === "" || writes.pending !== undefined)
      return false;

    void writes
      .write({
        action: PULL_REQUEST_ACTION.ADD_REVIEW_COMMENT,
        mode,
        path,
        line: lineNumber,
        side: COMMENT_SIDE_OF[diffSide],
        body,
        headSha,
      })
      .then((went) => {
        if (went) router.back();
        else setWords((now) => wordsHandedBack(typed, now));
      });

    return true;
  };

  const modeChip = (
    <MenuChip
      look={MENU_CHIP_LOOK.COMPOSER}
      label={MODE_WORDS[mode]}
      menu={{
        groups: [
          {
            title: COMMENT_WORDS.SENDS_AS,
            choices: [REVIEW_COMMENT_MODE.REVIEW, REVIEW_COMMENT_MODE.SINGLE].map((each) => ({
              label: MODE_WORDS[each],
              on: each === mode,
              onPress: () => setMode(each),
            })),
          },
        ],
      }}
    />
  );

  const quote = moved ? (
    <EmptyState title={COMMENT_WORDS.MOVED} symbol={GLYPH.CHANGES} />
  ) : quoted !== undefined ? (
    <ScriptRow name={COMMENT_WORDS.where(name, lineNumber)} script={quoted} />
  ) : changes.files === undefined ? (
    <EmptyState title={CHANGES_WORDS.READING} symbol={GLYPH.CHANGES} loading />
  ) : (
    <EmptyState title={COMMENT_WORDS.NO_LINE} symbol={GLYPH.CHANGES} />
  );

  return (
    <>
      <Stack.Screen
        options={{
          title: COMMENT_WORDS.line(lineNumber),
          headerTitleStyle: { ...BAR_TITLE.SCREEN, color: colors.TEXT },
        }}
      />
      <StackSubtitle words={name} leading={regular} />
      <GlassDock
        bar={
          <Composer
            placeholder={COMMENT_WORDS.PLACEHOLDER}
            autoFocus
            words={words}
            onWords={setWords}
            sendable={
              words.trim() !== "" && quoted !== undefined && matched && writes.pending === undefined
            }
            onSend={send}
            trailing={modeChip}
          />
        }
      >
        <Screen>
          <RowList look={LIST_LOOK.PLAIN}>
            <ListSection>
              {writes.note === undefined ? null : (
                <WriteNoteRow words={writes.note.words} said={writes.note.said} />
              )}
              {quote}
            </ListSection>
          </RowList>
        </Screen>
      </GlassDock>
    </>
  );
}
