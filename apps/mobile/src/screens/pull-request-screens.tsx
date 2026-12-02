// pull-request-screens.tsx -- one pull request on its own screen, by its workspace, its repository, and its number, whoever opened it: where it stands, its checks, reviewers and conversation held live, a row each pushing its checks and the files it changes, its conversation inline under them, its merge or Remove from queue under its heading in every window, as the panel's head stands it, its title edited from a tap on it, on its state chip the changes to where it stands (Ready for review, Convert to draft, Close, Reopen), and in the bar's ⋯ Copy GitHub link and Open on GitHub, as the panel's are.

import {
  type AgentOverviewPullRequest,
  type CheckSummary,
  PULL_REQUEST_STATE,
  type PullRequestCheck,
  type PullRequestStackEntry,
  type ReviewThread,
} from "@repo/features/agent-wire";
import { PRODUCT_SURFACE } from "@repo/features/analytics";
import { filesWords } from "@repo/features/changed-files";
import {
  iosAgentPullRequestOf,
  iosPullRequestChaptersRoute,
  iosPullRequestChecksRoute,
  iosPullRequestCommentRoute,
  iosPullRequestFilesRoute,
  iosPullRequestThreadRoute,
  iosRepositoryPullRequestRoute,
} from "@repo/features/ios-app-links";
import { pullRequestActivity } from "@repo/features/ios-system-activity";
import {
  GITHUB_PAGE,
  gitHubPageLink,
  pullRequestAddressOf,
  samePullRequest,
} from "@repo/features/link-grammar";
import { formatCount } from "@repo/features/number-format";
import { PENDING_WORD, pendingStarts, withPendingReplies } from "@repo/features/pending-review";
import { type Chapter, chapterPaths, chapterViewed } from "@repo/features/pull-request-chapters";
import {
  CHAPTERS_SHOWN,
  CHAPTERS_WORDS,
  type ChaptersShown,
  chaptersShown,
} from "@repo/features/pull-request-chapters-shown";
import {
  CHECK_SUMMARY_WORDS,
  CLOSE_WORDS,
  checksCountOf,
  checksSummaryOf,
  conversationCount,
  DISCARD_REVIEW_WORDS,
  descriptionFolds,
  isLivePullRequest,
  isMergeWrite,
  isStateAction,
  MERGE_ACTION,
  MERGE_BUSY_WORDS,
  MERGE_METHOD_WORDS,
  MERGE_PRESS_WORDS,
  MERGE_WORDS,
  type MergeAction,
  mergeActionFor,
  mergeSentence,
  PULL_REQUEST_READ_WORDS,
  PULL_REQUEST_STATE_ACTION_WORDS,
  PULL_REQUEST_STATE_LABEL,
  PULL_REQUEST_TITLE_WORDS,
  type PullRequestStateAction,
  pendingCommentsWords,
  pullRequestStateActions,
  QUEUE_WARNING,
  QUEUED_LABEL,
  queuedLabel,
  REVIEW_EVENT_WORDS,
  REVIEW_PICKER_WORDS,
  REVIEW_SUBMIT_WORDS,
  REVIEW_WORDS,
  reviewersOf,
  reviewSubmitLead,
  STACK_WORDS,
  stackPlaceOf,
  THREAD_ACT_WORDS,
  threadLineSpan,
  threadStateWords,
  unresolvedThreadCount,
  unresolvedWords,
} from "@repo/features/pull-request-model";
import {
  type MergeMethod,
  PULL_REQUEST_ACTION,
  PULL_REQUEST_WRITE_BOUNDS,
  type PullRequestActionRequest,
  REVIEW_EVENT,
  REVIEWER_KIND,
} from "@repo/features/pull-request-write-wire";
import { agentMarkedPullRequest } from "@repo/features/task-agents-model";
import { SHOW_LESS_WORDS, SHOW_MORE_WORDS } from "@repo/features/words";
import type { AppStateSnapshot } from "@repo/host/app-state";
import {
  HELD_STANDING,
  type HeldStanding,
  heldValue,
  taskListStanding,
} from "@repo/host/held-read";
import {
  askForName,
  BAR_PRESS_LOOK,
  BAR_TITLE,
  BUZZ,
  barPress,
  buzz,
  CHECK_SUMMARY_LOOK,
  ConfirmAsk,
  ConversationEntryRow,
  ConversationSkeleton,
  EmptyState,
  type FieldAct,
  type FieldMenu,
  GLYPH,
  type Glyph,
  githubFace,
  type HeadPicker,
  type HeadStack,
  LIST_LOOK,
  LinkRow,
  ListSection,
  MarkRow,
  MergeActRow,
  markdownShows,
  NOTICE_KIND,
  PATH_PART,
  PullRequestHead,
  PullRequestHeadSkeleton,
  REVIEW_LOOK,
  ReviewSheet,
  ROW_ACTION_TONE,
  type RowAction,
  type RowCount,
  RowList,
  Screen,
  STATUS_TONE,
  StackBarMenu,
  ThreadRow,
  useColors,
  useFailureNotices,
  useMinute,
  WORDS_EDGE,
  WordsRow,
  WriteNoteRow,
} from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { setStringAsync } from "expo-clipboard";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { type ReactNode, useEffect, useState } from "react";
import { useFollowedAgent, useShownAgentRead } from "../agents/use-agent.js";
import { appStateQuery } from "../host/app-state-query.js";
import { useOpenDrawnCount } from "../open-drawn.js";
import { openInSafari, useOpenLink } from "../open-link.js";
import { usePullRequestDrawnCount } from "../pull-requests/pull-request-drawn.js";
import { reactionMenu, reactionPills } from "../pull-requests/reaction-menu.js";
import {
  type PullRequestKey,
  type PullRequestWrites,
  type ReviewOptions,
  usePullRequestParts,
  usePullRequestRetry,
  usePullRequestWrites,
  useReviewOptions,
} from "../pull-requests/use-pull-request.js";
import {
  type PullRequestChangesHeld,
  usePullRequestChangesHeld,
} from "../pull-requests/use-pull-request-changes.js";
import {
  type PullRequestChapters,
  usePullRequestChapters,
} from "../pull-requests/use-pull-request-chapters.js";
import {
  usePullRequestViewed,
  usePullRequestViewedRefresh,
} from "../pull-requests/use-pull-request-viewed.js";
import { useSurfaceOpen } from "../surface-open.js";
import { useScreenActivity } from "../system-activity/use-system-activity.js";
import { useOnOwnTab } from "../tab-route.js";
import { useAgentPullRequestLines } from "../tasks/task-windows.js";

/** What the bar's ⋯ menu and the state chip are named, in the panel's words. */
const MENU_WORDS = {
  MORE: "More",
  /** What the state chip's menu is heard as before where it stands, as the panel's pill is named "Pull request Open". */
  STATE: "Pull request",
  COPY_GITHUB_LINK: "Copy GitHub link",
  OPEN_ON_GITHUB: "Open on GitHub",
} as const;

/** The id of the row that opens the conversation on GitHub, where its read failed or left earlier entries there. */
const OPENS_ROW = { ON_GITHUB: "on-github" } as const;

/** What joins the parts of the head's merge sentence. */
const SENTENCE_PART = " · ";

/** The heading of a pull request's conversation, as the panel's tab heads it. */
const CONVERSATION_WORDS = "Conversation";

/** The ids of the rows that push a screen of their own: the checks, and the files changed. */
const PAGE_ROW = {
  CHECKS: "checks",
  CHAPTERS: "chapters",
  FILES: "files",
  COMMENT: "comment",
} as const;

/** What those rows say, as the screens they push are titled. */
const PAGE_ROW_WORDS = {
  CHECKS: "Checks",
  CHAPTERS: CHAPTERS_WORDS.CHAPTERS,
  FILES_CHANGED: "Files changed",
  COMMENT: "Comment",
} as const;

function gitHubPullRequestUrl(key: PullRequestKey): string {
  return gitHubPageLink({
    kind: GITHUB_PAGE.PULL_REQUEST,
    repository: key.repository,
    number: key.number,
  });
}

/** Copies the pull request's GitHub address, with the system's tap of success, or says on the console why it could not. */
function copyLink(url: string): void {
  setStringAsync(url)
    .then(() => buzz(BUZZ.SUCCESS))
    .catch((cause: unknown) => {
      console.error("The pull request's link could not be copied.", cause);
      buzz(BUZZ.ERROR);
    });
}

/** What a press asks before it sends: its question, and what the question says under it; the pull request by its number and title where it says nothing of its own. */
interface MergeAsk {
  readonly title: string;
  readonly message?: string | undefined;
}

/** A merge's question, the one a pull request's card asks too, so a merge asks the same wherever it is pressed. */
const MERGE_ASK: MergeAsk = { title: MERGE_WORDS.MERGE_QUESTION };

/** The merge's press as the pull request stands: its words, whether it is the screen's one prominent act, the change it sends, and what it asks first. */
interface MergePress {
  readonly words: string;
  readonly prominent: boolean;
  readonly request: PullRequestActionRequest;
  /** What it asks before it sends; none where it only takes back what was asked for, as Disable auto-merge does. */
  readonly ask: MergeAsk | undefined;
}

/** The press for `action`, by the method chosen where it names one; none where it offers nothing, or names a method none is allowed. */
function mergePressOf(
  action: MergeAction | undefined,
  method: MergeMethod | undefined,
  headSha: string,
): MergePress | undefined {
  switch (action) {
    case MERGE_ACTION.MERGE:
      if (method === undefined) return undefined;

      return {
        words: MERGE_PRESS_WORDS[method],
        prominent: true,
        request: { action: PULL_REQUEST_ACTION.MERGE, method, headSha },
        ask: MERGE_ASK,
      };
    case MERGE_ACTION.ENABLE_AUTO_MERGE:
      if (method === undefined) return undefined;

      return {
        words: MERGE_WORDS.ENABLE_AUTO_MERGE,
        prominent: false,
        request: { action: PULL_REQUEST_ACTION.ENABLE_AUTO_MERGE, method, headSha },
        ask: MERGE_ASK,
      };
    case MERGE_ACTION.MERGE_WHEN_READY:
      return {
        words: MERGE_WORDS.MERGE_WHEN_READY,
        prominent: true,
        request: { action: PULL_REQUEST_ACTION.ENABLE_AUTO_MERGE, headSha },
        ask: MERGE_ASK,
      };
    case MERGE_ACTION.DISABLE_AUTO_MERGE:
      return {
        words: MERGE_WORDS.DISABLE_AUTO_MERGE,
        prominent: false,
        request: { action: PULL_REQUEST_ACTION.DISABLE_AUTO_MERGE },
        ask: undefined,
      };
    case MERGE_ACTION.DEQUEUE:
      return {
        words: MERGE_WORDS.DEQUEUE,
        prominent: false,
        request: { action: PULL_REQUEST_ACTION.DEQUEUE },
        ask: { title: MERGE_WORDS.DEQUEUE_QUESTION, message: QUEUE_WARNING },
      };
    // Note that the page offers no bypass of the base's rules, which asks first; GitHub's own does.
    case MERGE_ACTION.BYPASS:
    case undefined:
      return undefined;
  }
}

/** The merge's press as a screen draws it: its words, busy in its own while a change is out, what it asks first, and the change it sends. */
interface ShownPress {
  readonly words: string;
  readonly prominent: boolean;
  readonly disabled: boolean;
  readonly ask: MergeAsk | undefined;
  readonly request: PullRequestActionRequest;
}

/** A press whose question stands, as it was when pressed: the pull request it was pressed on, what that offered, the change it sends, and its question's words, so neither a live read landing under the question nor an older route turning to another pull request changes what it says or where it sends. */
interface AskedPress {
  readonly on: PullRequestKey;
  readonly action: MergeAction;
  readonly request: PullRequestActionRequest;
  readonly words: string;
  readonly ask: MergeAsk;
}

/** A set with `id` added where it was missing, and taken away where it stood. */
function toggled(set: ReadonlySet<string>, id: string): ReadonlySet<string> {
  const next = new Set(set);

  if (!next.delete(id)) next.add(id);

  return next;
}

/** Whether two keys name the same pull request. */
function sameKey(one: PullRequestKey, other: PullRequestKey): boolean {
  return (
    one.workspaceId === other.workspaceId &&
    one.repository === other.repository &&
    one.number === other.number
  );
}

/** The merge the pull request offers as it stands, by GitHub's live state; none where it isn't live. */
function offeredActionOf(
  pullRequest: AgentOverviewPullRequest | undefined,
): MergeAction | undefined {
  return pullRequest !== undefined && isLivePullRequest(pullRequest)
    ? mergeActionFor(pullRequest)
    : undefined;
}

/** The press the pull request offers as it stands, wherever the screen draws it; none where it offers nothing. */
function shownPressOf(
  pullRequest: AgentOverviewPullRequest | undefined,
  method: MergeMethod | undefined,
  pending: PullRequestWrites["pending"],
): ShownPress | undefined {
  const press = mergePressOf(
    offeredActionOf(pullRequest),
    method,
    pullRequest?.merging?.headSha ?? "",
  );

  if (press === undefined) return undefined;
  const busy = isMergeWrite(pending) ? pending : undefined;

  return {
    words: busy === undefined ? press.words : MERGE_BUSY_WORDS[busy],
    prominent: press.prominent,
    disabled: pending !== undefined,
    ask: press.ask,
    request: press.request,
  };
}

/** The ways to merge the pull request offers a choice of as it stands: the repository's, while its press merges or arms auto-merge; none otherwise. */
function methodsOffered(pullRequest: AgentOverviewPullRequest | undefined): readonly MergeMethod[] {
  const live = pullRequest !== undefined && isLivePullRequest(pullRequest);
  const action = live ? mergeActionFor(pullRequest) : undefined;
  const chooses = action === MERGE_ACTION.MERGE || action === MERGE_ACTION.ENABLE_AUTO_MERGE;

  return chooses ? (pullRequest?.merging?.methods ?? []) : [];
}

/** The word after how many of how many a row counts viewed, as the panel's tabs say it. */
const VIEWED_WORD = "viewed";

/** No file viewed, as the rows count while Files changed has not read the files. */
const NONE_VIEWED: (path: string) => boolean = () => false;

/**
 * What a row counts, as the panel's tabs count it (`viewedCount`): how
 * many, heard as `heard`; and once any is viewed, how many of them, "1/4
 * viewed", heard "1 of 4 files viewed".
 */
function viewedRowCount(viewed: number, total: number, heard: string): RowCount {
  const words = formatCount(total);

  if (viewed === 0) return { words, tone: STATUS_TONE.NEUTRAL, heard };

  return {
    words: `${formatCount(viewed)}/${words} ${VIEWED_WORD}`,
    tone: STATUS_TONE.NEUTRAL,
    heard: `${formatCount(viewed)} of ${heard} ${VIEWED_WORD}`,
  };
}

/**
 * What the Files changed row counts, as the panel's tab counts the files
 * (`filesTabCount`): how many, heard with its noun, then how many of them
 * are viewed once any is. How many is what the agent published until
 * Files changed read the files, then theirs, but where the read stopped
 * short of every file, which leaves the published count the whole unless
 * the read already holds more; nothing while neither stands.
 */
function filesRowCount(
  published: number | undefined,
  held: PullRequestChangesHeld | undefined,
  viewed: (path: string) => boolean,
): RowCount | undefined {
  // Note that a read cut short counts at least the files it holds, since a push after publishing can outgrow what was published.
  const total =
    held === undefined
      ? published
      : held.truncated
        ? Math.max(published ?? 0, held.files.length)
        : held.files.length;

  if (total === undefined) return undefined;
  const count = held?.files.filter((file) => viewed(file.path)).length ?? 0;

  return viewedRowCount(count, total, filesWords(total));
}

/**
 * What the Checks row counts, as the panel's tab counts the checks
 * (`checksCount`): how they went, by its glyph in its tone from the first
 * frame, and how many once read (`checksCountOf`): those that failed, those
 * still running, or every one once they passed; nothing where neither
 * stands.
 */
function checksRowCount(
  summary: CheckSummary | undefined,
  checks: readonly PullRequestCheck[] | undefined,
): RowCount | undefined {
  if (summary === undefined) return undefined;
  const look = CHECK_SUMMARY_LOOK[summary];
  const count = checks === undefined ? undefined : checksCountOf(checks, summary);

  if (look === undefined && count === undefined) return undefined;
  const words = count === undefined ? "" : formatCount(count);

  return {
    words,
    tone: look?.tone ?? STATUS_TONE.NEUTRAL,
    glyph: look?.symbol,
    heard: [words, CHECK_SUMMARY_WORDS[summary]].filter((part) => part !== "").join(" "),
  };
}

/** What the Chapters row says of where they stand beside its glyph, to a reader who cannot see it, as the panel's tab says it. */
const CHAPTERS_ROW_HEARD = {
  GENERATING: "generating",
  FAILED: "failed",
  STALE: "out of date",
} as const;

/**
 * What the Chapters row counts, as the panel's Chapters tab does
 * (`chaptersTabCount`): the wait's mark while they are made, a cross in
 * the danger tone where the generation failed, and once ready their count,
 * in the attention tone under a warning where new commits came since, as
 * `headKnown` lets it say, else how many are viewed of how many where any
 * is (`viewed`); nothing while there are none.
 */
function chaptersRowCount(
  shown: ChaptersShown,
  headKnown: boolean,
  viewed: (chapter: Chapter) => boolean,
): RowCount | undefined {
  switch (shown.kind) {
    case CHAPTERS_SHOWN.GENERATING:
      return {
        words: "",
        tone: STATUS_TONE.NEUTRAL,
        glyph: GLYPH.CHECK_RUNNING,
        heard: CHAPTERS_ROW_HEARD.GENERATING,
      };
    case CHAPTERS_SHOWN.GENERATION_FAILED:
      return {
        words: "",
        tone: STATUS_TONE.DANGER,
        glyph: GLYPH.REMOVE,
        heard: CHAPTERS_ROW_HEARD.FAILED,
      };
    case CHAPTERS_SHOWN.READY: {
      const total = shown.chapters.length;
      const words = formatCount(total);

      return shown.stale && headKnown
        ? {
            words,
            tone: STATUS_TONE.ATTENTION,
            glyph: GLYPH.FAILED,
            heard: `${words}, ${CHAPTERS_ROW_HEARD.STALE}`,
          }
        : viewedRowCount(shown.chapters.filter(viewed).length, total, words);
    }

    default:
      return undefined;
  }
}

/** What the Chapters and Files changed rows count from. */
interface ChangesRowsProps {
  readonly chapters: PullRequestChapters;
  /** The head the pull request stands at, which the chapters are judged stale by; none until it is read. */
  readonly headSha: string | undefined;
  /** How many files the agent published the pull request with, where it is the agent's. */
  readonly published: number | undefined;
  /** The files as Files changed last read them; none until it did. */
  readonly held: PullRequestChangesHeld | undefined;
  /** Whether the member marked the file at a path viewed. */
  readonly viewed: (path: string) => boolean;
}

/**
 * The Chapters and Files changed rows, each counting what it pushes as the
 * panel's tabs do, and how much of it the member marked viewed once Files
 * changed has read the files: a chapter viewed once every file it draws is,
 * judged stale against the files' own head once they are read, so chapters
 * told for a push the files are not of never count viewed over them.
 */
function ChangesRows({ chapters, headSha, published, held, viewed }: ChangesRowsProps) {
  // Note that once the files are read their own head is the one the chapters are judged by, even where they name none, as the panel's tab judges them.
  const filesHead = held === undefined ? headSha : held.headSha;

  const chapterIsViewed = (chapter: Chapter) =>
    held !== undefined && chapterViewed(chapterPaths(chapter, held.files), viewed);

  return (
    <>
      <MarkRow
        id={PAGE_ROW.CHAPTERS}
        mark={{ symbol: GLYPH.CHAPTERS, tone: STATUS_TONE.NEUTRAL }}
        title={PAGE_ROW_WORDS.CHAPTERS}
        count={chaptersRowCount(
          chaptersShown(chapters.answer, chapters.generating, {
            pullRequest: headSha,
            files: filesHead,
          }),
          headSha !== undefined,
          chapterIsViewed,
        )}
        pushes
      />
      <MarkRow
        id={PAGE_ROW.FILES}
        mark={{ symbol: GLYPH.CHANGES, tone: STATUS_TONE.NEUTRAL }}
        title={PAGE_ROW_WORDS.FILES_CHANGED}
        count={filesRowCount(published, held, viewed)}
        pushes
      />
    </>
  );
}

/**
 * The same rows once Files changed has read the files, counting the
 * member's marks on them, which are read while the page is in focus as
 * Files changed reads them (`usePullRequestViewed`). Note that the page
 * draws it only once the files are held, because the panel's tabs read the
 * marks only once Files changed is opened, so the page reads no more on
 * opening than it did.
 */
function ViewedChangesRows({
  pullRequestKey,
  ...rows
}: Omit<ChangesRowsProps, "viewed"> & { readonly pullRequestKey: PullRequestKey }) {
  const { viewed } = usePullRequestViewed(pullRequestKey);

  return <ChangesRows {...rows} viewed={viewed} />;
}

/**
 * What a picker's menu says in its items' place until what it offers is
 * read: a wait, or the failure with Retry, which reads it again; `none`
 * once it is read and offers nothing; nothing while it offers anything, as
 * the panel's pickers say it.
 */
function pickerNote(options: ReviewOptions, offered: number, none: string): readonly FieldAct[] {
  const said = (label: string, symbol: Glyph): FieldAct => ({
    label,
    symbol,
    destructive: false,
    disabled: true,
    onPress: () => undefined,
  });

  if (options.read.standing === HELD_STANDING.NEVER_FAILED) {
    return [
      said(REVIEW_PICKER_WORDS.FAILED, GLYPH.FAILED),
      { ...said(REVIEW_PICKER_WORDS.RETRY, GLYPH.RETRY), disabled: false, onPress: options.retry },
    ];
  }

  if (options.read.standing === HELD_STANDING.NEVER) {
    return [said(REVIEW_PICKER_WORDS.READING, GLYPH.WAIT)];
  }

  return offered === 0 ? [said(none, GLYPH.NOT_FOUND)] : [];
}

/**
 * The heading's "+ Reviewer" and "+ Label", as the panel's pickers: each a
 * menu of what the repository offers, what stands now checked, a pick
 * asking or no longer asking a review of a person or a team, or putting a
 * label on or taking it off, sent through `write`; while a change is out
 * (`busy`), until it and the read after it land, each stands with no menu,
 * so a second pick never waits behind the first and goes unsent, as the
 * panel's pickers stand disabled then. A pull request merged
 * or closed asks no review, so only its labels are offered; its author is
 * never offered, since GitHub asks no one to review their own.
 */
function headPickersOf(
  pullRequest: AgentOverviewPullRequest,
  options: ReviewOptions,
  write: (request: PullRequestActionRequest) => void,
  busy: boolean,
): readonly HeadPicker[] {
  const offered = heldValue(options.read);
  const labels = offered?.labels ?? [];
  const users = (offered?.users ?? []).filter((user) => user.login !== pullRequest.author?.login);
  const teams = offered?.teams ?? [];
  const requested = new Set(pullRequest.requested.map((person) => person.login));
  const requestedTeams = new Set((pullRequest.requestedTeams ?? []).map((team) => team.slug));
  const labeled = new Set(pullRequest.labels?.map((label) => label.name) ?? []);

  const review = (
    on: boolean,
    kind: (typeof REVIEWER_KIND)[keyof typeof REVIEWER_KIND],
    name: string,
  ) =>
    write(
      on
        ? { action: PULL_REQUEST_ACTION.REQUEST_REVIEW, reviewer: { kind, name } }
        : { action: PULL_REQUEST_ACTION.REMOVE_REVIEW_REQUEST, reviewer: { kind, name } },
    );

  const reviewer: HeadPicker = {
    label: REVIEW_PICKER_WORDS.REVIEWER,
    menu: {
      label: REVIEW_PICKER_WORDS.REVIEWERS_MENU,
      choices: [
        ...users.map((user) => ({
          label: user.login,
          on: requested.has(user.login),
          onPress: () => review(!requested.has(user.login), REVIEWER_KIND.USER, user.login),
        })),
        ...teams.map((team) => ({
          label: team.name,
          id: team.slug,
          detail: REVIEW_PICKER_WORDS.TEAM,
          symbol: GLYPH.PEOPLE,
          on: requestedTeams.has(team.slug),
          onPress: () => review(!requestedTeams.has(team.slug), REVIEWER_KIND.TEAM, team.slug),
        })),
      ],
      actions: pickerNote(options, users.length + teams.length, REVIEW_PICKER_WORDS.NO_REVIEWERS),
    },
  };

  const label: HeadPicker = {
    label: REVIEW_PICKER_WORDS.LABEL,
    menu: {
      label: REVIEW_PICKER_WORDS.LABELS_MENU,
      choices: labels.map((each) => ({
        label: each.name,
        on: labeled.has(each.name),
        onPress: () =>
          write(
            labeled.has(each.name)
              ? { action: PULL_REQUEST_ACTION.REMOVE_LABEL, label: each.name }
              : { action: PULL_REQUEST_ACTION.ADD_LABEL, label: each.name },
          ),
      })),
      actions: pickerNote(options, labels.length, REVIEW_PICKER_WORDS.NO_LABELS),
    },
  };

  const shown = isLivePullRequest(pullRequest) ? [reviewer, label] : [label];

  return busy ? shown.map((picker) => ({ ...picker, menu: undefined })) : shown;
}

/**
 * The heading's Stack chip, as the panel's header names the stack: where
 * the pull request numbered `number` stands in it ("Stack 2/4"), and a menu
 * listing it tip first, each by its number and title, led by its state's
 * glyph and saying Queued where the merge queue holds it, this one checked;
 * a press on another opens it with `open`. None where it is part of no stack.
 */
function headStackOf(
  stack: readonly PullRequestStackEntry[],
  number: number,
  open: (entry: PullRequestStackEntry) => void,
): HeadStack | undefined {
  const place = stackPlaceOf(stack, number);

  if (place === undefined) return undefined;

  return {
    label: `${STACK_WORDS.CHIP} ${place.at}/${place.of}`,
    menu: {
      label: STACK_WORDS.MENU,
      choices: [...stack].reverse().map((entry) => ({
        label: `#${entry.number} ${entry.title}`,
        id: String(entry.number),
        detail: entry.queued === true ? QUEUED_LABEL : undefined,
        symbol:
          entry.queued === true
            ? GLYPH.QUEUED
            : entry.draft
              ? GLYPH.PULL_REQUEST_DRAFT
              : GLYPH.PULL_REQUEST,
        on: entry.number === number,
        // Note that the one shown is checked rather than dimmed, so choosing it closes the menu and opens nothing, as the panel's does.
        onPress: () => {
          if (entry.number !== number) open(entry);
        },
      })),
    },
  };
}

/** The glyph each change to where the pull request stands leads its item with, the panel's own. */
const STATE_ACTION_GLYPHS = {
  [PULL_REQUEST_ACTION.READY_FOR_REVIEW]: GLYPH.PULL_REQUEST,
  [PULL_REQUEST_ACTION.CONVERT_TO_DRAFT]: GLYPH.PULL_REQUEST_DRAFT,
  [PULL_REQUEST_ACTION.CLOSE]: GLYPH.PULL_REQUEST_CLOSED,
  [PULL_REQUEST_ACTION.REOPEN]: GLYPH.PULL_REQUEST,
} as const satisfies Record<PullRequestStateAction, Glyph>;

/** One change to where the pull request stands, as its state chip offers it. */
interface StateChange {
  readonly action: PullRequestStateAction;
  readonly disabled: boolean;
  readonly onPress: () => void;
}

/** The heading of a pull request's description, as the task page heads its own. */
const DESCRIPTION_WORDS = "Description";

/** A review that asks for its words: what it says of the pull request, and the field's prompt. Note that GitHub asks words of a Comment as of Request changes unless it publishes the member's pending comments, where the sheet takes a Comment with none (`optional`). */
const REVIEW_ASKS = {
  [REVIEW_EVENT.REQUEST_CHANGES]: { placeholder: REVIEW_SUBMIT_WORDS.CHANGES_PLACEHOLDER },
  [REVIEW_EVENT.COMMENT]: { placeholder: "Write your review comment" },
} as const;

/** A review the bottom bar's menu asks words of. */
type WordedReview = keyof typeof REVIEW_ASKS;

/** A review whose sheet stands: the pull request it was asked on, what it says, which opening it is, which keys the sheet so each opens on an empty field, and the page's note as it stood when it opened, so the sheet says only a refusal of its own send. */
interface ReviewWriting {
  readonly on: PullRequestKey;
  readonly event: WordedReview;
  readonly opening: number;
  readonly noteBefore: PullRequestWrites["note"];
}

/**
 * The review's press in the bottom bar, as the panel's Review press at the
 * end of its tabs' row: the system's bordered button "Review", whose menu
 * offers Approve, which sends at once, as the panel's review sends on its
 * press, then Request changes… and Comment…, which open the sheet for
 * their words (`onWords`). It stands at the bar's trailing end, a dimmed
 * button rather than the menu while a change is out, since the bar's menu
 * draws no change to its `disabled` once shown. Either stands as the bar's
 * prominent press, filled in copper, since the bar's plain glass left
 * the page's one act all but unseen (STAG-8906). While the member holds a
 * pending review, it names how many comments wait ("Review · 2"), heard in
 * words, and its menu ends in Discard pending review…, which asks first
 * (`onDiscard`), as the panel's Finish your review offers Discard.
 */
function ReviewBar({
  busy,
  pending,
  onApprove,
  onWords,
  onDiscard,
}: {
  readonly busy: boolean;
  /** How many comments the member's pending review holds. */
  readonly pending: number;
  readonly onApprove: () => void;
  readonly onWords: (event: WordedReview) => void;
  /** Asks to discard the member's pending review; none while they hold none. */
  readonly onDiscard: (() => void) | undefined;
}) {
  const look = barPress(BAR_PRESS_LOOK.PROMINENT, useColors());

  const label =
    pending === 0 ? REVIEW_SUBMIT_WORDS.REVIEW : `${REVIEW_SUBMIT_WORDS.REVIEW} · ${pending}`;

  const heard =
    pending === 0
      ? REVIEW_SUBMIT_WORDS.REVIEW
      : `${REVIEW_SUBMIT_WORDS.REVIEW}, ${pendingCommentsWords(pending)}`;

  return (
    <Stack.Toolbar placement="bottom">
      <Stack.Toolbar.Spacer />
      {busy ? (
        <Stack.Toolbar.Button
          {...look}
          disabled
          accessibilityLabel={heard}
          onPress={() => undefined}
        >
          {label}
        </Stack.Toolbar.Button>
      ) : (
        <Stack.Toolbar.Menu {...look} accessibilityLabel={heard}>
          <Stack.Toolbar.Label>{label}</Stack.Toolbar.Label>
          <Stack.Toolbar.MenuAction onPress={onApprove}>
            {REVIEW_EVENT_WORDS[REVIEW_EVENT.APPROVE]}
          </Stack.Toolbar.MenuAction>
          <Stack.Toolbar.MenuAction onPress={() => onWords(REVIEW_EVENT.REQUEST_CHANGES)}>
            {`${REVIEW_EVENT_WORDS[REVIEW_EVENT.REQUEST_CHANGES]}…`}
          </Stack.Toolbar.MenuAction>
          <Stack.Toolbar.MenuAction onPress={() => onWords(REVIEW_EVENT.COMMENT)}>
            {`${REVIEW_EVENT_WORDS[REVIEW_EVENT.COMMENT]}…`}
          </Stack.Toolbar.MenuAction>
          {onDiscard === undefined ? null : (
            <Stack.Toolbar.MenuAction destructive onPress={onDiscard}>
              {DISCARD_REVIEW_WORDS.MENU}
            </Stack.Toolbar.MenuAction>
          )}
        </Stack.Toolbar.Menu>
      )}
    </Stack.Toolbar>
  );
}

/**
 * The bar's one act, the ⋯ menu, as the panel's toolbar ⋯ offers it on the
 * pull request: Copy GitHub link and Open on GitHub. Its title is edited
 * from a tap on it, and where it stands is changed from its state chip, as
 * the panel's title and pill change them, so the menu repeats neither. It
 * offers no Refresh, since a pull down on the page reads it again in every
 * window, as Mail's menu offers none, and a read that failed says so in the
 * page's place with Try again. The merge stands in the page under the
 * heading, where the panel's head stands it, so the bar's title keeps its
 * place.
 */
function PullRequestToolbar({ url }: { readonly url: string | undefined }) {
  return (
    <Stack.Toolbar placement="right">
      {/* Note that ⋯ is SwiftUI's own menu, as every other bar's ⋯ stands (`StackBarMenu`), dimmed until the pull request's address is read. */}
      <Stack.Toolbar.View>
        <StackBarMenu
          menu={{
            label: MENU_WORDS.MORE,
            symbol: GLYPH.MORE,
            choices: [],
            disabled: url === undefined,
            actions:
              url === undefined
                ? []
                : [
                    {
                      label: MENU_WORDS.COPY_GITHUB_LINK,
                      symbol: GLYPH.LINK,
                      onPress: () => copyLink(url),
                    },
                    {
                      label: MENU_WORDS.OPEN_ON_GITHUB,
                      symbol: GLYPH.OPEN_EXTERNALLY,
                      onPress: () => openInSafari(url),
                    },
                  ],
          }}
        />
      </Stack.Toolbar.View>
    </Stack.Toolbar>
  );
}

/**
 * One agent's pull request, by the agent and its number, on a screen of its
 * own: its path in the bar, the repository and its number, small and muted;
 * its heading, where it stands as the panel's pill says it and its
 * branches, with GitHub's sentence of whether it merges; its description
 * as its author wrote it, in Markdown, where it has one; a row for its
 * checks and a row for the files it changes, each counting them as the
 * panel's tabs do, the checks by how they went and how many, and the files
 * by how many where its agent's listing counts them, their lines standing
 * after its branches, and a row for its chapters between them, counting
 * them as the panel's Chapters tab does and held live with the page, each
 * row pushing its own screen, as GitHub's app pushes its Checks and
 * Files changed; its reviewers' faces in its heading, each wearing where
 * they stand, as the panel's people line draws them; and its conversation
 * inline, as GitHub's app runs its timeline under the page: each comment
 * and review by who wrote it, where a review left them and when, a short
 * plain preview of its words that a press opens whole in Markdown, and each
 * review thread under the review that started it, by its file and lines,
 * opened to its comments; the earlier entries a read left on GitHub
 * counted first, opening there. The Description and the Conversation each
 * fold under their headings, as the panel's do, and open again on a second
 * tap. Its
 * parts are held live while the screen is in focus, and a pull down reads
 * them again. The page draws at once and each part as it lands, as the
 * panel's tab does: the heading from the task list's line of it where the
 * agent it was opened from lists it, its own skeleton otherwise, and each
 * part still read, its branches and sentence, the checks' count, and the
 * conversation, as its own rows' placeholders. The merge's one press
 * merges, or arms auto-merge where the repository merges through a queue,
 * once its question is answered, as a pull request's card on the agent page
 * asks it, so a merge asks the same
 * wherever it is pressed; Remove from queue asks first too, as the
 * panel's does, and Disable auto-merge, which only takes back, doesn't. It stands
 * under the heading in every window, as wide as its words, as the panel's
 * head stands Merge under the title, and as a split button where the
 * repository merges more than one way.
 * Its review stands in the bottom bar's Review menu, as the panel's Review
 * press: Approve sends at once, and Request changes… and Comment… ask
 * their words in a sheet from the foot. The bar's ⋯ menu opens it on
 * GitHub, where its diff and comments are read. Opened from a split view's detail, it is pushed on the tab's own
 * stack over the whole window, as a compact window pushes it.
 */

/** Every review thread a conversation's reviews started, in their order. */
function reviewThreadsOf(
  entries: readonly { readonly threads?: readonly ReviewThread[] | undefined }[],
): readonly ReviewThread[] {
  return entries.flatMap((entry) => entry.threads ?? []);
}

export function PullRequestScreen() {
  const {
    workspace = "",
    owner = "",
    name = "",
    number = "",
    agent,
  } = useLocalSearchParams<{
    workspace: string;
    owner: string;
    name: string;
    number: string;
    /** The agent it was opened from, which names it for Handoff. */
    agent?: string;
  }>();

  const key: PullRequestKey = {
    workspaceId: workspace,
    repository: `${owner}/${name}`,
    number: Number(number),
  };

  return <PullRequestPage pullRequest={key} agentId={agent} />;
}

/** Where the task list stands, as the route reads which of an agent's pull requests a number names (`taskListStanding`). */
function selectListStanding(state: AppStateSnapshot): HeldStanding {
  return taskListStanding(state.tasks);
}

/**
 * An agent's pull request by the agent and its number, as an older link,
 * handoff, or launch names it (`iosPullRequestRoute`): opened by its
 * repository and number, as every other way in opens one. One rule names
 * it: where one of the agent's lines the phone keeps stands under the
 * number, that line's repository at once; otherwise, once the service has
 * answered the task list this session (`LIVE`), the line the list marks
 * among those under the number, open before merged, or the agent's own
 * repository where none stands; and until then the route reads. Once named,
 * the route holds that pull request while it stands open, so nothing the
 * list reads after swaps the page, or a sheet's words, from under the
 * reader. An agent the service says is none of the reader's, or names no
 * repository, says it could not be read rather than reading on for good.
 */
export function AgentPullRequestScreen() {
  const { id = "", number = "" } = useLocalSearchParams<{ id: string; number: string }>();
  const pulled = Number(number);
  const { agent, settled } = useShownAgentRead(id);
  const lines = useAgentPullRequestLines(id);
  const { data: listStanding } = useQuery({ ...appStateQuery, select: selectListStanding });
  const live = listStanding === HELD_STANDING.LIVE;
  const numbered = lines.filter((each) => each.number === pulled);
  const named = numbered.length === 1 || live;

  // The pull request the route named, held while it stands open, by the agent and number it was named for.
  const [held, setHeld] = useState<
    { readonly id: string; readonly number: number; readonly key: PullRequestKey } | undefined
  >(undefined);

  const stands = held !== undefined && held.id === id && held.number === pulled;

  const resolved = named
    ? iosAgentPullRequestOf(agent, agentMarkedPullRequest(numbered), pulled)
    : undefined;

  // Note that the key is held as it is first named, as React keeps a value from the last render.
  if (!stands && resolved !== undefined) setHeld({ id, number: pulled, key: resolved });

  const key = stands ? held.key : resolved;

  if (key === undefined) {
    return (
      <Screen>
        {settled && (agent === undefined || live) ? (
          <EmptyState title={PULL_REQUEST_READ_WORDS.FAILED} symbol={GLYPH.FAILED} readFailed />
        ) : (
          <EmptyState title={PULL_REQUEST_READ_WORDS.READING} symbol={GLYPH.PULL_REQUEST} loading />
        )}
      </Screen>
    );
  }

  return <PullRequestPage pullRequest={key} agentId={id} />;
}

/**
 * One pull request as `PullRequestScreen` describes it, by its workspace,
 * its repository, and its number, on its tab's stack. The agent it was
 * opened from, where one was, names it for Handoff and draws its title from
 * the task list's line while the pull request is read.
 */
function PullRequestPage({
  pullRequest: key,
  agentId = "",
}: {
  readonly pullRequest: PullRequestKey;
  readonly agentId?: string | undefined;
}) {
  const id = agentId;
  useSurfaceOpen(PRODUCT_SURFACE.PULL_REQUEST, String(key.number));
  const router = useRouter();
  const onOwnTab = useOnOwnTab();
  const colors = useColors();
  const openLink = useOpenLink(key.workspaceId);
  const agent = useFollowedAgent(id);

  const listed = useAgentPullRequestLines(id).find((line) =>
    samePullRequest(line.url, gitHubPullRequestUrl(key)),
  );

  const parts = usePullRequestParts(key);
  const retry = usePullRequestRetry(key);
  const rereadMarks = usePullRequestViewedRefresh(key);
  const writes = usePullRequestWrites(key);
  const reviewOptions = useReviewOptions(key);
  const chapters = usePullRequestChapters(key);
  const [chosen, setChosen] = useState<MergeMethod | undefined>(undefined);
  const [unfolded, setUnfolded] = useState(false);
  // The conversation's entries and threads opened whole, by their row's id.
  const [opened, setOpened] = useState<ReadonlySet<string>>(() => new Set());
  const now = useMinute();
  // The merge whose question stands, by what the pull request offered when it was pressed.
  const [asked, setAsked] = useState<AskedPress | undefined>(undefined);
  // The review whose words its sheet asks for, by the pull request it was asked on.
  const [writing, setWriting] = useState<ReviewWriting | undefined>(undefined);
  const pullRequest = heldValue(parts.pullRequest)?.pullRequest ?? undefined;
  // The files Files changed read, which the rows count viewed by once it has, read again as a push moves the head.
  const held = usePullRequestChangesHeld(key, pullRequest?.merging?.headSha);
  const checks = heldValue(parts.checks)?.pullRequest?.checks;
  const conversation = heldValue(parts.conversation)?.pullRequest ?? undefined;
  // The member's own pending review, and how many comments submitting it publishes, as the panel counts them.
  const pendingReview = conversation?.pendingReview ?? null;
  const pendingCount = pendingReview?.comments ?? 0;

  // Note that Discard deletes whichever review GitHub holds pending now, so it is offered only from a conversation the service answered this session, never one the phone kept, which may name a review since submitted.
  const discardable = parts.conversation.standing === HELD_STANDING.LIVE && pendingReview !== null;

  // Note that a review submitted publishes whichever review GitHub holds pending now, its comments with it, so the Review bar and its sheet send only once the service answered the conversation this session, never over the count the phone kept.
  const reviewing =
    writes.pending !== undefined || parts.conversation.standing !== HELD_STANDING.LIVE;

  // The pending review whose Discard stands asked about, as the conversation read it; the question goes as the conversation moves, so it never stands over another review.
  const [discarding, setDiscarding] = useState<typeof pendingReview>(null);
  const discardAsks = discardable && discarding !== null && discarding === pendingReview;

  const methods = pullRequest?.merging?.methods ?? [];
  // Note that the method chosen stands while the repository still allows it, else the first it allows, as the panel's does.
  const method = chosen !== undefined && methods.includes(chosen) ? chosen : methods[0];
  const queued = pullRequest?.merging?.queued ?? null;
  const title = pullRequest?.title ?? listed?.title;
  const state = pullRequest?.state ?? listed?.state;
  const url = pullRequest?.url ?? listed?.url ?? gitHubPullRequestUrl(key);
  const press = shownPressOf(pullRequest, method, writes.pending);
  const offered = offeredActionOf(pullRequest);
  useOpenDrawnCount(PRODUCT_SURFACE.PULL_REQUEST, listed !== undefined);
  usePullRequestDrawnCount(
    {
      pullRequest: pullRequest !== undefined,
      checks: checks !== undefined,
      conversation: conversation !== undefined,
    },
    pullRequest === undefined && listed !== undefined,
  );

  // The title typed into Edit title, drawn in the title's place until GitHub answers, as the panel's title stands as typed; the pull request it was typed on, so another route never draws it.
  const [retitled, setRetitled] = useState<{
    readonly on: PullRequestKey;
    readonly title: string;
  }>();

  const shownTitle = retitled !== undefined && sameKey(retitled.on, key) ? retitled.title : title;
  const notices = useFailureNotices();
  // The pull request whose Close stands asked about, since it is or may be in the merge queue.
  const [closing, setClosing] = useState<PullRequestKey | undefined>(undefined);
  const asks = asked !== undefined && asked.action === offered && sameKey(asked.on, key);
  const open = pullRequest?.state === PULL_REQUEST_STATE.OPEN;
  const inQueue = open && queued !== null;

  // Note that a place in the queue left unread, as a read with no merge box leaves it, or read in an earlier session, as the phone kept it, may be one, so Close asks of it as of one queued: only the service's answer this session saying it holds it nowhere lets Close act at once, as the panel's does.
  const mayBeQueued =
    inQueue ||
    (open &&
      (pullRequest?.merging === undefined || parts.pullRequest.standing !== HELD_STANDING.LIVE));

  // Note that a Close asked stays asked while the pull request still offers it, open, even once a later read says it holds no place in the queue, since the reader's answer to the question standing is still theirs to give: one let go with its sheet up would make its press do nothing.
  const closeAsks = closing !== undefined && sameKey(closing, key) && open;

  // Note that a question is dropped as soon as the pull request no longer offers what it asks about, rather than only when its alert says it went, so it never stands again by itself the next time it offers that.
  useEffect(() => {
    if (asked !== undefined && !asks) setAsked(undefined);
  }, [asked, asks]);
  useEffect(() => {
    if (closing !== undefined && !closeAsks) setClosing(undefined);
  }, [closing, closeAsks]);
  useEffect(() => {
    if (discarding !== null && !discardAsks) setDiscarding(null);
  }, [discarding, discardAsks]);

  // Note that a Close that acted at once offers Reopen as its Undo, as the panel's toast does, since it can be taken back; one that may leave the queue asks first instead, since reopening does not queue it again.
  const close = () =>
    void writes.write({ action: PULL_REQUEST_ACTION.CLOSE }).then((went) => {
      if (!went) return;

      notices.say({
        kind: NOTICE_KIND.DONE,
        words: CLOSE_WORDS.CLOSED,
        undo: () => void writes.write({ action: PULL_REQUEST_ACTION.REOPEN }),
      });
    });

  // Note that a thread is resolved or opened again as the panel's thread does, by GitHub's id for it, on the member's own sign-in; one the read names no id for offers neither, and every act stands dimmed while a change is out, as the merge's does.
  const threadActs = (thread: ReviewThread): readonly RowAction[] => {
    const threadId = thread.id;

    if (threadId === undefined) return [];

    return [
      thread.resolved
        ? {
            label: THREAD_ACT_WORDS.REOPEN,
            symbol: GLYPH.RESTORE,
            tone: ROW_ACTION_TONE.NEUTRAL,
            disabled: writes.pending !== undefined,
            onPress: () =>
              void writes.write({ action: PULL_REQUEST_ACTION.UNRESOLVE_THREAD, threadId }),
          }
        : {
            label: THREAD_ACT_WORDS.RESOLVE,
            symbol: GLYPH.RESOLVED,
            tone: ROW_ACTION_TONE.DONE,
            disabled: writes.pending !== undefined,
            onPress: () =>
              void writes.write({ action: PULL_REQUEST_ACTION.RESOLVE_THREAD, threadId }),
          },
    ];
  };

  const changes: readonly StateChange[] = (
    pullRequest === undefined ? [] : pullRequestStateActions(pullRequest.state, inQueue)
  ).map((action) => ({
    action,
    disabled: writes.pending !== undefined,
    onPress: () => {
      if (action !== PULL_REQUEST_ACTION.CLOSE) {
        void writes.write({ action });
      } else if (mayBeQueued) {
        setClosing(key);
      } else {
        close();
      }
    },
  }));

  // Note that the title is edited in the system's name alert, as a task is renamed, Return keeping the words; they stand in its place until GitHub answers, and the title as it was comes back where it refused them.
  const editTitle =
    pullRequest === undefined
      ? undefined
      : {
          disabled: writes.pending !== undefined,
          onPress: () =>
            askForName({
              title: PULL_REQUEST_TITLE_WORDS.EDIT,
              act: PULL_REQUEST_TITLE_WORDS.SAVE,
              name: pullRequest.title,
              onName: (typed) => {
                const kept = typed.slice(0, PULL_REQUEST_WRITE_BOUNDS.MAX_TITLE_CHARS).trim();
                setRetitled({ on: key, title: kept });
                void writes
                  .write({ action: PULL_REQUEST_ACTION.EDIT_TITLE, title: kept })
                  .finally(() => setRetitled(undefined));
              },
            }),
        };

  // Note that another pull request of the stack opens on this tab's stack by its repository and number, its agent naming it for Handoff where it has one, as the panel opens it in a tab of its own; one whose address isn't GitHub's opens there.
  const openStacked = (entry: PullRequestStackEntry) => {
    const address = pullRequestAddressOf(entry.url);

    if (address === undefined) {
      openInSafari(entry.url);
    } else {
      router.push(
        onOwnTab(
          iosRepositoryPullRequestRoute(
            { workspaceId: key.workspaceId, ...address },
            entry.agent?.id,
          ),
        ),
      );
    }
  };

  // Note that the state chip offers the changes, as the panel's pill opens them where it says where the pull request stands; none once merged, where nothing changes.
  const stateMenu: FieldMenu | undefined =
    changes.length === 0
      ? undefined
      : {
          label: MENU_WORDS.STATE,
          choices: [],
          actions: [
            ...changes.map((change) => ({
              label: PULL_REQUEST_STATE_ACTION_WORDS[change.action],
              symbol: STATE_ACTION_GLYPHS[change.action],
              destructive: change.action === PULL_REQUEST_ACTION.CLOSE,
              disabled: change.disabled,
              onPress: change.onPress,
            })),
          ],
        };

  useScreenActivity((workspaces) =>
    agent === undefined || agent.taskId === null || title === undefined
      ? undefined
      : pullRequestActivity(
          {
            agentId: id,
            workspaceId: agent.workspaceId,
            taskId: agent.taskId,
            number: key.number,
            title,
          },
          workspaces,
        ),
  );
  const path = [key.repository, `#${key.number}`];

  const page = (view: ReactNode, asks?: ReactNode) => (
    <>
      {bar}
      <Screen>{view}</Screen>
      {asks}
    </>
  );

  const bar = (
    <>
      <Stack.Screen
        options={{
          title: path.join(PATH_PART),
          headerTitleStyle: { ...BAR_TITLE.PATH, color: colors.TEXT_MUTED },
        }}
      />
      <PullRequestToolbar url={url} />
      {/* Note that the review stands wherever the pull request is read, as the panel's Review press does, GitHub saying where it takes none. */}
      {pullRequest === undefined ? null : (
        <ReviewBar
          busy={reviewing}
          pending={pendingCount}
          onDiscard={discardable ? () => setDiscarding(pendingReview) : undefined}
          onApprove={() =>
            void writes.write({
              action: PULL_REQUEST_ACTION.SUBMIT_REVIEW,
              event: REVIEW_EVENT.APPROVE,
              body: "",
            })
          }
          onWords={(event) =>
            setWriting({
              on: key,
              event,
              opening: (writing?.opening ?? 0) + 1,
              noteBefore: writes.note,
            })
          }
        />
      )}
    </>
  );

  // Note that the page draws at once from what the phone kept and each part as it lands, as the panel's tab does, every part never read standing as its own skeleton; only a pull request nothing names and whose read never answered stands as the failure alone, since no part has a heading to stand under.
  const readFailed = parts.pullRequest.standing === HELD_STANDING.NEVER_FAILED;

  if ((title === undefined || state === undefined) && readFailed) {
    return page(
      <EmptyState
        title={PULL_REQUEST_READ_WORDS.FAILED}
        symbol={GLYPH.FAILED}
        readFailed
        retry={() => void retry()}
      />,
    );
  }

  const reading = parts.pullRequest.standing === HELD_STANDING.NEVER;

  const action = pullRequest === undefined ? undefined : mergeActionFor(pullRequest);

  // Note that how the checks went is said from the first frame, by the merge read's word for them or what the agent published, and their own read's once it lands, as the panel's Checks tab counts them.
  const summary =
    checks === undefined
      ? (pullRequest?.merging?.checks ?? listed?.checks)
      : checksSummaryOf(checks);

  // Note that a pull request with no description, one read from a service before it, or one that holds only HTML GitHub's page hides (a template's comments, a bot's badges), shows no Description section, rather than the panel's "No description provided.", since the phone draws no empty section.
  const description = pullRequest?.body ?? "";
  // Note that the review threads still unresolved are said beside GitHub's sentence, as a branch that requires them resolved holds the merge for them, so the reader sees why before scrolling to them.
  const unresolvedCount = conversation === undefined ? 0 : unresolvedThreadCount(conversation);
  const unresolved = unresolvedCount === 0 ? undefined : unresolvedWords(unresolvedCount);
  const described = markdownShows(description, { githubWords: true });
  // Note that a long description stands folded to its first lines, faded at its foot, until Show more, so the rows and the conversation under it stay a short scroll away, as GitHub's app folds a long body.
  const folds = descriptionFolds(description);
  const folded = folds && !unfolded;

  const reviewers =
    pullRequest === undefined
      ? []
      : reviewersOf(
          pullRequest.requested,
          conversation?.reviewers ?? [],
          pullRequest.author?.login,
        );

  // Each row a press pushes a screen of its own for, by its id: the checks, the files changed, and a new comment.
  const pushes = new Map<string, string>([
    [PAGE_ROW.CHECKS, iosPullRequestChecksRoute(key)],
    [PAGE_ROW.CHAPTERS, iosPullRequestChaptersRoute(key)],
    [PAGE_ROW.FILES, iosPullRequestFilesRoute(key)],
    [PAGE_ROW.COMMENT, iosPullRequestCommentRoute(key)],
  ]);

  // Note that a review thread GitHub names an id for opens on a screen of its own, where it is replied to, by its row's id, its first comment's page; one it names none for opens in place.
  const threadRoutes = new Map(
    (conversation?.conversation ?? []).flatMap((entry) =>
      (entry.threads ?? []).flatMap((thread) => {
        const first = thread.comments[0];

        return first === undefined || thread.id === undefined
          ? []
          : [[first.url, iosPullRequestThreadRoute(key, thread.id)] as const];
      }),
    ),
  );

  // The reader's own pending review comments, which only they see, read beside the conversation.
  const drafts = conversation?.pendingReview?.drafts ?? [];
  const pendingIds = new Set(drafts.map((draft) => draft.id));

  // A review thread as its row, its file and lines, where it stands, and its comments, a pending one tagged so, and none for a thread with no comment.
  const threadRow = (thread: ReviewThread, acts: readonly RowAction[]) => {
    const first = thread.comments[0];

    if (first === undefined) return [];
    const pending = pendingIds.has(first.url);

    return [
      <ThreadRow
        key={first.url}
        id={first.url}
        path={thread.path}
        lines={threadLineSpan(thread)}
        states={pending ? [PENDING_WORD] : threadStateWords(thread)}
        comments={thread.comments.map((comment) => ({
          id: comment.url,
          by: githubFace(comment.by),
          at: comment.at,
          words: comment.markdown ?? comment.body,
          pending: pendingIds.has(comment.url),
        }))}
        count={thread.comments.length + thread.more}
        now={now}
        open={opened.has(first.url)}
        repository={agent?.repository}
        onOpenLink={openLink}
        acts={acts}
      />,
    ];
  };

  return page(
    <RowList
      look={LIST_LOOK.PLAIN}
      onSelect={(row) => {
        const route = pushes.get(row);

        const thread = threadRoutes.get(row);

        if (route !== undefined) {
          router.push(onOwnTab(route));
        } else if (thread !== undefined) {
          router.push(onOwnTab(thread));
        } else if (row === OPENS_ROW.ON_GITHUB) {
          openInSafari(url);
        } else {
          // Note that any other row is a conversation's entry or thread, which a press opens whole or folds again.
          setOpened((was) => toggled(was, row));
        }
      }}
      onRefresh={async () => {
        // Note that once Files changed has read the files the marks are read again too, as its own pull reads them, since the rows count by them and their follow reads them again only as the head moves.
        await Promise.all([retry(), held === undefined ? undefined : rereadMarks()]);
      }}
    >
      <ListSection>
        {title === undefined || state === undefined ? (
          <PullRequestHeadSkeleton number={key.number} heard={PULL_REQUEST_READ_WORDS.READING} />
        ) : (
          <PullRequestHead
            title={shownTitle ?? title}
            titleEdit={
              editTitle === undefined || editTitle.disabled
                ? undefined
                : { heard: PULL_REQUEST_TITLE_WORDS.EDIT, onPress: editTitle.onPress }
            }
            number={key.number}
            state={state}
            queued={queued !== null || (pullRequest === undefined && listed?.queued === true)}
            stateLabel={
              // Note that a change to where it stands says itself while it is out, as the panel's pill reads "Closing…".
              isStateAction(writes.pending)
                ? `${PULL_REQUEST_STATE_ACTION_WORDS[writes.pending]}…`
                : queued !== null
                  ? queuedLabel(queued.position)
                  : PULL_REQUEST_STATE_LABEL[state]
            }
            stateMenu={stateMenu}
            stack={headStackOf(pullRequest?.stack ?? [], key.number, openStacked)}
            branches={
              pullRequest === undefined
                ? undefined
                : { base: pullRequest.base, head: pullRequest.head }
            }
            sentence={
              pullRequest !== undefined && isLivePullRequest(pullRequest)
                ? [mergeSentence(pullRequest, action, { queueShown: true }), unresolved]
                    .filter((part) => part !== undefined)
                    .join(SENTENCE_PART)
                : undefined
            }
            opened={
              pullRequest === undefined
                ? undefined
                : {
                    by:
                      pullRequest.author === undefined ? undefined : githubFace(pullRequest.author),
                    at: pullRequest.createdAt,
                    mergedAt: pullRequest.mergedAt,
                  }
            }
            labels={pullRequest?.labels}
            lines={
              listed === undefined
                ? undefined
                : { additions: listed.additions, deletions: listed.deletions }
            }
            pickers={
              pullRequest === undefined
                ? undefined
                : headPickersOf(
                    pullRequest,
                    reviewOptions,
                    (request) => void writes.write(request),
                    writes.pending !== undefined,
                  )
            }
            reviewers={reviewers.map((reviewer) => ({
              by: githubFace(reviewer.by),
              state: reviewer.state,
            }))}
            reading={reading}
          />
        )}
        {writes.note === undefined ? null : (
          <WriteNoteRow words={writes.note.words} said={writes.note.said} />
        )}
        {press === undefined ? null : (
          <MergeActRow
            label={press.words}
            prominent={press.prominent}
            disabled={press.disabled}
            methods={methodsOffered(pullRequest).map((each) => ({
              label: MERGE_METHOD_WORDS[each],
              on: each === method,
              onPress: () => setChosen(each),
            }))}
            onPress={() => {
              if (press.ask === undefined || offered === undefined) {
                void writes.write(press.request);
              } else {
                setAsked({
                  on: key,
                  action: offered,
                  request: press.request,
                  words: press.words,
                  ask: press.ask,
                });
              }
            }}
          />
        )}
      </ListSection>
      {described ? (
        <ListSection title={DESCRIPTION_WORDS} foldable>
          <WordsRow
            words={description}
            repository={agent?.repository}
            onOpenLink={openLink}
            githubWords
            edge={WORDS_EDGE.ROWS}
            folded={folded}
            reactions={reactionPills(
              conversation?.descriptionSubject,
              conversation?.descriptionReactions,
              writes,
              false,
            )}
            menuGroups={[
              reactionMenu(
                conversation?.descriptionSubject,
                conversation?.descriptionReactions,
                writes,
              ),
            ]}
            last={!folds}
          />
          {folds ? (
            <LinkRow
              symbol={folded ? GLYPH.FOLDED : GLYPH.UNFOLDED}
              label={folded ? SHOW_MORE_WORDS : SHOW_LESS_WORDS}
              onPress={() => setUnfolded(folded)}
            />
          ) : null}
        </ListSection>
      ) : null}
      <ListSection>
        <MarkRow
          id={PAGE_ROW.CHECKS}
          mark={{ symbol: GLYPH.CHECKS, tone: STATUS_TONE.NEUTRAL }}
          title={PAGE_ROW_WORDS.CHECKS}
          count={checksRowCount(summary, checks)}
          reading={parts.checks.standing === HELD_STANDING.NEVER}
          pushes
        />
        {held === undefined ? (
          <ChangesRows
            chapters={chapters}
            headSha={pullRequest?.merging?.headSha}
            published={listed?.changedFiles}
            held={undefined}
            viewed={NONE_VIEWED}
          />
        ) : (
          <ViewedChangesRows
            pullRequestKey={key}
            chapters={chapters}
            headSha={pullRequest?.merging?.headSha}
            published={listed?.changedFiles}
            held={held}
          />
        )}
      </ListSection>
      <ListSection
        title={CONVERSATION_WORDS}
        count={conversation === undefined ? undefined : conversationCount(conversation)}
        foldable
      >
        {conversation === undefined ? (
          parts.conversation.standing === HELD_STANDING.NEVER_FAILED ? (
            <MarkRow
              id={OPENS_ROW.ON_GITHUB}
              mark={{ symbol: GLYPH.THREAD, tone: STATUS_TONE.NEUTRAL }}
              title={PULL_REQUEST_READ_WORDS.CONVERSATION_FAILED}
              opens={url}
            />
          ) : (
            <ConversationSkeleton heard={PULL_REQUEST_READ_WORDS.READING_CONVERSATION} />
          )
        ) : conversation.conversation.length === 0 &&
          conversation.earlier === 0 &&
          drafts.length === 0 ? (
          <MarkRow
            id={OPENS_ROW.ON_GITHUB}
            mark={{ symbol: GLYPH.THREAD, tone: STATUS_TONE.NEUTRAL }}
            title={PULL_REQUEST_READ_WORDS.NO_CONVERSATION}
          />
        ) : (
          <>
            {conversation.earlier === 0 ? null : (
              <MarkRow
                id={OPENS_ROW.ON_GITHUB}
                mark={{ symbol: GLYPH.THREAD, tone: STATUS_TONE.NEUTRAL }}
                title={PULL_REQUEST_READ_WORDS.earlierCount(conversation.earlier)}
                opens={url}
              />
            )}
            {conversation.conversation.flatMap((entry) => [
              <ConversationEntryRow
                key={entry.url}
                id={entry.url}
                by={githubFace(entry.by)}
                standing={
                  entry.state === undefined
                    ? undefined
                    : { mark: REVIEW_LOOK[entry.state], words: REVIEW_WORDS[entry.state] }
                }
                at={entry.at}
                now={now}
                words={entry.markdown ?? entry.body}
                open={opened.has(entry.url)}
                repository={agent?.repository}
                onOpenLink={openLink}
                reactions={reactionPills(entry.subject, entry.reactions, writes, false)}
                submenus={reactionMenu(entry.subject, entry.reactions, writes)}
              />,
              // Note that a thread is named by its first comment's page, which no other row shares, and wears the reader's pending replies on it last.
              ...(entry.threads ?? []).flatMap((thread) =>
                threadRow(withPendingReplies(thread, drafts), threadActs(thread)),
              ),
            ])}
            {/* Note that a pending comment starting a thread of its own stands after the conversation, named by its own id, which opens it in place, since it has no page to push until the review is submitted. */}
            {pendingStarts(reviewThreadsOf(conversation.conversation), drafts).flatMap((thread) =>
              threadRow(thread, []),
            )}
          </>
        )}
        {conversation === undefined ? null : (
          <MarkRow
            id={PAGE_ROW.COMMENT}
            mark={{ symbol: GLYPH.COMMENT, tone: STATUS_TONE.NEUTRAL }}
            title={PAGE_ROW_WORDS.COMMENT}
            pushes
          />
        )}
      </ListSection>
    </RowList>,
    <>
      {writing === undefined || !sameKey(writing.on, key) ? null : (
        <ReviewSheet
          key={writing.opening}
          presented
          title={REVIEW_EVENT_WORDS[writing.event]}
          lead={`#${key.number} ${title ?? ""} · ${reviewSubmitLead(pendingCount)}`}
          optional={writing.event === REVIEW_EVENT.COMMENT && pendingCount > 0}
          placeholder={
            writing.event === REVIEW_EVENT.COMMENT && pendingCount > 0
              ? REVIEW_SUBMIT_WORDS.OPTIONAL_PLACEHOLDER
              : REVIEW_ASKS[writing.event].placeholder
          }
          send={REVIEW_EVENT_WORDS[writing.event]}
          busy={reviewing}
          note={
            // Note that a note left by an earlier change, a merge's or an approval's, stays on the page alone; a send from the sheet clears it first, so one standing new is the sheet's own.
            writes.note === undefined || writes.note === writing.noteBefore
              ? undefined
              : [writes.note.words, writes.note.said].filter((part) => part !== undefined).join(" ")
          }
          onSend={(body) =>
            void writes
              .write({ action: PULL_REQUEST_ACTION.SUBMIT_REVIEW, event: writing.event, body })
              .then((went) => {
                if (went) setWriting(undefined);
              })
          }
          onDismiss={() => setWriting(undefined)}
        />
      )}
      <ConfirmAsk
        title={asked?.ask.title ?? MERGE_WORDS.MERGE_QUESTION}
        message={asked?.ask.message ?? `#${key.number} ${title ?? ""}`}
        act={asked?.words ?? ""}
        presented={asks}
        onAct={() => {
          setAsked(undefined);

          if (asked !== undefined && asks) void writes.write(asked.request);
        }}
        onDismiss={() => setAsked(undefined)}
      />
      <ConfirmAsk
        title={DISCARD_REVIEW_WORDS.QUESTION}
        message={DISCARD_REVIEW_WORDS.MESSAGE}
        act={DISCARD_REVIEW_WORDS.ACT}
        destructive
        presented={discardAsks}
        onAct={() => {
          setDiscarding(null);

          if (discardAsks) void writes.write({ action: PULL_REQUEST_ACTION.DISCARD_REVIEW });
        }}
        onDismiss={() => setDiscarding(null)}
      />
      <ConfirmAsk
        title={CLOSE_WORDS.QUESTION}
        message={inQueue ? CLOSE_WORDS.QUEUED : CLOSE_WORDS.UNKNOWN}
        act={PULL_REQUEST_STATE_ACTION_WORDS[PULL_REQUEST_ACTION.CLOSE]}
        destructive
        presented={closeAsks}
        onAct={() => {
          setClosing(undefined);

          if (closeAsks) void writes.write({ action: PULL_REQUEST_ACTION.CLOSE });
        }}
        onDismiss={() => setClosing(undefined)}
      />
    </>,
  );
}
