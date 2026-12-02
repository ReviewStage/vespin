import { DIFF_SIDE, type DiffSide, type ReviewThread } from "@repo/features/agent-wire";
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
import {
  BAR_TITLE,
  BUTTON_LOOK,
  ChangedFileRow,
  changesSubtitle,
  Composer,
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

/** What a new comment's screen says, in the panel's words where it has them. */
const COMMENT_WORDS = {
  PLACEHOLDER: "Leave a comment",
  line: (line: number) => `Comment on line ${line}`,
  where: (name: string, line: number) => `${name} · line ${line}`,
  SENDS_AS: "Sends as",
  NO_LINE: "This line isn't in the file's diff anymore.",
  MOVED: "The pull request changed since you picked this line. Go back and pick it again.",
} as const;

/** What each way of sending a comment is called, as its capsule says it: added to the member's pending review, as GitHub's Start a review, or sent at once. */
const MODE_WORDS = {
  [REVIEW_COMMENT_MODE.REVIEW]: "Add to review",
  [REVIEW_COMMENT_MODE.SINGLE]: "Comment now",
} as const satisfies Record<ReviewCommentMode, string>;

/** The side a comment is written on, as GitHub takes it, for the side a diff's line counts on. */
const COMMENT_SIDE_OF = {
  [DIFF_SIDE.LEFT]: REVIEW_COMMENT_SIDE.LEFT,
  [DIFF_SIDE.RIGHT]: REVIEW_COMMENT_SIDE.RIGHT,
} as const satisfies Record<DiffSide, string>;

/**
 * A new review comment on one line of a pull request's file, named by the
 * file's path, the line, and the side it counts on in the route's query,
 * opened from the line's long press in its diff: the line quoted in the
 * monospaced face under the file's name, and the comment field docked under
 * it, taking the keyboard as it opens. Its capsule says how Send sends it,
 * Add to review by default, as Dean picked, which adds it to the member's
 * pending review on GitHub, or Comment now, which posts it alone. A comment
 * GitHub took closes the screen, the conversation read again behind it; one
 * it would not take says why above the line and keeps the words.
 */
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
  // Note that the comment is written at the head its line was picked at, and a push since leaves it unsent, because the same number may name other code by then.
  const headSha = head === "" ? changes.headSha : head;
  const moved = head !== "" && changes.headSha !== undefined && changes.headSha !== head;

  // Note that Send hands the words it took out of the field, and they go back in it where GitHub refused them, as a thread's reply does.
  const send = (typed: string) => {
    const body = typed.trim();

    if (headSha === undefined || moved || body === "" || writes.pending !== undefined) return false;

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
              words.trim() !== "" &&
              quoted !== undefined &&
              !moved &&
              headSha !== undefined &&
              writes.pending === undefined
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
