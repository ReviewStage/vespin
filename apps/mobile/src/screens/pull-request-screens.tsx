import {
  type AgentOverviewPullRequest,
  type CheckSummary,
  type ConversationEntry,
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
import { ORIGIN_ROOT, ORIGIN_WORDS } from "@repo/features/origin-trail-model";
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
  MERGE_WORDS,
  type MergeAction,
  mergeActionFor,
  mergeRequestOf,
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
import { SHOW_LESS_WORDS, SHOW_MORE_WORDS, VERB } from "@repo/features/words";
import type { AppStateSnapshot } from "@repo/host/app-state";
import {
  HELD_STANDING,
  type HeldStanding,
  heldValue,
  taskListStanding,
} from "@repo/host/held-read";
import { WARM_VIEW } from "@repo/host/warm-view";
import {
  AskNote,
  askForName,
  BAR_PRESS_LOOK,
  BAR_TITLE,
  BUZZ,
  barPress,
  buzz,
  CHECK_SUMMARY_LOOK,
  Composer,
  ConfirmAsk,
  ConversationEntryRow,
  ConversationSkeleton,
  EmptyState,
  FabricListSection,
  FabricRowForEach,
  FabricRowList,
  type FieldAct,
  type FieldMenu,
  GLYPH,
  GlassDock,
  type Glyph,
  githubFace,
  type HeadPicker,
  type HeadStack,
  LIST_LOOK,
  LinkRow,
  MarkRow,
  MergeActRow,
  markdownShows,
  OriginStripRow,
  PATH_PART,
  PullRequestHead,
  PullRequestHeadSkeleton,
  REVIEW_LOOK,
  ReviewSheet,
  ROW_ACTION_TONE,
  type RowAction,
  type RowCount,
  Screen,
  SHAKE_UNDO_ACTION,
  STATUS_TONE,
  ThreadRow,
  useColors,
  useComposerField,
  useMinute,
  WORDS_EDGE,
  WordsRow,
  WriteNoteRow,
} from "@repo/ui-native";

import { setStringAsync } from "expo-clipboard";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { useShownAgentRead } from "../agents/use-agent.js";
import { useWorkspaceStepOf } from "../agents/use-messages-made.js";
import { useAppState } from "../host/use-app-state.js";
import { useViewWarmed } from "../host/view-warming.js";
import { useNewestNote } from "../newest-note.js";
import { useOpenDrawnCount } from "../open-drawn.js";
import { openInSafari, useOpenLink } from "../open-link.js";
import { usePullRequestDrawnCount } from "../pull-requests/pull-request-drawn.js";
import { reactionMenu, reactionPills } from "../pull-requests/reaction-menu.js";
import {
  type PullRequestKey,
  type PullRequestWrites,
  type ReviewOptions,
  useConversationOlderPages,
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
import { registerShakeUndo } from "../shake-undo/shake-undo.js";
import { stackBarMenu } from "../stack-bar-menu.js";
import { useSteady } from "../steady.js";
import { useSurfaceOpen } from "../surface-open.js";
import { useScreenActivity } from "../system-activity/use-system-activity.js";
import { useOnOwnTab } from "../tab-route.js";
import { LinkWorkspace } from "../tasks/link-standings.js";
import { useAgentPullRequestLines, useAgentRow } from "../tasks/task-windows.js";
import {
  useAgentOriginTrail,
  useListedPullRequestOpener,
  useOriginMessage,
} from "../tasks/use-origin-trail.js";
import { useBarRoom } from "../use-bar-room.js";
import { useDictation } from "../use-dictation.js";

const MENU_WORDS = {
  MORE: "More",
  STATE: "Pull request",
  COPY_GITHUB_LINK: "Copy GitHub link",
  OPEN_ON_GITHUB: "Open on GitHub",
} as const;

const OPENS_ROW = { ON_GITHUB: "on-github" } as const;

const OLDER_ROW = "older-entries";

const SENTENCE_PART = " · ";

const CONVERSATION_WORDS = "Conversation";

const PAGE_ROW = {
  CHECKS: "checks",
  CHAPTERS: "chapters",
  FILES: "files",
} as const;

const PAGE_ROW_WORDS = {
  CHECKS: "Checks",
  CHAPTERS: CHAPTERS_WORDS.CHAPTERS,
  FILES_CHANGED: "Files changed",
} as const;

const COMMENT_WORDS = "Comment";

function useOriginSection({
  openerId,
  repository,
  number,
  openedAt,
  openLink,
}: {
  readonly openerId: string | undefined;
  readonly repository: string;
  readonly number: number;
  readonly openedAt: number | undefined;
  readonly openLink: (href: string) => void;
}): ReactNode {
  const listed = useListedPullRequestOpener(repository, number, openerId === undefined);
  const held = useAgentOriginTrail(openerId ?? listed);
  const stepOf = useWorkspaceStepOf();
  const from = held?.trail.root?.kind === ORIGIN_ROOT.MESSAGE ? held.trail.root.from : undefined;
  const message = useOriginMessage(from);

  const workspace = held === undefined ? undefined : stepOf(held.workspaceId);

  if (held === undefined || workspace === undefined) return null;

  return (
    <FabricListSection title={ORIGIN_WORDS.TITLE}>
      <OriginStripRow
        trail={held.trail}
        workspace={workspace}
        endedAt={openedAt}
        endedWords={ORIGIN_WORDS.OPENED}
        message={message}
        onOpenLink={openLink}
      />
    </FabricListSection>
  );
}

function gitHubPullRequestUrl(key: PullRequestKey): string {
  return gitHubPageLink({
    kind: GITHUB_PAGE.PULL_REQUEST,
    repository: key.repository,
    number: key.number,
  });
}

function copyLink(url: string): void {
  setStringAsync(url)
    .then(() => buzz(BUZZ.LIGHT))
    .catch((cause: unknown) => {
      console.error("The pull request's link could not be copied.", cause);
      buzz(BUZZ.ERROR);
    });
}

interface MergeAsk {
  readonly title: string;
  readonly message?: string | undefined;
}

const MERGE_ASK: MergeAsk = { title: MERGE_WORDS.MERGE_QUESTION };

interface MergeLook {
  readonly prominent: boolean;
  readonly ask: MergeAsk | undefined;
}

const MERGE_LOOK = {
  [MERGE_ACTION.MERGE]: { prominent: true, ask: MERGE_ASK },
  [MERGE_ACTION.ENABLE_AUTO_MERGE]: { prominent: false, ask: MERGE_ASK },
  [MERGE_ACTION.MERGE_WHEN_READY]: { prominent: true, ask: MERGE_ASK },
  [MERGE_ACTION.DISABLE_AUTO_MERGE]: { prominent: false, ask: undefined },
  [MERGE_ACTION.DEQUEUE]: {
    prominent: false,
    ask: { title: MERGE_WORDS.DEQUEUE_QUESTION, message: QUEUE_WARNING },
  },
} as const satisfies Record<Exclude<MergeAction, typeof MERGE_ACTION.BYPASS>, MergeLook>;

interface ShownPress {
  readonly words: string;
  readonly prominent: boolean;
  readonly disabled: boolean;
  readonly ask: MergeAsk | undefined;
  readonly request: PullRequestActionRequest;
}

interface AskedPress {
  readonly action: MergeAction;
  readonly request: PullRequestActionRequest;
  readonly words: string;
  readonly ask: MergeAsk;
}

function toggled(set: ReadonlySet<string>, id: string): ReadonlySet<string> {
  const next = new Set(set);

  if (!next.delete(id)) next.add(id);

  return next;
}

function offeredActionOf(
  pullRequest: AgentOverviewPullRequest | undefined,
): MergeAction | undefined {
  return pullRequest !== undefined && isLivePullRequest(pullRequest)
    ? mergeActionFor(pullRequest)
    : undefined;
}

function shownPressOf(
  pullRequest: AgentOverviewPullRequest | undefined,
  method: MergeMethod | undefined,
  pending: PullRequestWrites["pending"],
): ShownPress | undefined {
  const action = offeredActionOf(pullRequest);

  if (action === undefined || action === MERGE_ACTION.BYPASS) return undefined;
  const merge = mergeRequestOf(action, method, pullRequest?.merging?.headSha ?? "");

  if (merge === undefined) return undefined;
  const look = MERGE_LOOK[action];
  const busy = isMergeWrite(pending) ? pending : undefined;

  return {
    words: busy === undefined ? merge.words : MERGE_BUSY_WORDS[busy],
    prominent: look.prominent,
    disabled: pending !== undefined,
    ask: look.ask,
    request: merge.request,
  };
}

function methodsOffered(pullRequest: AgentOverviewPullRequest | undefined): readonly MergeMethod[] {
  const live = pullRequest !== undefined && isLivePullRequest(pullRequest);
  const action = live ? mergeActionFor(pullRequest) : undefined;
  const chooses = action === MERGE_ACTION.MERGE || action === MERGE_ACTION.ENABLE_AUTO_MERGE;

  return chooses ? (pullRequest?.merging?.methods ?? []) : [];
}

const VIEWED_WORD = "viewed";

const NONE_VIEWED: (path: string) => boolean = () => false;

function viewedRowCount(viewed: number, total: number, heard: string): RowCount {
  const words = formatCount(total);

  if (viewed === 0) return { words, tone: STATUS_TONE.NEUTRAL, heard };

  return {
    words: `${formatCount(viewed)}/${words} ${VIEWED_WORD}`,
    tone: STATUS_TONE.NEUTRAL,
    heard: `${formatCount(viewed)} of ${heard} ${VIEWED_WORD}`,
  };
}

function filesRowCount(
  published: number | undefined,
  held: PullRequestChangesHeld | undefined,
  viewed: (path: string) => boolean,
): RowCount | undefined {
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

const CHAPTERS_ROW_HEARD = {
  GENERATING: "generating",
  FAILED: "failed",
  STALE: "out of date",
} as const;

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

interface ChangesRowsProps {
  readonly chapters: PullRequestChapters;
  readonly headSha: string | undefined;
  readonly published: number | undefined;
  readonly held: PullRequestChangesHeld | undefined;
  readonly viewed: (path: string) => boolean;
}

function ChangesRows({ chapters, headSha, published, held, viewed }: ChangesRowsProps) {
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

function ViewedChangesRows({
  pullRequestKey,
  ...rows
}: Omit<ChangesRowsProps, "viewed"> & { readonly pullRequestKey: PullRequestKey }) {
  const { viewed } = usePullRequestViewed(pullRequestKey);

  return <ChangesRows {...rows} viewed={viewed} />;
}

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
      { ...said(VERB.TRY_AGAIN, GLYPH.RETRY), disabled: false, onPress: options.retry },
    ];
  }

  if (options.read.standing === HELD_STANDING.NEVER) {
    return [said(REVIEW_PICKER_WORDS.READING, GLYPH.WAIT)];
  }

  return offered === 0 ? [said(none, GLYPH.NOT_FOUND)] : [];
}

function headPickersOf(
  pullRequest: AgentOverviewPullRequest,
  options: ReviewOptions,
  write: (request: PullRequestActionRequest) => void,
  busy: boolean,
): { readonly reviewer?: HeadPicker | undefined; readonly label: HeadPicker } {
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
    menu: busy
      ? undefined
      : {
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
          actions: pickerNote(
            options,
            users.length + teams.length,
            REVIEW_PICKER_WORDS.NO_REVIEWERS,
          ),
        },
  };

  const label: HeadPicker = {
    label: REVIEW_PICKER_WORDS.LABEL,
    menu: busy
      ? undefined
      : {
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

  return isLivePullRequest(pullRequest) ? { reviewer, label } : { label };
}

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
        onPress: () => {
          if (entry.number !== number) open(entry);
        },
      })),
    },
  };
}

const STATE_ACTION_GLYPHS = {
  [PULL_REQUEST_ACTION.READY_FOR_REVIEW]: GLYPH.PULL_REQUEST,
  [PULL_REQUEST_ACTION.CONVERT_TO_DRAFT]: GLYPH.PULL_REQUEST_DRAFT,
  [PULL_REQUEST_ACTION.CLOSE]: GLYPH.PULL_REQUEST_CLOSED,
  [PULL_REQUEST_ACTION.REOPEN]: GLYPH.PULL_REQUEST,
} as const satisfies Record<PullRequestStateAction, Glyph>;

interface StateChange {
  readonly action: PullRequestStateAction;
  readonly disabled: boolean;
  readonly onPress: () => void;
}

const DESCRIPTION_WORDS = "Description";

const REVIEW_ASKS = {
  [REVIEW_EVENT.REQUEST_CHANGES]: { placeholder: REVIEW_SUBMIT_WORDS.CHANGES_PLACEHOLDER },
  [REVIEW_EVENT.COMMENT]: { placeholder: "Write your review comment" },
} as const;

type WordedReview = keyof typeof REVIEW_ASKS;

interface ReviewWriting {
  readonly event: WordedReview;
  readonly opening: number;
  readonly noteBefore: PullRequestWrites["note"];
}

interface ReviewPress {
  readonly busy: boolean;
  readonly pending: number;
  readonly onApprove: () => void;
  readonly onWords: (event: WordedReview) => void;
  readonly onDiscard: (() => void) | undefined;
}

function reviewItem(
  { busy, pending, onApprove, onWords, onDiscard }: ReviewPress,
  colors: ReturnType<typeof useColors>,
) {
  const look = barPress(pending > 0 ? BAR_PRESS_LOOK.PROMINENT : BAR_PRESS_LOOK.PLAIN, colors);

  const label =
    pending === 0 ? REVIEW_SUBMIT_WORDS.REVIEW : `${REVIEW_SUBMIT_WORDS.REVIEW} · ${pending}`;

  const heard =
    pending === 0
      ? REVIEW_SUBMIT_WORDS.REVIEW
      : `${REVIEW_SUBMIT_WORDS.REVIEW}, ${pendingCommentsWords(pending)}`;

  return busy ? (
    <Stack.Toolbar.Button
      key="review"
      {...look}
      disabled
      accessibilityLabel={heard}
      onPress={() => undefined}
    >
      {label}
    </Stack.Toolbar.Button>
  ) : (
    <Stack.Toolbar.Menu key="review" {...look} accessibilityLabel={heard}>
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
  );
}

function PullRequestToolbar({
  url,
  review,
}: {
  readonly url: string | undefined;
  readonly review: ReviewPress | undefined;
}) {
  const colors = useColors();
  const press = useSteady(review);

  const items = useMemo(
    () => [
      press === undefined ? null : reviewItem(press, colors),
      stackBarMenu(
        {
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
        },
        "more",
      ),
    ],
    [press, url, colors],
  );

  return <Stack.Toolbar placement="right">{items}</Stack.Toolbar>;
}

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
    agent?: string;
  }>();

  const key: PullRequestKey = {
    workspaceId: workspace,
    repository: `${owner}/${name}`,
    number: Number(number),
  };

  return (
    <PullRequestPage key={iosRepositoryPullRequestRoute(key)} pullRequest={key} agentId={agent} />
  );
}

function selectListStanding(state: AppStateSnapshot): HeldStanding {
  return taskListStanding(state.tasks);
}

export function AgentPullRequestScreen() {
  const { id = "", number = "" } = useLocalSearchParams<{ id: string; number: string }>();
  const pulled = Number(number);
  const { agent, settled } = useShownAgentRead(id);
  const lines = useAgentPullRequestLines(id);
  const listStanding = useAppState(selectListStanding);
  const live = listStanding === HELD_STANDING.LIVE;
  const numbered = lines.filter((each) => each.number === pulled);
  const named = numbered.length === 1 || live;

  const [held, setHeld] = useState<
    { readonly id: string; readonly number: number; readonly key: PullRequestKey } | undefined
  >(undefined);

  const stands = held !== undefined && held.id === id && held.number === pulled;

  const resolved = named
    ? iosAgentPullRequestOf(agent, agentMarkedPullRequest(numbered), pulled)
    : undefined;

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

  return (
    <PullRequestPage key={iosRepositoryPullRequestRoute(key)} pullRequest={key} agentId={id} />
  );
}

type SaidThread = {
  readonly thread: ReviewThread;
  readonly first: ReviewThread["comments"][number];
  readonly acts: readonly RowAction[];
};

type SaidRow = SaidThread | { readonly entry: ConversationEntry };

function saidThread(thread: ReviewThread, acts: readonly RowAction[]): readonly SaidThread[] {
  const [first] = thread.comments;

  return first === undefined ? [] : [{ thread, first, acts }];
}

function saidKey(said: SaidRow): string {
  return "thread" in said ? said.first.url : (said.entry.id ?? said.entry.url);
}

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
  const barRoom = useBarRoom();
  const openLink = useOpenLink(key.workspaceId);
  const agent = useAgentRow(id);

  const listed = useAgentPullRequestLines(id).find((line) =>
    samePullRequest(line.url, gitHubPullRequestUrl(key)),
  );

  const parts = usePullRequestParts(key);
  const { workspaceId, repository, number } = key;

  useViewWarmed(
    useMemo(
      () => ({ kind: WARM_VIEW.PULL_REQUEST, workspaceId, repository, number }),
      [workspaceId, repository, number],
    ),
  );
  const retry = usePullRequestRetry(key);
  const rereadMarks = usePullRequestViewedRefresh(key);
  const writes = usePullRequestWrites(key);
  const commentWrites = usePullRequestWrites(key);
  const reviewOptions = useReviewOptions(key);
  const chapters = usePullRequestChapters(key);
  const [chosen, setChosen] = useState<MergeMethod | undefined>(undefined);
  const [unfolded, setUnfolded] = useState(false);
  const [opened, setOpened] = useState<ReadonlySet<string>>(() => new Set());
  const now = useMinute();
  const [asked, setAsked] = useState<AskedPress | undefined>(undefined);
  const [writing, setWriting] = useState<ReviewWriting | undefined>(undefined);
  const pullRequest = heldValue(parts.pullRequest)?.pullRequest ?? undefined;
  const held = usePullRequestChangesHeld(key);
  const checks = heldValue(parts.checks)?.pullRequest?.checks;
  const conversation = heldValue(parts.conversation)?.pullRequest ?? undefined;
  const older = useConversationOlderPages(key, conversation);
  const [pagedBack, setPagedBack] = useState(false);

  if (older !== undefined && !pagedBack) setPagedBack(true);

  const origin = useOriginSection({
    openerId: agent?.id,
    repository: key.repository,
    number: key.number,
    openedAt: pullRequest?.createdAt,
    openLink,
  });

  const pendingReview = conversation?.pendingReview ?? null;
  const pendingCount = pendingReview?.comments ?? 0;

  const comment = useComposerField(
    (body) => commentWrites.write({ action: PULL_REQUEST_ACTION.COMMENT, body }),
    commentWrites.pending !== undefined,
  );

  const dictated = useDictation(comment.words, comment.onWords);
  const commentNote = useNewestNote([commentWrites.note?.words, dictated.note]);

  const discardable = parts.conversation.standing === HELD_STANDING.LIVE && pendingReview !== null;

  const reviewing =
    writes.pending !== undefined || parts.conversation.standing !== HELD_STANDING.LIVE;

  const [discarding, setDiscarding] = useState<typeof pendingReview>(null);
  const discardAsks = discardable && discarding !== null && discarding === pendingReview;

  const methods = pullRequest?.merging?.methods ?? [];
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

  const [retitled, setRetitled] = useState<string | undefined>(undefined);
  const shownTitle = retitled ?? title;
  const [closing, setClosing] = useState(false);
  const asks = asked !== undefined && asked.action === offered;
  const open = pullRequest?.state === PULL_REQUEST_STATE.OPEN;
  const inQueue = open && queued !== null;

  const mayBeQueued =
    inQueue ||
    (open &&
      (pullRequest?.merging === undefined || parts.pullRequest.standing !== HELD_STANDING.LIVE));

  const closeAsks = closing && open;

  useEffect(() => {
    if (asked !== undefined && !asks) setAsked(undefined);
  }, [asked, asks]);
  useEffect(() => {
    if (closing && !closeAsks) setClosing(false);
  }, [closing, closeAsks]);
  useEffect(() => {
    if (discarding !== null && !discardAsks) setDiscarding(null);
  }, [discarding, discardAsks]);

  const close = () =>
    void writes.write({ action: PULL_REQUEST_ACTION.CLOSE }).then((went) => {
      if (!went) return;

      registerShakeUndo(SHAKE_UNDO_ACTION.CLOSE_PULL_REQUEST, () => {
        void writes.write({ action: PULL_REQUEST_ACTION.REOPEN });
      });
    });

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
        setClosing(true);
      } else {
        close();
      }
    },
  }));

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
                setRetitled(kept);
                void writes
                  .write({ action: PULL_REQUEST_ACTION.EDIT_TITLE, title: kept })
                  .finally(() => setRetitled(undefined));
              },
            }),
        };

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
  const barTitle = path.join(PATH_PART);

  const barOptions = useMemo(
    () => ({
      title: barTitle,
      headerTitleStyle: { ...BAR_TITLE.PATH, color: colors.TEXT_MUTED },
    }),
    [barTitle, colors],
  );

  const page = (view: ReactNode, asks?: ReactNode, composes = false) => (
    <LinkWorkspace id={key.workspaceId}>
      {bar}
      {composes ? (
        <GlassDock
          bar={
            <Composer
              placeholder={COMMENT_WORDS}
              {...comment}
              dictation={dictated.dictation}
              head={commentNote === undefined ? undefined : <AskNote words={commentNote} />}
            />
          }
        >
          {view}
        </GlassDock>
      ) : (
        view
      )}
      {asks}
    </LinkWorkspace>
  );

  const bar = (
    <>
      <Stack.Screen options={barOptions} />
      <PullRequestToolbar
        url={url}
        review={
          pullRequest === undefined
            ? undefined
            : {
                busy: reviewing,
                pending: pendingCount,
                onDiscard: discardable ? () => setDiscarding(pendingReview) : undefined,
                onApprove: () =>
                  void writes.write({
                    action: PULL_REQUEST_ACTION.SUBMIT_REVIEW,
                    event: REVIEW_EVENT.APPROVE,
                    body: "",
                  }),
                onWords: (event) =>
                  setWriting({
                    event,
                    opening: (writing?.opening ?? 0) + 1,
                    noteBefore: writes.note,
                  }),
              }
        }
      />
    </>
  );

  const readFailed = parts.pullRequest.standing === HELD_STANDING.NEVER_FAILED;

  if ((title === undefined || state === undefined) && readFailed) {
    return page(
      <Screen>
        <EmptyState
          title={PULL_REQUEST_READ_WORDS.FAILED}
          symbol={GLYPH.FAILED}
          readFailed
          retry={() => void retry()}
        />
      </Screen>,
    );
  }

  const reading = parts.pullRequest.standing === HELD_STANDING.NEVER;

  const action = pullRequest === undefined ? undefined : mergeActionFor(pullRequest);

  const summary =
    checks === undefined
      ? (pullRequest?.merging?.checks ?? listed?.checks)
      : checksSummaryOf(checks);

  const description = pullRequest?.body ?? "";
  const unresolvedCount = conversation === undefined ? 0 : unresolvedThreadCount(conversation);
  const unresolved = unresolvedCount === 0 ? undefined : unresolvedWords(unresolvedCount);
  const described = markdownShows(description, { githubWords: true });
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

  const pushes = new Map<string, string>([
    [PAGE_ROW.CHECKS, iosPullRequestChecksRoute(key)],
    [PAGE_ROW.CHAPTERS, iosPullRequestChaptersRoute(key)],
    [PAGE_ROW.FILES, iosPullRequestFilesRoute(key)],
  ]);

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

  const drafts = conversation?.pendingReview?.drafts ?? [];
  const pendingIds = new Set(drafts.map((draft) => draft.id));

  const threadRow = ({ thread, first, acts }: SaidThread) => {
    const pending = pendingIds.has(first.url);

    return (
      <ThreadRow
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
      />
    );
  };

  const said: readonly SaidRow[] =
    conversation === undefined
      ? []
      : [
          ...conversation.conversation.flatMap((entry): readonly SaidRow[] => [
            { entry },
            ...(entry.threads ?? []).flatMap((thread) =>
              saidThread(withPendingReplies(thread, drafts), threadActs(thread)),
            ),
          ]),
          ...pendingStarts(reviewThreadsOf(conversation.conversation), drafts).flatMap((thread) =>
            saidThread(thread, []),
          ),
        ];

  const headPickers =
    pullRequest === undefined
      ? undefined
      : headPickersOf(
          pullRequest,
          reviewOptions,
          (request) => void writes.write(request),
          writes.pending !== undefined,
        );

  return page(
    <FabricRowList
      look={LIST_LOOK.PLAIN}
      bar={barRoom}
      headersPin
      holdsRows={pagedBack}
      onSelect={(row) => {
        const route = pushes.get(row);

        const thread = threadRoutes.get(row);

        if (route !== undefined) {
          router.push(onOwnTab(route));
        } else if (thread !== undefined) {
          router.push(onOwnTab(thread));
        } else if (row === OPENS_ROW.ON_GITHUB) {
          openInSafari(url);
        } else if (row === OLDER_ROW) {
          older?.onRetry();
        } else {
          setOpened((was) => toggled(was, row));
        }
      }}
      onRefresh={async () => {
        await Promise.all([retry(), held === undefined ? undefined : rereadMarks()]);
      }}
    >
      <FabricListSection>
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
            state={state}
            queued={queued !== null || (pullRequest === undefined && listed?.queued === true)}
            stateLabel={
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
            reviewerPicker={headPickers?.reviewer}
            labelPicker={headPickers?.label}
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
                  action: offered,
                  request: press.request,
                  words: press.words,
                  ask: press.ask,
                });
              }
            }}
          />
        )}
      </FabricListSection>
      {origin}
      {described ? (
        <FabricListSection title={DESCRIPTION_WORDS} foldable>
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
        </FabricListSection>
      ) : null}
      <FabricListSection>
        <MarkRow
          id={PAGE_ROW.CHECKS}
          mark={{ symbol: GLYPH.CHECKS, tone: STATUS_TONE.NEUTRAL }}
          title={PAGE_ROW_WORDS.CHECKS}
          count={checksRowCount(summary, checks)}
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
      </FabricListSection>
      <FabricListSection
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
            {conversation.earlier === 0 ? null : older === undefined ? (
              <MarkRow
                id={OPENS_ROW.ON_GITHUB}
                mark={{ symbol: GLYPH.THREAD, tone: STATUS_TONE.NEUTRAL }}
                title={PULL_REQUEST_READ_WORDS.earlierCount(conversation.earlier)}
                opens={url}
                rule={false}
              />
            ) : (
              <MarkRow
                id={OLDER_ROW}
                mark={{ symbol: GLYPH.THREAD, tone: STATUS_TONE.NEUTRAL }}
                title={
                  older.failed
                    ? PULL_REQUEST_READ_WORDS.EARLIER_FAILED
                    : older.reading
                      ? PULL_REQUEST_READ_WORDS.READING_EARLIER
                      : PULL_REQUEST_READ_WORDS.earlierToRead(conversation.earlier)
                }
                onShown={older.onRead}
                rule={false}
              />
            )}
            <FabricRowForEach data={said} keyOf={saidKey}>
              {(each) =>
                "thread" in each ? (
                  threadRow(each)
                ) : (
                  <ConversationEntryRow
                    id={each.entry.url}
                    by={githubFace(each.entry.by)}
                    standing={
                      each.entry.state === undefined
                        ? undefined
                        : {
                            mark: REVIEW_LOOK[each.entry.state],
                            words: REVIEW_WORDS[each.entry.state],
                          }
                    }
                    at={each.entry.at}
                    now={now}
                    words={each.entry.markdown ?? each.entry.body}
                    open={opened.has(each.entry.url)}
                    repository={agent?.repository}
                    onOpenLink={openLink}
                    reactions={reactionPills(
                      each.entry.subject,
                      each.entry.reactions,
                      writes,
                      false,
                    )}
                    submenus={reactionMenu(each.entry.subject, each.entry.reactions, writes)}
                  />
                )
              }
            </FabricRowForEach>
          </>
        )}
      </FabricListSection>
    </FabricRowList>,
    <>
      {writing === undefined ? null : (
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
          setClosing(false);

          if (closeAsks) close();
        }}
        onDismiss={() => setClosing(false)}
      />
    </>,
    true,
  );
}
