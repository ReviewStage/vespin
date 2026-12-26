import { AGENT_CALL_FAILURE, type AgentCallFailure } from "@repo/features/agent-view";
import {
  type AgentOverviewChecks,
  type AgentOverviewConversation,
  type AgentOverviewPullRequest,
  type AgentPullRequest,
  CHECK_STATE,
  CHECK_SUMMARY,
  type CheckState,
  CONVERSATION_ENTRY,
  type ConversationEntry,
  DEPLOYMENT_STATE,
  type DeploymentState,
  type GitHubPerson,
  type PendingReviewComment,
  PULL_REQUEST_STATE,
  type PullRequestCheck,
  type PullRequestDeployment,
  type PullRequestLabel,
  type PullRequestReviewer,
  type ReactionGroup,
  type ReviewThread,
} from "@repo/features/agent-wire";
import { PULL_REQUEST_THREAD_VIEW, type PullRequestThreadView } from "@repo/features/link-grammar";
import { type LinkStanding, PULL_REQUEST_MOMENT } from "@repo/features/link-standing-model";
import { formatCount } from "@repo/features/number-format";
import { pendingThreadsOf } from "@repo/features/pending-review";
import { chapterPaths, chapterViewed } from "@repo/features/pull-request-chapters";
import { CHAPTERS_SHOWN, chaptersShown } from "@repo/features/pull-request-chapters-shown";
import {
  CHECK_WORDS,
  checksCountOf,
  checksSummaryOf,
  conversationCount,
  moreRepliesWords,
  PULL_REQUEST_READ_WORDS,
  reviewersOf,
  THREAD_STATE_WORDS,
  threadLineSpan,
  threadStateWords,
} from "@repo/features/pull-request-model";
import type { RepositoryPullRequestParams } from "@repo/features/pull-request-view";
import type { FailureSurface } from "@repo/features/shown-failure";
import { FAILURE_CONDITION, FAILURE_SURFACE } from "@repo/features/shown-failure";
import { otherRepositoryPullRequests } from "@repo/features/task-agents-model";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import { INLINE_DIFF } from "@repo/settings/diff-view";
import { APP_COMMAND, type KeyedCommand } from "@repo/settings/shortcuts";
import {
  BUTTON_VARIANT,
  ButtonLink,
  CARD_CORNER,
  CARD_ELEMENT,
  CARD_LOOK,
  CARD_PADDING,
  Card,
  CHIP_LOOK,
  CHOICE_BAR_FOLD,
  CHOICE_BAR_LOOK,
  Chip,
  ChipCount,
  ChipName,
  ChoiceBar,
  type ChoiceItem,
  Comment,
  CornerDot,
  type CountPart,
  CountParts,
  checksCount,
  DETAIL_PAGE_INSET,
  DetailPage,
  EditedMark,
  EmptyState,
  ErrorState,
  Fill,
  GAP,
  GROUP_HEADING,
  GROUP_LOOK,
  GroupHeader,
  IconButton,
  LAYOUT_ELEMENT,
  LINE_BUTTON_LOOK,
  LIST_DENSITY,
  LIST_VARIANT,
  LineButton,
  List,
  ListRow,
  linesCount,
  MENU_DETAIL,
  MENU_ITEM_MARK,
  MoreButton,
  moreLabel,
  OneLine,
  OutsideLink,
  PAGE_FRAME,
  PaneBar,
  SCROLL_GUTTER,
  ScrollArea,
  SKELETON_KIND,
  Skeleton,
  SkeletonRegion,
  SPINNER_SIZE,
  SPLIT_BUTTON_WIDTH,
  SpinnerRegion,
  SpinnerRing,
  STATUS_TONE,
  Stack,
  TEXT_ELEMENT,
  TEXT_FONT,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
  TIME_LOOK,
  Time,
  Tooltip,
  useMenu,
  useMinute,
  useNearView,
} from "@repo/ui";
import { actorName } from "@repo/ui/actor-model";
import { renderedAddresses, renderingText } from "@repo/ui/github-rendering";
import {
  ExternalLinkIcon,
  GLYPH,
  MessagesSquareIcon,
  RotateCwIcon,
  ScanSearchIcon,
  SlidersHorizontalIcon,
  TriangleAlertIcon,
  XIcon,
} from "@repo/ui/icons";
import { landedMark } from "@repo/ui/landed";
import { LazyBoundary } from "@repo/ui/lazy-boundary";
import {
  VIRTUAL_ROWS_ANCHOR,
  type VirtualRowPlace,
  VirtualRows,
  type VirtualRowsHandle,
} from "@repo/ui/virtual-rows";
import {
  type ComponentProps,
  createContext,
  lazy,
  type ReactNode,
  type RefObject,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { ACTOR_SIZE, ActorMark, ActorRef, BotBadge, commentAuthor } from "../actor-ref.js";
import { appPlatform } from "../app-platform.js";
import { commandAction, PANEL_COMMAND } from "../command-items.js";
import { useGitHubLinkCopy } from "../copy-feedback.js";
import { ActionMenu, type MenuAction } from "../desktop/action-menu.js";
import { PanelHeadRoomContext } from "../desktop/panel-head-room.js";
import {
  type HandTabActions,
  HandTabActionsContext,
  handedBarMenu,
  type TabActionGroups,
  useHandedTabActions,
} from "../desktop/strip-tabs.js";
import { failureShown, unreadShown } from "../failure-report.js";
import { useFindOpen } from "../find-in-tab.js";
import {
  type LiveReadHeld,
  repositoryPullRequestChecksQuery,
  repositoryPullRequestConversationQuery,
  repositoryPullRequestPublishedQuery,
  repositoryPullRequestQuery,
  useLiveRead,
} from "../live-reads.js";
import { ofRepository } from "../places/pull-request-beside.js";
import { scrollerOf } from "../scroll-within.js";
import { SHELL_ROOM } from "../shell-room.js";
import {
  placedSubject,
  SHORTCUT_PLACE,
  SHORTCUT_SUBJECT,
  type ShortcutSubject,
  shortcutSubject,
  useShortcutTarget,
} from "../shortcut-target.js";
import { ShellRoomContext, usePhoneRoom } from "../stage-room.js";
import { useToast } from "../toast.js";
import { type FindRow, useVirtualFind } from "../virtual-find.js";
import {
  AgentChangesTab,
  type ChangesReads,
  type ChangesReveal,
  type ChangesThreads,
  THREAD_PLACE,
  type ThreadPlace,
  useChangesReads,
} from "./agent-changes-tab.js";
import { pullRequestNumberLabel } from "./agent-model.js";
import {
  AnnotationCard,
  AnnotationComment,
  AnnotationComments,
  type AnnotationReply,
} from "./annotation-card.js";
import { threadPreview } from "./changes-model.js";
import { type ChaptersRead, useChaptersRead } from "./chapters-read.js";
import { CommentTools } from "./comment-menu.js";
import {
  type ConversationFiltersControl,
  type ConversationHidden,
  conversationHidden,
  filteredConversation,
  useConversationFilters,
} from "./conversation-filters.js";
import { DiffListTopRoomContext } from "./diff-list.js";
import { PierreDiff, useDiffLook } from "./file-diff.js";
import type { TreeShown } from "./file-view.js";
import { type EditedGitHubBody, useGitHubEditHistory } from "./github-edit-history.js";
import { MergeControl, MergeStatus } from "./merge-box.js";
import { OpenFileTabProvider } from "./open-file-tab.js";
import { OpenOnGitHubButton } from "./open-on-github-button.js";
import {
  PENDING_WORDS,
  type PendingActs,
  PendingComment,
  type PendingComments,
  PendingCommentsProvider,
  PendingSurfaceProvider,
  PendingWords,
  usePendingActs,
  usePendingComment,
  usePendingThread,
} from "./pending-comments.js";
import { ANCHOR_KIND, anchorIn } from "./pull-request-anchors.js";
import { PullRequestBranches } from "./pull-request-branches.js";
import { CheckLead, CheckList, CheckRow } from "./pull-request-check-rows.js";
import {
  type PullRequestComment,
  PullRequestCommentBox,
  usePullRequestComment,
} from "./pull-request-comment-box.js";
import { PullRequestDescription } from "./pull-request-description.js";
import { PullRequestLabels } from "./pull-request-labels.js";
import { PullRequestOrigin } from "./pull-request-origin.js";
import { HeaderReviewers, OpenedLine, ReviewStanding, useNamer } from "./pull-request-people.js";
import {
  LabelPicker,
  type PullRequestPicks,
  ReviewerPicker,
  type ReviewOptions,
  usePullRequestPicks,
  useReviewOptions,
} from "./pull-request-pickers.js";
import {
  EntryPictures,
  type GitHubPictureScope,
  usePictureDrawer,
} from "./pull-request-pictures.js";
import { Reactions } from "./pull-request-reactions.js";
import { PullRequestReview } from "./pull-request-review.js";
import { Section, type SectionFold } from "./pull-request-section.js";
import {
  type PullRequestSource,
  PullRequestSourceProvider,
  usePullRequestSourceOf,
} from "./pull-request-source.js";
import { PullRequestStack } from "./pull-request-stack.js";
import { useTaskTicks } from "./pull-request-task-ticks.js";
import {
  ThreadReply,
  ThreadResolve,
  ThreadWritesProvider,
  useThreadControls,
} from "./pull-request-thread-actions.js";
import {
  PullRequestStateMenu,
  PullRequestTitle,
  PullRequestTitleLine,
  PullRequestUnreachable,
  PullRequestWriteNote,
  type PullRequestWrites,
  type ReadAgain,
  usePullRequestWrites,
  WritePlaceProvider,
} from "./pull-request-writes.js";
import { repeatKeys } from "./repeat-keys.js";
import { PULL_REQUEST_VIEW, type PullRequestView } from "./task-tab-model.js";
import {
  THREAD_REVEAL_WORDS,
  type ThreadLanding,
  ThreadLandingProvider,
  useLandedEntry,
  useLandedThread,
  useWindowThreadReveal,
} from "./thread-reveal.js";
import { type GitHubPictureDrawer, GitHubWords } from "./transcript-blocks.js";
import { pullRequestAt } from "./use-agent-pull-request.js";
import type { AgentsControl } from "./use-agents.js";
import { type ConversationOlder, useConversationOlder } from "./use-conversation-older.js";
import { usePlaceStanding } from "./use-link-standing.js";
import { linkPressOf, type OpenHere, OpenHereFirst, useOpenLink } from "./use-open-link.js";

let chaptersTabLanded = false;

const CHAPTERS_TAB = lazy(() =>
  import("./agent-chapters-tab.js").then((loaded) => {
    chaptersTabLanded = true;

    return { default: loaded.AgentChaptersTab };
  }),
);

const chaptersTabLoaded = (): boolean => chaptersTabLanded;

const VIEW_CLASS =
  "pull-request-view [--ui-scroll-band:var(--pull-request-band)] [&[hidden]]:hidden";

const PULL_REQUEST_WORDS = {
  READING: PULL_REQUEST_READ_WORDS.READING,
  READING_CHECKS: PULL_REQUEST_READ_WORDS.READING_CHECKS,
  READING_DESCRIPTION: "Loading description",
  READING_CONVERSATION: PULL_REQUEST_READ_WORDS.READING_CONVERSATION,
  READING_CHAPTERS: "Loading chapters",
  FAILED: PULL_REQUEST_READ_WORDS.FAILED,
  CHECKS_FAILED: PULL_REQUEST_READ_WORDS.CHECKS_FAILED,
  CONVERSATION_FAILED: PULL_REQUEST_READ_WORDS.CONVERSATION_FAILED,
  NO_PULL_REQUEST: PULL_REQUEST_READ_WORDS.NO_PULL_REQUEST,
  PREVIEW: "Preview",
  PREVIEWS: "Preview deployments",
  NO_DESCRIPTION: "No description provided.",
  NO_CHECKS: PULL_REQUEST_READ_WORDS.NO_CHECKS,
  NO_CONVERSATION: PULL_REQUEST_READ_WORDS.NO_CONVERSATION,
  NO_MATCHING: "No matching comments.",
  READING_EARLIER: PULL_REQUEST_READ_WORDS.READING_EARLIER,
  EARLIER_FAILED: PULL_REQUEST_READ_WORDS.EARLIER_FAILED,
  earlierToRead: PULL_REQUEST_READ_WORDS.earlierToRead,
  HIDE_BOTS: "Hide bots",
  HIDE_RESOLVED: "Hide resolved",
  VIEW_OPTIONS: "View options",
  FILTERED: "Filtered",
  earlier: PULL_REQUEST_READ_WORDS.earlierCount,
  moreReplies: moreRepliesWords,
  commentCount: PULL_REQUEST_READ_WORDS.commentCount,
  RESOLVED: THREAD_STATE_WORDS.RESOLVED,
  OUTDATED: THREAD_STATE_WORDS.OUTDATED,
  THREAD: "Review thread",
  BY: "by",
  LEFT: "left",
  total: (additions: number, deletions: number) =>
    `+${formatCount(additions)} −${formatCount(deletions)} total`,
} as const;

function threadLines(
  thread: Pick<ReviewThread, "line" | "startLine" | "originalLine" | "originalStartLine">,
): string | undefined {
  const line = thread.line ?? thread.originalLine;
  const start = thread.line === null ? thread.originalStartLine : thread.startLine;

  if (line === null) return undefined;

  return start === null || start === line ? `line ${line}` : `lines ${start}–${line}`;
}

const UNANSWERED = { failure: AGENT_CALL_FAILURE.UNANSWERED } as const;

const PART = {
  PENDING: "pending",
  FAILED: "failed",
  NONE: "none",
  LANDED: "landed",
} as const;

type Part<A> =
  | { readonly kind: typeof PART.PENDING }
  | { readonly kind: typeof PART.FAILED; readonly failed: { readonly failure: AgentCallFailure } }
  | { readonly kind: typeof PART.NONE }
  | { readonly kind: typeof PART.LANDED; readonly value: A };

interface PartRead<A> {
  readonly answer:
    | { readonly pullRequest: A | null }
    | { readonly failure: AgentCallFailure }
    | undefined;
  readonly out: boolean;
  readonly ask: () => Promise<void>;
}

function partRead<Answer>({ held, retry, retrying }: LiveReadHeld<Answer>) {
  const answer =
    heldValue(held) ?? (held.standing === HELD_STANDING.NEVER_FAILED ? UNANSWERED : undefined);

  return { answer, out: retrying || held.standing === HELD_STANDING.NEVER, ask: retry };
}

function partOf<A>(read: PartRead<A>): Part<A> {
  const { answer, out } = read;

  if (answer === undefined || (out && "failure" in answer)) return { kind: PART.PENDING };

  if ("failure" in answer) return { kind: PART.FAILED, failed: answer };

  return answer.pullRequest === null
    ? { kind: PART.NONE }
    : { kind: PART.LANDED, value: answer.pullRequest };
}

function unread(part: Part<unknown>): boolean {
  return part.kind === PART.FAILED || part.kind === PART.NONE;
}

function landed<A>(part: Part<A>): A | undefined {
  return part.kind === PART.LANDED ? part.value : undefined;
}

const DEPLOYMENT_TONE = {
  [DEPLOYMENT_STATE.READY]: CHECK_STATE.PASSED,
  [DEPLOYMENT_STATE.PENDING]: CHECK_STATE.PENDING,
  [DEPLOYMENT_STATE.FAILED]: CHECK_STATE.FAILED,
  [DEPLOYMENT_STATE.INACTIVE]: CHECK_STATE.SKIPPED,
} as const satisfies Record<DeploymentState, CheckState>;

const DEPLOYMENT_WORDS = {
  [DEPLOYMENT_STATE.READY]: "Deployed",
  [DEPLOYMENT_STATE.PENDING]: "Deploying",
  [DEPLOYMENT_STATE.FAILED]: "Failed",
  [DEPLOYMENT_STATE.INACTIVE]: "Inactive",
} as const satisfies Record<DeploymentState, string>;

const CHECK_ORDER: readonly CheckState[] = [
  CHECK_STATE.FAILED,
  CHECK_STATE.PENDING,
  CHECK_STATE.PASSED,
  CHECK_STATE.SKIPPED,
];

const PULL_REQUEST_TAB_KEYS: readonly KeyedCommand[] = [APP_COMMAND.OPEN_ON_GITHUB];

function pullRequestTabSubject(url: string): ShortcutSubject {
  return placedSubject(
    shortcutSubject(SHORTCUT_SUBJECT.GITHUB_PAGE, url),
    SHORTCUT_PLACE.SIDE_PANEL_TAB,
  );
}

function pullRequestActions(
  url: string,
  reading: boolean,
  copyLink: (url: string) => void,
  onRefresh: () => void,
): MenuAction[] {
  return [
    commandAction(PANEL_COMMAND.COPY_GITHUB_LINK, () => copyLink(url), undefined),
    commandAction(
      PANEL_COMMAND.OPEN_ON_GITHUB,
      () => appPlatform().openGitHub(url),
      pullRequestTabSubject(url),
    ),
    {
      label: "Refresh",
      icon: <RotateCwIcon aria-hidden="true" />,
      disabled: reading,
      onSelect: onRefresh,
    },
  ];
}

type HeaderPullRequest = Pick<AgentPullRequest, "number" | "state" | "checks" | "url">;

function headerPullRequestOf(
  pullRequest: AgentOverviewPullRequest | undefined,
  checks: AgentOverviewChecks | undefined,
  published: AgentPullRequest | undefined,
): HeaderPullRequest | undefined {
  const held = pullRequest ?? published;

  if (held === undefined) return undefined;
  const { number, state, url } = held;
  const heldChecks = published?.number === number ? published.checks : undefined;
  const merged = pullRequest?.merging?.checks;
  const summary = checks === undefined ? (heldChecks ?? merged) : checksSummaryOf(checks.checks);

  return { number, state, url, checks: summary ?? CHECK_SUMMARY.NONE };
}

function headerQueuedOf(
  pullRequest: AgentOverviewPullRequest | undefined,
  published: AgentPullRequest | undefined,
  number: number,
): { readonly position?: number } | null | undefined {
  if (pullRequest !== undefined) return pullRequest.merging?.queued;

  return published?.number === number && published.queued === true ? {} : undefined;
}

function Checks({
  pictures,
  checks,
  live,
}: {
  pictures: GitHubPictureScope;
  checks: readonly PullRequestCheck[];
  live: boolean;
}): React.JSX.Element {
  const keys = repeatKeys(checks, (check) => [check.app, check.name]);

  const counts = CHECK_ORDER.flatMap((state) => {
    const count = checks.filter((check) => check.state === state).length;

    return count === 0 ? [] : [`${count} ${CHECK_WORDS[state]}`];
  });

  return (
    <Section title="Checks" count={counts.length === 0 ? undefined : counts.join(", ")}>
      {checks.length === 0 ? (
        <p className="pull-request-none m-0 px-row-inset text-caption-inline text-muted-foreground">
          {PULL_REQUEST_WORDS.NO_CHECKS}
        </p>
      ) : (
        <CheckList>
          {checks.map((check, at) => (
            <CheckRow key={keys[at]} pictures={pictures} check={check} live={live} />
          ))}
        </CheckList>
      )}
    </Section>
  );
}

const CHECK_SKELETON_ROWS = [
  { name: "55%", app: "30%" },
  { name: "45%", app: "24%" },
  { name: "50%", app: "28%" },
] as const;

const CHECK_SKELETON_LEAD = "16px";

const ENTRY_SKELETON_LINES = [
  { by: "22%", words: ["85%", "60%"] },
  { by: "18%", words: ["70%"] },
] as const;

function PartSkeleton({
  label,
  widths,
}: {
  label: string;
  widths: readonly string[];
}): React.JSX.Element {
  return (
    <SkeletonRegion label={label}>
      <div className="pull-request-skeleton">
        {widths.map((width, at) => (
          <Skeleton key={at} width={width} />
        ))}
      </div>
    </SkeletonRegion>
  );
}

function ChecksSkeleton(): React.JSX.Element {
  return (
    <SkeletonRegion label={PULL_REQUEST_WORDS.READING_CHECKS}>
      <CheckList>
        {CHECK_SKELETON_ROWS.map(({ name, app }) => (
          <ListRow
            key={name}
            leading={<Skeleton kind={SKELETON_KIND.CIRCLE} width={CHECK_SKELETON_LEAD} />}
            title={<Skeleton width={name} />}
            description={<Skeleton width={app} />}
          />
        ))}
      </CheckList>
    </SkeletonRegion>
  );
}

function ConversationSkeleton(): React.JSX.Element {
  return (
    <SkeletonRegion label={PULL_REQUEST_WORDS.READING_CONVERSATION}>
      <EntryList>
        {ENTRY_SKELETON_LINES.map(({ by, words }) => (
          <EntryFrame key={by}>
            <EntryHead>
              <Skeleton kind={SKELETON_KIND.CIRCLE} width={CHECK_SKELETON_LEAD} />
              <Skeleton width={by} />
            </EntryHead>
            {words.map((width) => (
              <Skeleton key={width} width={width} />
            ))}
          </EntryFrame>
        ))}
      </EntryList>
    </SkeletonRegion>
  );
}

function HeadSkeleton(): React.JSX.Element {
  return (
    <SkeletonRegion label={PULL_REQUEST_WORDS.READING}>
      <PeopleLine>
        <Skeleton width="65%" />
      </PeopleLine>
    </SkeletonRegion>
  );
}

function TitleSkeleton(): React.JSX.Element {
  return (
    <SkeletonRegion label={PULL_REQUEST_WORDS.READING}>
      <PullRequestTitleLine>
        <Skeleton width="60%" />
      </PullRequestTitleLine>
    </SkeletonRegion>
  );
}

function PartFailure({
  line,
  surface,
  part,
  onRetry,
}: {
  line: string;
  surface: FailureSurface;
  part: Extract<Part<unknown>, { readonly kind: typeof PART.FAILED | typeof PART.NONE }>;
  onRetry: () => void;
}): React.JSX.Element {
  return (
    <div className="pull-request-failure px-row-inset">
      <ErrorState
        failure={failureShown({
          surface,
          cause: part.kind === PART.FAILED ? part.failed : FAILURE_CONDITION.GONE,
        })}
        onRetry={onRetry}
      >
        {line}
      </ErrorState>
    </div>
  );
}

const AnchorsContext = createContext<OpenHere | undefined>(undefined);

function Anchored({ children }: { children: ReactNode }): ReactNode {
  const open = useContext(AnchorsContext);

  return open === undefined ? children : <OpenHereFirst open={open}>{children}</OpenHereFirst>;
}

function EntryWords({
  entry,
  picture,
  subject,
}: {
  entry: Pick<ConversationEntry, "html" | "body" | "editable">;
  picture: GitHubPictureDrawer;
  subject?: string | undefined;
}): React.JSX.Element | null {
  const { taskTick, note } = useTaskTicks(subject, entry.editable);

  if (entry.html !== null) {
    return (
      <div className="pull-request-words min-w-0 select-text text-body-size leading-reading text-foreground">
        <EntryPictures html={entry.html}>
          <Anchored>
            <GitHubWords source={{ html: entry.html }} picture={picture} taskTick={taskTick} />
          </Anchored>
        </EntryPictures>
        {note}
      </div>
    );
  }

  return entry.body === "" ? null : (
    <div className="pull-request-words min-w-0 select-text text-body-size leading-reading text-foreground">
      <Anchored>
        <GitHubWords source={{ markdown: entry.body }} picture={picture} />
      </Anchored>
    </div>
  );
}

interface ThreadJumps {
  readonly jump: (thread: ReviewThread, view: PullRequestThreadView) => void;
}

const ThreadJumpContext = createContext<ThreadJumps | undefined>(undefined);

function useThreadJump(
  thread: ReviewThread,
  view: PullRequestThreadView,
): (() => void) | undefined {
  const jumps = useContext(ThreadJumpContext);

  return jumps === undefined || thread.id === undefined
    ? undefined
    : () => jumps.jump(thread, view);
}

function ThreadMenu({
  thread,
  there,
}: {
  thread: ReviewThread;
  there: PullRequestThreadView;
}): React.JSX.Element | null {
  const menu = useMenu(true);
  const copyLink = useGitHubLinkCopy();
  const jump = useThreadJump(thread, there);
  const url = thread.comments[0]?.url;

  const links =
    url === undefined
      ? []
      : [commandAction(PANEL_COMMAND.COPY_GITHUB_LINK, () => copyLink(url), undefined)];

  const views: MenuAction[] =
    jump === undefined || there === PULL_REQUEST_THREAD_VIEW.FILES
      ? []
      : [
          {
            label: THREAD_REVEAL_WORDS.VIEW_CONVERSATION,
            icon: <MessagesSquareIcon aria-hidden="true" />,
            onSelect: jump,
          },
        ];

  const groups = [links, views].filter((group) => group.length > 0);

  if (groups.length === 0) return null;
  const label = moreLabel(THREAD_REVEAL_WORDS.THING);

  return (
    <span className="pull-request-thread-menu ml-auto flex">
      <MoreButton thing={THREAD_REVEAL_WORDS.THING} {...menu.trigger()} />
      {menu.drawn === undefined ? null : (
        <ActionMenu label={label} menu={menu.drawn} groups={groups} onClose={menu.close} />
      )}
    </span>
  );
}

const FILES_MENU_THING = "Files changed";

const ENTRY_THING = { COMMENT: "Comment", REVIEW: "Review" } as const;

type EntryThing = (typeof ENTRY_THING)[keyof typeof ENTRY_THING];

function GitHubEntryMenu({ thing, url }: { thing: EntryThing; url: string }): React.JSX.Element {
  const menu = useMenu(true);
  const copyLink = useGitHubLinkCopy();

  const groups = [
    [commandAction(PANEL_COMMAND.COPY_GITHUB_LINK, () => copyLink(url), undefined)],
    [
      commandAction(
        PANEL_COMMAND.OPEN_ON_GITHUB,
        () => appPlatform().openGitHub(url),
        shortcutSubject(SHORTCUT_SUBJECT.GITHUB_PAGE, url),
      ),
    ],
  ];

  return (
    <span className="pull-request-entry-menu flex">
      <MoreButton thing={thing} {...menu.trigger()} />
      {menu.drawn === undefined ? null : (
        <ActionMenu
          label={moreLabel(thing)}
          menu={menu.drawn}
          groups={groups}
          onClose={menu.close}
        />
      )}
    </span>
  );
}

function threadStates(thread: ReviewThread, pending: boolean): readonly string[] {
  return [...threadStateWords(thread), ...(pending ? [PENDING_WORDS.PENDING] : [])];
}

function ThreadWhere({
  path,
  lines,
  onPress,
}: {
  path: string | undefined;
  lines: string | undefined;
  onPress: (() => void) | undefined;
}): React.JSX.Element {
  const cut = path === undefined ? -1 : path.lastIndexOf("/");

  const words = (
    <span className="flex min-w-0 whitespace-nowrap px-list-inset py-tight-gap">
      {path === undefined ? null : (
        <>
          <Text
            as={TEXT_ELEMENT.SPAN}
            variant={TEXT_VARIANT.INHERIT}
            font={TEXT_FONT.MONO}
            truncate
            className="shrink-[1000] grow-0 basis-auto"
          >
            <bdi>{path.slice(0, cut + 1)}</bdi>
          </Text>
          <Text
            as={TEXT_ELEMENT.SPAN}
            variant={TEXT_VARIANT.INHERIT}
            font={TEXT_FONT.MONO}
            truncate
            className="flex-initial text-foreground"
          >
            <bdi>{path.slice(cut + 1)}</bdi>
          </Text>
        </>
      )}
      {lines === undefined ? null : (
        <span className="ms-control-gap flex-none text-muted-foreground">{lines}</span>
      )}
    </span>
  );

  const named = [path, lines].filter((part) => part !== undefined).join(" ");

  if (onPress === undefined) return <Tooltip label={named}>{words}</Tooltip>;

  return (
    <Tooltip label={THREAD_REVEAL_WORDS.VIEW_FILES}>
      <LineButton
        look={LINE_BUTTON_LOOK.BAND}
        aria-label={`${THREAD_REVEAL_WORDS.VIEW_FILES}: ${named}`}
        onClick={onPress}
      >
        {words}
      </LineButton>
    </Tooltip>
  );
}

function useThreadHead(thread: ReviewThread, now: number, pending: boolean) {
  const name = useNamer();
  const first = thread.comments[0];
  const writer = first === undefined ? undefined : name(first.by);

  return {
    label:
      writer === undefined
        ? PULL_REQUEST_WORDS.THREAD
        : `${PULL_REQUEST_WORDS.THREAD} ${PULL_REQUEST_WORDS.BY} ${actorName(writer)}`,
    face: writer === undefined ? null : <ActorMark actor={writer} size={ACTOR_SIZE.ROW} />,
    name:
      writer === undefined ? null : (
        <span>
          {actorName(writer)} <BotBadge actor={writer} />
        </span>
      ),
    time:
      first === undefined ? undefined : (
        <Time className="annotation-card-time" at={first.at} now={now} />
      ),
    states: threadStates(thread, pending),
    count: thread.comments.length + thread.more,
  };
}

function ThreadCard({
  thread,
  now,
  picture,
}: {
  thread: ReviewThread;
  now: number;
  picture: GitHubPictureDrawer;
}): React.JSX.Element {
  const look = { ...useDiffLook(false), inlineDiff: INLINE_DIFF.NONE };
  const preview = threadPreview(thread);
  const pending = usePendingThread(thread);
  const head = useThreadHead(thread, now, pending);
  const landed = useLandedThread(thread, !thread.resolved && !thread.outdated);

  const start = usePendingActs(usePendingComment(thread.comments[0]?.url), () =>
    landed.onOpenChange(true),
  );

  const toFiles = useThreadJump(thread, PULL_REQUEST_THREAD_VIEW.FILES);
  const controls = useThreadControls(thread);

  return (
    <li className="pull-request-thread-slot">
      <AnnotationCard
        {...head}
        className="pull-request-thread"
        open={landed.open}
        onOpenChange={landed.onOpenChange}
        landing={landed}
        where={<ThreadWhere path={thread.path} lines={threadLineSpan(thread)} onPress={toFiles} />}
        menu={
          <CommentTools>
            <ThreadResolve
              controls={controls}
              resolved={thread.resolved}
              onRefused={() => landed.onOpenChange(true)}
            />
            {pending ? (
              start.menu
            ) : (
              <ThreadMenu thread={thread} there={PULL_REQUEST_THREAD_VIEW.FILES} />
            )}
          </CommentTools>
        }
        lead={
          preview === undefined ? undefined : (
            <PierreDiff
              patch={preview.patch}
              look={look}
              selected={preview.selected}
              excerpt
              className="diff-view pull-request-thread-lines mb-control-gap flex-none overflow-y-visible border-y border-border bg-card-code select-text"
            />
          )
        }
        footer={<ThreadReply controls={controls} />}
      >
        <ThreadComments
          thread={thread}
          now={now}
          picture={picture}
          start={pending ? start : undefined}
        />
      </AnnotationCard>
    </li>
  );
}

function ThreadComment({
  comment,
  now,
  picture,
  first,
  start,
}: {
  comment: ReviewThread["comments"][number];
  now: number;
  picture: GitHubPictureDrawer;
  first: boolean;
  start: PendingActs | undefined;
}): React.JSX.Element {
  const draft = usePendingComment(comment.url);
  const own = usePendingActs(start === undefined ? draft : undefined);
  const acts = start ?? own;
  const writer = useNamer()(comment.by);
  const words = <EntryWords entry={comment} picture={picture} subject={comment.subject} />;
  const edited = editedBodyOf(comment, actorName(writer), comment.subject, comment.editedAt);

  const reply: AnnotationReply | undefined = first
    ? undefined
    : {
        author: commentAuthor(writer),
        nameRef: <ActorRef actor={writer} nameOnly />,
        at: comment.at,
        now,
        status: draft === undefined ? undefined : <PendingWords />,
        edited: <GitHubEdited body={edited} />,
        trailing: draft === undefined ? undefined : <CommentTools>{acts.menu}</CommentTools>,
      };

  return (
    <AnnotationComment reply={reply} className="pull-request-thread-comment">
      {draft === undefined ? (
        <>
          {words}
          {first ? <GitHubEditedLine body={edited} /> : null}
          <Reactions reactions={comment.reactions} subject={comment.subject} />
        </>
      ) : (
        acts.body(words)
      )}
    </AnnotationComment>
  );
}

function PendingDraft({
  draft,
  now,
  picture,
}: {
  draft: PendingReviewComment;
  now: number;
  picture: GitHubPictureDrawer;
}): React.JSX.Element {
  return (
    <>
      <Text
        as={TEXT_ELEMENT.SPAN}
        variant={TEXT_VARIANT.INHERIT}
        font={TEXT_FONT.MONO}
        truncate
        className="pull-request-pending-where text-muted-foreground"
      >
        {draft.path}
        {draft.line === null
          ? ""
          : ` · ${threadLines({ ...draft, originalLine: draft.line, originalStartLine: draft.startLine })}`}
      </Text>
      <PendingComment
        draft={draft}
        head={{ person: draft.by, at: draft.at, now }}
        words={<EntryWords entry={draft} picture={picture} />}
      />
    </>
  );
}

function GitHubEdited({ body }: { body: EditedGitHubBody }): React.JSX.Element | null {
  const history = useGitHubEditHistory(body);

  if (body.editedAt === undefined) return null;

  return <EditedMark history={history} />;
}

function GitHubEditedLine({ body }: { body: EditedGitHubBody }): React.JSX.Element | null {
  if (body.editedAt === undefined) return null;

  return (
    <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED} as={TEXT_ELEMENT.P}>
      <GitHubEdited body={body} />
    </Text>
  );
}

function editedBodyOf(
  words: { readonly body: string; readonly markdown?: string | undefined },
  by: string,
  subject: string | undefined,
  editedAt: number | undefined,
): EditedGitHubBody {
  return { subject, by, text: words.markdown ?? words.body, editedAt };
}

function OnGitHubLink({ href, children }: { href: string; children: string }): React.JSX.Element {
  const openLink = useOpenLink();

  return (
    <OutsideLink href={href} open={openLink}>
      {children}
    </OutsideLink>
  );
}

function ThreadComments({
  thread,
  now,
  picture,
  start,
}: {
  thread: ReviewThread;
  now: number;
  picture: GitHubPictureDrawer;
  start: PendingActs | undefined;
}): React.JSX.Element {
  const last = thread.comments.at(-1);

  return (
    <>
      <AnnotationComments>
        {thread.comments.map((comment, at) => (
          <ThreadComment
            key={comment.url}
            comment={comment}
            now={now}
            picture={picture}
            first={at === 0}
            start={at === 0 ? start : undefined}
          />
        ))}
      </AnnotationComments>
      {thread.more === 0 || last === undefined ? null : (
        <p className="annotation-card-more mr-0 mb-0 mt-ui-8 ml-annotation-more self-start max-w-full text-caption text-muted-foreground">
          <OnGitHubLink href={last.url}>{PULL_REQUEST_WORDS.moreReplies(thread.more)}</OnGitHubLink>
        </p>
      )}
    </>
  );
}

function InlineThread({
  thread,
  place,
  now,
  picture,
}: {
  thread: ReviewThread;
  place: ThreadPlace;
  now: number;
  picture: GitHubPictureDrawer;
}): React.JSX.Element {
  const pending = usePendingThread(thread);
  const head = useThreadHead(thread, now, pending);
  const landed = useLandedThread(thread, !thread.resolved && !thread.outdated);

  const start = usePendingActs(usePendingComment(thread.comments[0]?.url), () =>
    landed.onOpenChange(true),
  );

  const lines = place === THREAD_PLACE.ABOVE ? threadLineSpan(thread) : undefined;
  const controls = useThreadControls(thread);

  return (
    <AnnotationCard
      {...head}
      className="diff-inline-thread"
      open={landed.open}
      onOpenChange={landed.onOpenChange}
      landing={landed}
      where={
        lines === undefined ? undefined : (
          <ThreadWhere path={undefined} lines={lines} onPress={undefined} />
        )
      }
      menu={
        <CommentTools>
          <ThreadResolve
            controls={controls}
            resolved={thread.resolved}
            onRefused={() => landed.onOpenChange(true)}
          />
          {pending ? (
            start.menu
          ) : (
            <ThreadMenu thread={thread} there={PULL_REQUEST_THREAD_VIEW.CONVERSATION} />
          )}
        </CommentTools>
      }
      footer={<ThreadReply controls={controls} />}
    >
      <ThreadComments
        thread={thread}
        now={now}
        picture={picture}
        start={pending ? start : undefined}
      />
    </AnnotationCard>
  );
}

const ENTRY_ESTIMATE_PX = 120;

const ENTRY_GAP_PX = 8;

const entryWordsFound = new WeakMap<ConversationEntry, string>();

function plainWords(words: Pick<ConversationEntry, "html" | "body">): string {
  if (words.html === null) return words.body;

  return renderingText(words.html);
}

function entryWordsOf(entry: ConversationEntry, name: (person: GitHubPerson) => string): string {
  const kept = entryWordsFound.get(entry);

  if (kept !== undefined) return kept;

  const threads = (entry.threads ?? []).flatMap((thread) => [
    thread.path,
    ...thread.comments.flatMap((comment) => [name(comment.by), plainWords(comment)]),
  ]);

  const words = [name(entry.by), plainWords(entry), ...threads].join("\n");
  entryWordsFound.set(entry, words);

  return words;
}

function entryLandedOn(
  entries: readonly ConversationEntry[],
  target: string,
): ConversationEntry | undefined {
  return entries.find(
    (entry) => entry.url === target || (entry.threads ?? []).some((thread) => thread.id === target),
  );
}

function EntryRun({
  entries,
  scroller,
  handle,
  landing,
  now,
  picture,
}: {
  entries: readonly ConversationEntry[];
  scroller: RefObject<HTMLElement | null>;
  handle: RefObject<VirtualRowsHandle | null>;
  landing: ThreadLanding | undefined;
  now: number;
  picture: GitHubPictureDrawer;
}): React.JSX.Element {
  const keys = useMemo(() => entries.map((entry) => entry.url), [entries]);
  const latest = useRef(entries);
  latest.current = entries;
  const target = landing?.target;
  const ask = landing?.ask;
  useLayoutEffect(() => {
    if (target === undefined || ask === undefined) return;
    const entry = entryLandedOn(latest.current, target);

    if (entry !== undefined) handle.current?.bringIn(entry.url);
  }, [target, ask, handle]);

  return (
    <VirtualRows
      scroller={scroller}
      keys={keys}
      estimate={ENTRY_ESTIMATE_PX}
      gap={ENTRY_GAP_PX}
      anchor={VIRTUAL_ROWS_ANCHOR.START}
      listItems
      className="pull-request-conversation"
      handle={handle}
    >
      {(index, place) => {
        const entry = entries[index];

        return entry === undefined ? null : (
          <EntryCard entry={entry} now={now} picture={picture} place={place} />
        );
      }}
    </VirtualRows>
  );
}

function EntryList({ children }: { children: ReactNode }): React.JSX.Element {
  return (
    <Stack as={LAYOUT_ELEMENT.OL} gap={GAP.CONTROL} className="pull-request-conversation">
      {children}
    </Stack>
  );
}

function EntryFrame({
  children,
  ...props
}: Omit<ComponentProps<"li">, "className">): React.JSX.Element {
  return (
    <Card
      {...props}
      as={CARD_ELEMENT.LI}
      look={CARD_LOOK.OUTLINE}
      corner={CARD_CORNER.CONTROL}
      padding={CARD_PADDING.NONE}
      className="pull-request-entry flex min-w-0 flex-col gap-item-gap px-boxed-inset py-row-inset text-caption-inline"
    >
      {children}
    </Card>
  );
}

function EntryHead({ children }: { children: ReactNode }): React.JSX.Element {
  return (
    <span className="flex min-w-0 items-center gap-control-gap text-foreground">{children}</span>
  );
}

function EntryCard({
  entry,
  now,
  picture,
  place,
}: {
  entry: ConversationEntry;
  now: number;
  picture: GitHubPictureDrawer;
  place: VirtualRowPlace;
}): React.JSX.Element {
  const threads = entry.threads ?? [];
  const writer = useNamer()(entry.by);
  const landed = useLandedEntry(entry.url);
  const { ref: measure, ...placed } = place;
  const { ref: land } = landed;

  const ref = useCallback(
    (element: HTMLElement | null) => {
      measure(element);
      land(element);
    },
    [measure, land],
  );

  return (
    <EntryFrame
      ref={ref}
      {...placed}
      tabIndex={-1}
      {...landedMark(landed.ringed)}
      onAnimationEnd={landed.onAnimationEnd}
    >
      <Comment
        author={commentAuthor(writer)}
        nameRef={<ActorRef actor={writer} nameOnly />}
        at={entry.at}
        now={now}
        edited={
          <GitHubEdited
            body={editedBodyOf(entry, actorName(writer), entry.subject, entry.editedAt)}
          />
        }
        trailing={
          <>
            {entry.state === undefined ? null : <ReviewStanding state={entry.state} />}
            <GitHubEntryMenu
              thing={
                entry.kind === CONVERSATION_ENTRY.REVIEW ? ENTRY_THING.REVIEW : ENTRY_THING.COMMENT
              }
              url={entry.url}
            />
          </>
        }
      >
        <EntryWords entry={entry} picture={picture} subject={entry.subject} />
        <Reactions reactions={entry.reactions} subject={entry.subject} />
      </Comment>
      {threads.length === 0 ? null : (
        <Stack as={LAYOUT_ELEMENT.OL} gap={GAP.ITEM} className="pull-request-threads">
          {threads.map((thread, at) => (
            <ThreadCard
              key={thread.comments[0]?.url ?? `${at}`}
              thread={thread}
              now={now}
              picture={picture}
            />
          ))}
        </Stack>
      )}
    </EntryFrame>
  );
}

interface OverviewParts {
  readonly pullRequest: Part<AgentOverviewPullRequest>;
  readonly checks: Part<AgentOverviewChecks>;
  readonly conversation: Part<AgentOverviewConversation>;
  readonly older?: ConversationOlder | undefined;
  readonly ask: {
    readonly pullRequest: ReadAgain;
    readonly checks: () => void;
    readonly conversation: () => void;
  };
}

function askUnreadAgain(parts: OverviewParts): void {
  parts.ask.pullRequest();

  if (unread(parts.conversation)) parts.ask.conversation();

  if (unread(parts.checks)) parts.ask.checks();
}

function PeopleLine({ children }: { children: ReactNode }): React.JSX.Element {
  return (
    <div className="changes-people pull-request-people flex flex-wrap items-center gap-x-field-gap gap-y-tight-gap border-b border-border px-list-inset py-row-inset text-caption text-muted-foreground">
      {children}
    </div>
  );
}

interface HeadFacts {
  readonly base: string;
  readonly head: string;
  readonly headOwner?: string | undefined;
  readonly author: GitHubPerson | undefined;
  readonly opened: number | undefined;
  readonly merged: number | undefined;
  readonly labels: readonly PullRequestLabel[];
}

function standingFactsOf(standing: LinkStanding | undefined): HeadFacts | undefined {
  const pullRequest = standing?.pullRequest;
  const branches = pullRequest?.branches;

  if (pullRequest === undefined || branches === undefined) return undefined;
  const { when } = pullRequest;

  return {
    base: branches.base,
    head: branches.head,
    author: standing?.opener,
    opened: when?.moment === PULL_REQUEST_MOMENT.OPENED ? when.at : undefined,
    merged: when?.moment === PULL_REQUEST_MOMENT.MERGED ? when.at : undefined,
    labels: pullRequest.labels,
  };
}

function PullRequestHead({
  parts,
  standing,
  now,
  writes,
  editing,
  lines,
}: {
  parts: OverviewParts;
  standing: LinkStanding | undefined;
  lines: LinesShown | undefined;
  now: number;
  writes: PullRequestWrites;
  editing: {
    readonly options: ReviewOptions;
    readonly picks: PullRequestPicks;
    readonly refreshing: boolean;
  };
}): React.JSX.Element {
  const { pullRequest: part, conversation } = parts;

  if (part.kind === PART.FAILED || part.kind === PART.NONE) {
    return (
      <PartFailure
        line={PULL_REQUEST_WORDS.FAILED}
        surface={FAILURE_SURFACE.PULL_REQUEST_READ}
        part={part}
        onRetry={() => askUnreadAgain(parts)}
      />
    );
  }

  const { picks } = editing;
  const pullRequest = landed(part);

  const facts: HeadFacts | undefined =
    pullRequest === undefined
      ? standingFactsOf(standing)
      : {
          base: pullRequest.base,
          head: pullRequest.head,
          headOwner: pullRequest.headOwner,
          author: pullRequest.author,
          opened: pullRequest.createdAt,
          merged: pullRequest.mergedAt ?? undefined,
          labels: picks.labels,
        };

  if (facts === undefined) return <HeadSkeleton />;
  const { author, opened, merged } = facts;

  return (
    <PeopleLine>
      <span className="pull-request-branch-row flex min-w-0 max-w-full flex-wrap items-center gap-control-gap">
        <PullRequestBranches base={facts.base} head={facts.head} headOwner={facts.headOwner} />
        {pullRequest === undefined ? null : (
          <PullRequestStack stack={pullRequest.stack ?? []} number={pullRequest.number} />
        )}
        {lines === undefined ? null : <HeaderLines lines={lines} />}
      </span>
      {author === undefined && opened === undefined && merged === undefined ? null : (
        <OpenedLine
          person={author}
          opened={opened === undefined ? null : <Time at={opened} now={now} look={TIME_LOOK.AGO} />}
          merged={
            merged === undefined ? undefined : <Time at={merged} now={now} look={TIME_LOOK.AGO} />
          }
        />
      )}
      {pullRequest === undefined ? null : (
        <HeadPeople
          pullRequest={pullRequest}
          standings={landed(conversation)?.reviewers ?? []}
          writes={writes}
          editing={editing}
        />
      )}
      {pullRequest === undefined && facts.labels.length === 0 ? null : (
        <span className="pull-request-label-group inline-flex min-w-0 max-w-full items-center gap-control-gap">
          <PullRequestLabels labels={facts.labels} />
          {pullRequest === undefined ? null : <LabelPicker writes={writes} {...editing} />}
        </span>
      )}
    </PeopleLine>
  );
}

function HeadPeople({
  pullRequest,
  standings,
  writes,
  editing,
}: {
  pullRequest: AgentOverviewPullRequest;
  standings: readonly PullRequestReviewer[];
  writes: PullRequestWrites;
  editing: {
    readonly options: ReviewOptions;
    readonly picks: PullRequestPicks;
    readonly refreshing: boolean;
  };
}): React.JSX.Element | null {
  const author = pullRequest.author?.login;
  const reviewers = reviewersOf(editing.picks.requested, standings, author);

  const open =
    pullRequest.state === PULL_REQUEST_STATE.OPEN || pullRequest.state === PULL_REQUEST_STATE.DRAFT;

  if (reviewers.length === 0 && !open) return null;

  return (
    <span className="pull-request-reviewers inline-flex items-center gap-control-gap">
      {reviewers.length === 0 ? null : <HeaderReviewers reviewers={reviewers} />}
      {open ? (
        <ReviewerPicker author={author} held={reviewers.length > 0} writes={writes} {...editing} />
      ) : null}
    </span>
  );
}

function DeploymentRow({
  pictures,
  deployment,
}: {
  pictures: GitHubPictureScope;
  deployment: PullRequestDeployment;
}): React.JSX.Element {
  const openLink = useOpenLink();
  const { url, avatarUrl, state } = deployment;

  return (
    <ListRow
      leading={
        <CheckLead
          tone={DEPLOYMENT_TONE[state]}
          pictures={pictures}
          name={deployment.environment}
          avatarUrl={avatarUrl}
        />
      }
      title={deployment.environment}
      titleReplayMasked
      description={DEPLOYMENT_WORDS[state]}
      meta={
        url === null ? null : (
          <span>
            <ExternalLinkIcon className="block size-deployment-open" aria-hidden="true" />
          </span>
        )
      }
      onPress={url === null ? undefined : () => openLink(url)}
      linkHref={url ?? undefined}
    />
  );
}

function Deployments({
  pictures,
  deployments,
}: {
  pictures: GitHubPictureScope;
  deployments: readonly PullRequestDeployment[];
}): React.JSX.Element | null {
  if (deployments.length === 0) return null;

  return (
    <Section title="Deployments" count={formatCount(deployments.length)}>
      <List label="Deployment list" variant={LIST_VARIANT.CARD} density={LIST_DENSITY.DENSE}>
        {deployments.map((deployment) => (
          <DeploymentRow key={deployment.environment} pictures={pictures} deployment={deployment} />
        ))}
      </List>
    </Section>
  );
}

function servingOf(
  checks: AgentOverviewChecks | undefined,
): readonly (PullRequestDeployment & { readonly url: string })[] {
  return (checks?.deployments ?? []).filter(
    (deployment): deployment is PullRequestDeployment & { readonly url: string } =>
      deployment.state === DEPLOYMENT_STATE.READY && deployment.url !== null,
  );
}

function previewActions(
  checks: AgentOverviewChecks | undefined,
  openLink: (url: string) => void,
): MenuAction[] {
  return servingOf(checks).map((deployment) => ({
    label: deployment.environment,
    icon: <ScanSearchIcon />,
    detail: PULL_REQUEST_WORDS.PREVIEW,
    onSelect: () => openLink(deployment.url),
  }));
}

interface HandedViewActions {
  readonly view: PullRequestView;
  readonly actions: TabActionGroups;
}

type UseViewActionsResult = {
  readonly held: HandedViewActions | undefined;
  readonly handFor: (view: PullRequestView) => HandTabActions;
};

function useViewActions(): UseViewActionsResult {
  const [held, setHeld] = useState<HandedViewActions | undefined>(undefined);

  const handFor = useCallback(
    (view: PullRequestView): HandTabActions =>
      (actions) =>
        setHeld((was) =>
          actions !== undefined ? { view, actions } : was?.view === view ? undefined : was,
        ),
    [],
  );

  return { held, handFor };
}

function PreviewControl({
  checks,
  shown,
}: {
  checks: AgentOverviewChecks | undefined;
  shown: boolean;
}): React.JSX.Element | null {
  const openLink = useOpenLink();
  const menu = useMenu(shown);
  const serving = servingOf(checks);
  const [only] = serving;

  if (only === undefined) return null;

  if (serving.length === 1) {
    return (
      <Tooltip label={only.environment}>
        <ButtonLink
          variant={BUTTON_VARIANT.OUTLINE}
          icon={<ScanSearchIcon />}
          label={`${PULL_REQUEST_WORDS.PREVIEW} ${only.environment}`}
          href={only.url}
          onClick={linkPressOf(openLink, only.url)}
        >
          {PULL_REQUEST_WORDS.PREVIEW}
        </ButtonLink>
      </Tooltip>
    );
  }

  const actions: MenuAction[] = serving.map((deployment) => ({
    label: deployment.environment,
    icon: <ExternalLinkIcon aria-hidden="true" />,
    onSelect: () => openLink(deployment.url),
  }));

  return (
    <span className="flex">
      <Chip
        look={CHIP_LOOK.OUTLINE}
        chevron
        aria-label={PULL_REQUEST_WORDS.PREVIEWS}
        {...menu.trigger()}
      >
        <ScanSearchIcon aria-hidden="true" />
        <ChipName>{PULL_REQUEST_WORDS.PREVIEW}</ChipName>
        <ChipCount>{formatCount(serving.length)}</ChipCount>
      </Chip>
      {menu.drawn === undefined ? null : (
        <ActionMenu
          label={PULL_REQUEST_WORDS.PREVIEWS}
          menu={menu.drawn}
          groups={[actions]}
          onClose={menu.close}
        />
      )}
    </span>
  );
}

function ChecksPart({
  pictures,
  parts,
  live,
}: {
  pictures: GitHubPictureScope;
  parts: OverviewParts;
  live: boolean;
}): React.JSX.Element | null {
  const part = parts.checks;

  if (unread(part) && unread(parts.pullRequest)) return null;

  if (part.kind === PART.LANDED) {
    return (
      <>
        <Deployments pictures={pictures} deployments={part.value.deployments ?? []} />
        <Checks pictures={pictures} checks={part.value.checks} live={live} />
      </>
    );
  }

  return (
    <Section title="Checks">
      {part.kind === PART.PENDING ? (
        <ChecksSkeleton />
      ) : (
        <PartFailure
          line={PULL_REQUEST_WORDS.CHECKS_FAILED}
          surface={FAILURE_SURFACE.PULL_REQUEST_CHECKS_READ}
          part={part}
          onRetry={parts.ask.checks}
        />
      )}
    </Section>
  );
}

function DescriptionWords({
  html,
  picture,
  subject,
  editable,
}: {
  html: string;
  picture: GitHubPictureDrawer;
  subject: string | undefined;
  editable: boolean | undefined;
}): React.JSX.Element {
  const { taskTick, note } = useTaskTicks(subject, editable);

  return (
    <div className="pull-request-words min-w-0 select-text text-body-size leading-reading text-foreground">
      <EntryPictures html={html}>
        <Anchored>
          <GitHubWords source={{ html }} picture={picture} taskTick={taskTick} />
        </Anchored>
      </EntryPictures>
      {note}
    </div>
  );
}

function DescriptionRawBlock({
  source,
  html,
  picture,
}: {
  source: string;
  html: string;
  picture: GitHubPictureDrawer;
}): React.JSX.Element {
  const addresses = useMemo(() => renderedAddresses(html), [html]);

  const rendered = useCallback<GitHubPictureDrawer>(
    (src, ...rest) => picture(addresses.get(src) ?? src, ...rest),
    [addresses, picture],
  );

  return <GitHubWords source={{ markdown: source }} picture={rendered} />;
}

function DescriptionEdited({
  pullRequest,
  subject,
  editedAt,
}: {
  pullRequest: AgentOverviewPullRequest;
  subject: string | undefined;
  editedAt: number | undefined;
}): React.JSX.Element | null {
  const name = useNamer();
  const by = pullRequest.author === undefined ? "" : actorName(name(pullRequest.author));

  return <GitHubEditedLine body={{ subject, by, text: pullRequest.body ?? "", editedAt }} />;
}

function DescriptionPart({
  part,
  onRead,
  reactions,
  subject,
  editedAt,
  picture,
  fold,
}: {
  part: Part<AgentOverviewPullRequest>;
  onRead: ReadAgain;
  reactions: readonly ReactionGroup[] | undefined;
  subject: string | undefined;
  editedAt: number | undefined;
  picture: GitHubPictureDrawer;
  fold: SectionFold;
}): React.JSX.Element | null {
  if (part.kind === PART.FAILED || part.kind === PART.NONE) return null;

  const words =
    part.kind !== PART.LANDED || part.value.html === "" ? undefined : (
      <DescriptionWords
        html={part.value.html}
        picture={picture}
        subject={subject}
        editable={part.value.canEditDescription}
      />
    );

  return (
    <Section title="Description" fold={fold}>
      {part.kind === PART.PENDING ? (
        <PartSkeleton
          label={PULL_REQUEST_WORDS.READING_DESCRIPTION}
          widths={["90%", "75%", "82%", "40%"]}
        />
      ) : part.value.canEditDescription === true && part.value.body !== undefined ? (
        <PullRequestDescription
          key={part.value.number}
          pullRequest={part.value}
          body={part.value.body}
          drawn={words}
          drawRaw={(source) => (
            <DescriptionRawBlock source={source} html={part.value.html} picture={picture} />
          )}
          onRead={onRead}
        />
      ) : (
        (words ?? (
          <p className="pull-request-none m-0 px-row-inset text-caption-inline text-muted-foreground">
            {PULL_REQUEST_WORDS.NO_DESCRIPTION}
          </p>
        ))
      )}
      {part.kind === PART.PENDING ? null : (
        <DescriptionEdited pullRequest={part.value} subject={subject} editedAt={editedAt} />
      )}
      {part.kind === PART.PENDING ? null : <Reactions reactions={reactions} subject={subject} />}
    </Section>
  );
}

function ConversationOlderLine({
  older,
  earlier,
}: {
  older: ConversationOlder;
  earlier: number;
}): React.JSX.Element {
  const [place, { near }] = useNearView();
  const { load } = older;

  useEffect(() => {
    if (near) load();
  }, [near, load]);

  if (older.failed) {
    return (
      <div className="pull-request-failure px-row-inset">
        <ErrorState
          failure={unreadShown(FAILURE_SURFACE.PULL_REQUEST_CONVERSATION_READ)}
          onRetry={older.retry}
        >
          {PULL_REQUEST_WORDS.EARLIER_FAILED}
        </ErrorState>
      </div>
    );
  }

  return (
    <p
      ref={place}
      className="pull-request-earlier mx-0 mt-0 mb-control-gap px-row-inset self-start max-w-full text-caption text-muted-foreground"
    >
      {older.loading
        ? PULL_REQUEST_WORDS.READING_EARLIER
        : PULL_REQUEST_WORDS.earlierToRead(earlier)}
    </p>
  );
}

function ConversationPart({
  parts,
  shown,
  filterControls,
  fold,
  url,
  scroller,
  handle,
  landing,
  now,
  picture,
}: {
  parts: OverviewParts;
  shown: readonly ConversationEntry[];
  filterControls: ReactNode;
  fold: SectionFold;
  url: string | undefined;
  scroller: RefObject<HTMLElement | null>;
  handle: RefObject<VirtualRowsHandle | null>;
  landing: ThreadLanding | undefined;
  now: number;
  picture: GitHubPictureDrawer;
}): React.JSX.Element | null {
  const part = parts.conversation;

  if (unread(part) && unread(parts.pullRequest)) return null;

  if (part.kind !== PART.LANDED) {
    return (
      <Section title="Conversation" fold={fold} end={filterControls}>
        {part.kind === PART.PENDING ? (
          <ConversationSkeleton />
        ) : (
          <PartFailure
            surface={FAILURE_SURFACE.PULL_REQUEST_CONVERSATION_READ}
            part={part}
            line={PULL_REQUEST_WORDS.CONVERSATION_FAILED}
            onRetry={parts.ask.conversation}
          />
        )}
      </Section>
    );
  }

  const { conversation, earlier } = part.value;

  return (
    <Section
      title="Conversation"
      count={earlier + conversation.length === 0 ? undefined : earlier + conversation.length}
      fold={fold}
      end={filterControls}
    >
      {parts.older !== undefined ? (
        <ConversationOlderLine older={parts.older} earlier={earlier} />
      ) : earlier === 0 || url === undefined ? null : (
        <p className="pull-request-earlier mx-0 mt-0 mb-control-gap px-row-inset self-start max-w-full text-caption text-muted-foreground">
          <OnGitHubLink href={url}>{PULL_REQUEST_WORDS.earlier(earlier)}</OnGitHubLink>
        </p>
      )}
      {conversation.length === 0 ? (
        earlier === 0 ? (
          <p className="pull-request-none m-0 px-row-inset text-caption-inline text-muted-foreground">
            {PULL_REQUEST_WORDS.NO_CONVERSATION}
          </p>
        ) : null
      ) : shown.length === 0 ? (
        <p className="pull-request-none m-0 px-row-inset text-caption-inline text-muted-foreground">
          {PULL_REQUEST_WORDS.NO_MATCHING}
        </p>
      ) : (
        <EntryRun
          entries={shown}
          scroller={scroller}
          handle={handle}
          landing={landing}
          now={now}
          picture={picture}
        />
      )}
    </Section>
  );
}

function HeaderTitle({
  title,
  writes,
}: {
  title: Pick<AgentPullRequest, "title" | "number"> | undefined;
  writes: PullRequestWrites;
}): React.JSX.Element {
  if (title === undefined) {
    return (
      <div className="pull-request-title-wait">
        <TitleSkeleton />
      </div>
    );
  }

  return (
    <PullRequestTitle title={title.title} number={pullRequestNumberLabel(title)} writes={writes} />
  );
}

const CHAPTERS_TAB_WORDS = {
  GENERATING: "generating",
  FAILED: "failed",
  STALE: "out of date",
  VIEWED: "viewed",
} as const;

function viewedCount(viewed: number, total: number): readonly CountPart[] {
  return [
    { text: `${formatCount(viewed)}/${formatCount(total)}` },
    { text: CHAPTERS_TAB_WORDS.VIEWED, folds: true },
  ];
}

const CHAPTERS_TAB_GLYPHS = {
  GENERATING: <SpinnerRing size={SPINNER_SIZE.SMALL} />,
  FAILED: <XIcon />,
  STALE: <TriangleAlertIcon aria-hidden="true" />,
} as const;

function chaptersTabCount(
  chapters: ChaptersRead,
  changes: ChangesReads,
): readonly CountPart[] | undefined {
  const files = changes.pullRequest ?? undefined;
  const filesHead = files === undefined ? chapters.head : files.headSha;

  const state = chaptersShown(chapters.answer, chapters.generating, {
    pullRequest: chapters.head,
    files: filesHead,
  });

  if (state.kind === CHAPTERS_SHOWN.GENERATING) {
    return [
      {
        text: "",
        glyph: CHAPTERS_TAB_GLYPHS.GENERATING,
        glyphLabel: CHAPTERS_TAB_WORDS.GENERATING,
      },
    ];
  }

  if (state.kind === CHAPTERS_SHOWN.GENERATION_FAILED) {
    return [
      {
        text: "",
        tone: STATUS_TONE.DANGER,
        glyph: CHAPTERS_TAB_GLYPHS.FAILED,
        glyphLabel: CHAPTERS_TAB_WORDS.FAILED,
      },
    ];
  }

  if (state.kind !== CHAPTERS_SHOWN.READY) return undefined;
  const total = state.chapters.length;

  if (state.stale && (files !== undefined || chapters.head !== undefined)) {
    return [
      {
        text: formatCount(total),
        tone: STATUS_TONE.ATTENTION,
        glyph: CHAPTERS_TAB_GLYPHS.STALE,
        glyphLabel: CHAPTERS_TAB_WORDS.STALE,
      },
    ];
  }

  const marks = changes.viewedFiles.marks;

  const viewed =
    files === undefined || marks === undefined
      ? 0
      : state.chapters.filter((chapter) =>
          chapterViewed(chapterPaths(chapter, files.files), marks.viewed),
        ).length;

  if (viewed === 0) return [{ text: formatCount(total) }];

  return viewedCount(viewed, total);
}

interface LinesShown {
  readonly count: readonly CountPart[];
  readonly hint: string | undefined;
}

function linesOf(
  published: AgentPullRequest | undefined,
  reads: ChangesReads,
): LinesShown | undefined {
  const changes = reads.pullRequest;
  const marks = reads.viewedFiles.marks;

  if (changes === null || marks === undefined) {
    return published === undefined
      ? undefined
      : { count: linesCount(published.additions, published.deletions), hint: undefined };
  }

  const { files, truncated } = changes;

  const sum = (of: readonly (typeof files)[number][], key: "additions" | "deletions") =>
    of.reduce((total, file) => total + file[key], 0);

  const additions =
    truncated && published !== undefined ? published.additions : sum(files, "additions");

  const deletions =
    truncated && published !== undefined ? published.deletions : sum(files, "deletions");

  const whole = { count: linesCount(additions, deletions), hint: undefined };
  const viewed = files.filter((file) => marks.viewed(file.path));

  if (viewed.length === 0 || (viewed.length === files.length && !truncated)) return whole;

  const left = linesCount(
    Math.max(0, additions - sum(viewed, "additions")),
    Math.max(0, deletions - sum(viewed, "deletions")),
  );

  return {
    count: [...left, { text: PULL_REQUEST_WORDS.LEFT }],
    hint: PULL_REQUEST_WORDS.total(additions, deletions),
  };
}

function filesTabCount(
  published: AgentPullRequest | undefined,
  reads: ChangesReads,
): readonly CountPart[] | undefined {
  const changes = reads.pullRequest;
  const marks = reads.viewedFiles.marks;

  const total =
    changes === null
      ? published?.changedFiles
      : changes.truncated
        ? Math.max(published?.changedFiles ?? 0, changes.files.length)
        : changes.files.length;

  if (total === undefined) return undefined;

  const viewed =
    changes === null || marks === undefined
      ? 0
      : changes.files.filter((file) => marks.viewed(file.path)).length;

  return viewed === 0 ? [{ text: formatCount(total) }] : viewedCount(viewed, total);
}

function HeaderLines({ lines }: { lines: LinesShown }): React.JSX.Element {
  const drawn = (
    <span className="pull-request-lines flex-none whitespace-nowrap text-muted-foreground">
      <CountParts parts={lines.count} />
    </span>
  );

  return lines.hint === undefined ? drawn : <Tooltip label={lines.hint}>{drawn}</Tooltip>;
}

function tabsOf(
  parts: OverviewParts,
  published: AgentPullRequest | undefined,
  held: HeaderPullRequest | undefined,
  changes: ChangesReads,
  chapters: ChaptersRead,
): readonly ChoiceItem<PullRequestView>[] {
  const conversation = landed(parts.conversation);
  const checks = landed(parts.checks);

  return [
    {
      value: PULL_REQUEST_VIEW.CONVERSATION,
      icon: <MessagesSquareIcon />,
      label: "Conversation",
      count: conversation === undefined ? undefined : formatCount(conversationCount(conversation)),
    },
    {
      value: PULL_REQUEST_VIEW.CHECKS,
      icon: <GLYPH.CHECKS />,
      label: "Checks",
      count:
        held === undefined
          ? undefined
          : checksCount(
              held.checks,
              checks === undefined ? undefined : checksCountOf(checks.checks, held.checks),
            ),
    },
    {
      value: PULL_REQUEST_VIEW.CHAPTERS,
      icon: <GLYPH.PULL_REQUEST_CHAPTERS />,
      label: "Chapters",
      count: chaptersTabCount(chapters, changes),
    },
    {
      value: PULL_REQUEST_VIEW.FILES,
      icon: <GLYPH.PULL_REQUEST_CHANGES />,
      label: "Files changed",
      count: filesTabCount(published, changes),
    },
  ];
}

function ConversationViewOptions({
  control,
  hidden,
}: {
  control: ConversationFiltersControl;
  hidden: ConversationHidden | undefined;
}): React.JSX.Element {
  const { filters, change } = control;
  const menu = useMenu(true);
  const filtered = filters.hideResolved || filters.hideBots;
  const count = (each: number | undefined) => (each === undefined ? undefined : formatCount(each));

  const items: MenuAction[] = [
    {
      label: PULL_REQUEST_WORDS.HIDE_RESOLVED,
      detail: count(hidden?.resolved),
      detailPlace: MENU_DETAIL.BESIDE,
      checked: filters.hideResolved,
      mark: MENU_ITEM_MARK.SWITCH,
      stays: true,
      onSelect: () => change({ hideResolved: !filters.hideResolved }),
    },
    {
      label: PULL_REQUEST_WORDS.HIDE_BOTS,
      detail: count(hidden?.bots),
      detailPlace: MENU_DETAIL.BESIDE,
      checked: filters.hideBots,
      mark: MENU_ITEM_MARK.SWITCH,
      stays: true,
      onSelect: () => change({ hideBots: !filters.hideBots }),
    },
  ];

  return (
    <>
      <CornerDot shown={filtered}>
        <Tooltip label={PULL_REQUEST_WORDS.VIEW_OPTIONS} fixedCopy>
          <IconButton
            icon={<SlidersHorizontalIcon />}
            label={PULL_REQUEST_WORDS.VIEW_OPTIONS}
            aria-description={filtered ? PULL_REQUEST_WORDS.FILTERED : undefined}
            {...menu.trigger()}
          />
        </Tooltip>
      </CornerDot>
      {menu.drawn === undefined ? null : (
        <ActionMenu
          label={PULL_REQUEST_WORDS.VIEW_OPTIONS}
          menu={menu.drawn}
          groups={[items]}
          onClose={menu.close}
        />
      )}
    </>
  );
}

function ConversationView({
  pictures,
  parts,
  url,
  comment,
  kept,
  landing,
  shown: viewShown,
  origin,
}: {
  origin: {
    readonly pullRequest: RepositoryPullRequestParams;
    readonly openerId: string | undefined;
  };
  pictures: GitHubPictureScope;
  parts: OverviewParts;
  url: string | undefined;
  comment: PullRequestComment;
  kept: ReadonlySet<string>;
  landing: ThreadLanding | undefined;
  shown: boolean;
}): React.JSX.Element {
  const now = useMinute();
  const picture = usePictureDrawer(pictures);
  const choices = useConversationFilters();
  const { filters, change } = choices;
  const conversation = landed(parts.conversation)?.conversation;

  const shown = useMemo(
    () => (conversation === undefined ? [] : filteredConversation(conversation, filters, kept)),
    [conversation, filters, kept],
  );

  const scroller = useRef<HTMLDivElement>(null);
  const entries = useRef<VirtualRowsHandle>(null);
  const name = useNamer();
  const finding = useFindOpen();

  const findRows = useMemo(
    (): readonly FindRow[] =>
      finding
        ? shown.map((entry) => ({
            key: entry.url,
            words: entryWordsOf(entry, (person) => actorName(name(person))),
          }))
        : [],
    [finding, shown, name],
  );

  useVirtualFind({ root: scroller, rows: findRows, handle: entries, findable: viewShown });
  const asked = landing?.ask;
  const target = landing?.target;
  const conversationOpen = filters.conversationOpen;

  const openedFor = useRef<{ readonly target: string; readonly ask: number } | undefined>(
    undefined,
  );

  useEffect(() => {
    if (asked === undefined || target === undefined) {
      openedFor.current = undefined;

      return;
    }

    const standing = openedFor.current;

    if (conversationOpen || (standing?.target === target && standing.ask === asked)) return;
    openedFor.current = { target, ask: asked };
    change({ conversationOpen: true });
  }, [asked, target, conversationOpen, change]);

  return (
    <ScrollArea
      ref={scroller}
      role="region"
      aria-label="Pull request conversation"
      tabIndex={0}
      gutter={SCROLL_GUTTER.STABLE}
    >
      <div className="pull-request-page px-pull-request-page pt-section-gap text-body text-foreground wrap-anywhere [--pull-request-page-measure:var(--ui-page-measure)]">
        <PullRequestOrigin
          pullRequest={origin.pullRequest}
          openerId={origin.openerId}
          openedAt={landed(parts.pullRequest)?.createdAt}
        />
        <DescriptionPart
          part={parts.pullRequest}
          onRead={parts.ask.pullRequest}
          reactions={landed(parts.conversation)?.descriptionReactions}
          subject={landed(parts.conversation)?.descriptionSubject}
          editedAt={landed(parts.conversation)?.descriptionEditedAt}
          picture={picture}
          fold={{
            open: filters.descriptionOpen,
            onOpenChange: (descriptionOpen) => change({ descriptionOpen }),
          }}
        />
        <ThreadLandingProvider value={landing}>
          <ConversationPart
            parts={parts}
            shown={shown}
            filterControls={
              <ConversationViewOptions
                control={choices}
                hidden={conversation === undefined ? undefined : conversationHidden(conversation)}
              />
            }
            fold={{
              open: conversationOpen,
              onOpenChange: (open) => change({ conversationOpen: open }),
            }}
            url={url}
            scroller={scroller}
            handle={entries}
            landing={landing}
            now={now}
            picture={picture}
          />
        </ThreadLandingProvider>
        {conversation === undefined ? null : <PullRequestCommentBox comment={comment} />}
      </div>
    </ScrollArea>
  );
}

function askedYet(read: { readonly answer: unknown; readonly out: boolean }): boolean {
  return read.answer !== undefined || read.out;
}

function reviewThreadsOf(
  conversation: AgentOverviewConversation | undefined,
): readonly ReviewThread[] {
  return conversation?.conversation.flatMap((entry) => entry.threads ?? []) ?? [];
}

interface ThreadJump {
  readonly threadId: string;
  readonly view: PullRequestThreadView;
  readonly ask: number;
}

function centerCard(card: HTMLElement): void {
  const scroller = scrollerOf(card);

  if (scroller === undefined) return;
  const padding = Number.parseFloat(getComputedStyle(scroller).scrollPaddingTop);
  const clear = Number.isNaN(padding) ? 0 : padding;
  const box = scroller.getBoundingClientRect();
  const at = card.getBoundingClientRect();
  const top = box.top + clear;
  const centered = at.top + at.height / 2 - (top + (box.height - clear) / 2);
  scroller.scrollTop += Math.min(centered, at.top - top);
}

function useThreadJumps(input: {
  pullRequest: RepositoryPullRequestParams;
  shown: boolean;
  threads: readonly ReviewThread[];
  conversation: Part<AgentOverviewConversation>;
  onView: (view: PullRequestView) => void;
}) {
  const { pullRequest, shown, threads, conversation } = input;
  const { workspaceId, number } = pullRequest;
  const toast = useToast();
  const [jump, setJump] = useState<ThreadJump | undefined>(undefined);
  const [kept, setKept] = useState<string | undefined>(undefined);
  const asks = useRef(0);

  const start = useCallback((threadId: string, view: PullRequestThreadView) => {
    asks.current += 1;

    if (view === PULL_REQUEST_THREAD_VIEW.CONVERSATION) setKept(threadId);
    setJump({ threadId, view, ask: asks.current });
  }, []);

  const windowAsk = useWindowThreadReveal(pullRequest);
  const taken = shown ? windowAsk : undefined;
  const latestAsk = useRef(taken);
  latestAsk.current = taken;
  useEffect(() => {
    const standing = latestAsk.current;

    if (standing === undefined) return;
    start(standing.reveal.threadId, standing.reveal.view);
    standing.onRevealed(standing.reveal.ask);
  }, [taken?.reveal.ask, start]);

  const latestView = useRef(input.onView);
  latestView.current = input.onView;

  const jumpTo = (thread: ReviewThread, view: PullRequestThreadView) => {
    if (thread.id === undefined) return;
    latestView.current(view);
    start(thread.id, view);
  };

  const target = jump === undefined ? undefined : threads.find((each) => each.id === jump.threadId);
  const gone = jump !== undefined && conversation.kind === PART.LANDED && target === undefined;
  useEffect(() => {
    if (!gone) return;
    toast({
      words: THREAD_REVEAL_WORDS.GONE,
      tone: STATUS_TONE.DANGER,
      failure: {
        surface: FAILURE_SURFACE.PULL_REQUEST_THREAD,
        cause: FAILURE_CONDITION.GONE,
        about: { workspaceId, pullRequest: number },
        refused: true,
      },
    });
    setJump(undefined);
  }, [gone, toast, workspaceId, number]);

  const letGo = useCallback((ask: number) => {
    setJump((was) => (was?.ask === ask ? undefined : was));
  }, []);

  const conversationLanding: ThreadLanding | undefined =
    jump?.view === PULL_REQUEST_THREAD_VIEW.CONVERSATION && target?.id !== undefined
      ? {
          target: target.id,
          ask: jump.ask,
          scroll: centerCard,
          onLanded: letGo,
          onFaded: () => undefined,
        }
      : undefined;

  const filesReveal: ChangesReveal | undefined =
    jump?.view === PULL_REQUEST_THREAD_VIEW.FILES && target !== undefined
      ? {
          thread: target,
          ask: jump.ask,
          onLanded: letGo,
          onGone: (ask) => {
            if (jump.ask !== ask || target.id === undefined) return;
            toast({
              words: THREAD_REVEAL_WORDS.FILE_GONE,
              tone: STATUS_TONE.DANGER,
              failure: {
                surface: FAILURE_SURFACE.PULL_REQUEST_THREAD,
                cause: FAILURE_CONDITION.GONE,
                about: { workspaceId, pullRequest: number },
                refused: true,
              },
            });
            latestView.current(PULL_REQUEST_VIEW.CONVERSATION);
            start(target.id, PULL_REQUEST_THREAD_VIEW.CONVERSATION);
          },
        }
      : undefined;

  return {
    jumps: { jump: jumpTo } satisfies ThreadJumps,
    kept,
    conversationLanding,
    filesReveal,
  };
}

interface ConversationAnchors {
  readonly open: OpenHere;
  readonly landing: ThreadLanding | undefined;
  readonly kept: string | undefined;
}

function useConversationAnchors(input: {
  pullRequestUrl: string | undefined;
  conversation: readonly ConversationEntry[] | undefined;
  jumps: ThreadJumps;
  onView: (view: PullRequestView) => void;
}): ConversationAnchors {
  const { pullRequestUrl, conversation, jumps, onView } = input;

  const [entry, setEntry] = useState<{ readonly url: string; readonly ask: number } | undefined>(
    undefined,
  );

  const asks = useRef(0);
  const [kept, setKept] = useState<string | undefined>(undefined);

  const open: OpenHere = (href) => {
    const anchor =
      pullRequestUrl === undefined || conversation === undefined
        ? undefined
        : anchorIn(href, pullRequestUrl, conversation);

    if (anchor === undefined) return false;

    if (anchor.kind === ANCHOR_KIND.THREAD) {
      if (anchor.thread.id === undefined) return false;
      jumps.jump(anchor.thread, PULL_REQUEST_THREAD_VIEW.CONVERSATION);

      return true;
    }

    onView(PULL_REQUEST_VIEW.CONVERSATION);
    setKept(anchor.entry.url);
    asks.current += 1;
    setEntry({ url: anchor.entry.url, ask: asks.current });

    return true;
  };

  const landing =
    entry === undefined
      ? undefined
      : {
          target: entry.url,
          ask: entry.ask,
          scroll: centerCard,
          onLanded: (ask: number) => setEntry((was) => (was?.ask === ask ? undefined : was)),
          onFaded: () => undefined,
        };

  return { open, landing, kept };
}

export function PullRequestTab({
  control,
  pullRequest,
  taskId,
  ...props
}: PullRequestTabProps): React.JSX.Element {
  const opened = useMemo(
    () =>
      [...control.pullRequests]
        .map(([agentId, listed]) => ({
          agentId,
          listed,
          published: pullRequestAt(listed, pullRequest),
        }))
        .find((each) => each.published !== undefined),
    [control.pullRequests, pullRequest],
  );

  const published = opened?.published;

  const others = useMemo(
    () => otherRepositoryPullRequests(opened?.listed ?? [], pullRequest.repository),
    [opened, pullRequest.repository],
  );

  const source = usePullRequestSourceOf(pullRequest, { taskId }, published);

  return (
    <PullRequestSourceProvider value={source}>
      <WritePlaceProvider value={source.place}>
        <PullRequestTabBody {...props} source={source} openerId={opened?.agentId} others={others} />
      </WritePlaceProvider>
    </PullRequestSourceProvider>
  );
}

interface PullRequestTabProps {
  pullRequest: RepositoryPullRequestParams;
  taskId: string | null;
  control: AgentsControl;
  shown: boolean;
  repository: string | null;
  tree: TreeShown;
  view: PullRequestView;
  onView: (view: PullRequestView) => void;
  onActions?: HandTabActions | undefined;
}

const VIEW_SCROLLER =
  ".ui-detail-page-body, .ui-detail-page-main, .pull-request-view > .ui-scroll-area, .diff-list > .ui-scroll-area";

function viewScroller(box: Element, root: Element): boolean {
  const view = box.closest(".pull-request-view");

  return (
    box.matches(VIEW_SCROLLER) &&
    box.parentElement?.closest(VIEW_SCROLLER) === null &&
    root.contains(box) &&
    view instanceof HTMLElement &&
    !view.hidden
  );
}

function shownScroller(root: Element): Element | undefined {
  return [...root.querySelectorAll(VIEW_SCROLLER)].find((box) => viewScroller(box, root));
}

function leadsView(box: Element): boolean {
  const view = box.closest(".pull-request-view");

  if (view === null) return false;
  const inset = Number.parseFloat(getComputedStyle(view).paddingTop) || 0;

  return box.getBoundingClientRect().top - view.getBoundingClientRect().top - inset < 1;
}

function glideOf(box: Element): ScrollBehavior {
  return getComputedStyle(box).getPropertyValue("--ui-scroll-glide").trim() === "auto"
    ? "instant"
    : "smooth";
}

const FOLD_PROPERTY = {
  ROOM: "--pull-request-fold-room",
  SLID: "--pull-request-fold",
  TITLE: "--pull-request-fold-title",
} as const;

interface FoldExtent {
  readonly room: number;
  readonly lead: boolean;
}

const NO_FOLD: FoldExtent = { room: 0, lead: false };

interface HeaderFold {
  readonly extent: FoldExtent;
  readonly root: React.RefObject<HTMLElement | null>;
  readonly header: React.RefObject<HTMLElement | null>;
  readonly compact: React.RefObject<HTMLDivElement | null>;
  readonly onScrollCapture: (event: React.UIEvent<HTMLElement>) => void;
  readonly onScrollEndCapture: (event: React.UIEvent<HTMLElement>) => void;
}

function useHeaderFold(phone: boolean): HeaderFold {
  const [extent, setExtent] = useState<FoldExtent>(NO_FOLD);
  const root = useRef<HTMLElement>(null);
  const header = useRef<HTMLElement>(null);
  const compact = useRef<HTMLDivElement>(null);
  const measured = useRef<Element | undefined>(undefined);
  const room = useRef(0);

  const follow = (top: number) => {
    const whole = room.current;
    const slid = Math.min(Math.max(top, 0), whole);
    const line = compact.current?.offsetHeight ?? 0;
    const title = line === 0 ? 1 : Math.min(Math.max((slid - (whole - line)) / line, 0), 1);
    root.current?.style.setProperty(FOLD_PROPERTY.SLID, `${slid}px`);
    root.current?.style.setProperty(FOLD_PROPERTY.TITLE, String(title));
    header.current?.toggleAttribute("data-folded", whole > 0 && slid >= whole);
  };

  const measure = () => {
    const tab = root.current;
    const head = header.current;
    const line = compact.current;

    if (!phone || tab === null || head === null || line === null) return;
    const box = shownScroller(tab);
    const whole = Math.max(0, head.offsetHeight - line.offsetHeight);
    const lead = box !== undefined && leadsView(box);
    measured.current = box;
    room.current = whole;
    tab.style.setProperty(FOLD_PROPERTY.ROOM, `${whole}px`);
    setExtent((held) => (held.room === whole && held.lead === lead ? held : { room: whole, lead }));
    follow(box?.scrollTop ?? 0);
  };

  const measureNow = useRef(measure);
  measureNow.current = measure;
  useLayoutEffect(() => measureNow.current());
  useEffect(() => {
    const tab = root.current;
    const head = header.current;

    if (!phone || tab === null || head === null) return undefined;
    const sizes = new ResizeObserver(() => measureNow.current());
    sizes.observe(tab);
    sizes.observe(head);

    return () => sizes.disconnect();
  }, [phone]);

  return {
    extent,
    root,
    header,
    compact,
    onScrollCapture: (event) => {
      const box = event.target;

      if (!phone || !(box instanceof Element) || !viewScroller(box, event.currentTarget)) return;

      if (box === measured.current) follow(box.scrollTop);
      else measure();
    },
    onScrollEndCapture: (event) => {
      const box = event.target;

      if (!phone || !(box instanceof Element) || box !== measured.current) return;
      const top = box.scrollTop;
      const whole = room.current;
      const end = box.scrollHeight - box.clientHeight;

      if (top <= 0 || top >= whole || top >= end - 1) return;
      box.scrollTo({ top: top < whole / 2 ? 0 : whole, behavior: glideOf(box) });
    },
  };
}

function CompactTitle({
  title,
  ref,
}: {
  title: Pick<AgentPullRequest, "title" | "number"> | undefined;
  ref: React.Ref<HTMLDivElement>;
}): React.JSX.Element {
  const number = title === undefined ? "" : pullRequestNumberLabel(title);

  return (
    <div ref={ref} className="pull-request-compact px-column-inset" aria-hidden="true">
      <Text as={TEXT_ELEMENT.DIV} variant={TEXT_VARIANT.DIALOG}>
        {title === undefined ? null : (
          <OneLine words={`${title.title} ${number}`} hint={(line) => line}>
            {title.title} <span className="pull-request-number">{number}</span>
          </OneLine>
        )}
      </Text>
    </div>
  );
}

type FilesThreads = {
  readonly drafts: NonNullable<AgentOverviewConversation["pendingReview"]>["drafts"];
  readonly pendingComments: PendingComments;
  readonly threadList: readonly ReviewThread[];
  readonly changesThreads: ChangesThreads;
};

function useFilesThreads(
  conversation: AgentOverviewConversation | undefined,
  picture: GitHubPictureDrawer,
  refresh: () => void,
): FilesThreads {
  const now = useMinute();
  const threadList = useMemo(() => reviewThreadsOf(conversation), [conversation]);
  const drafts = conversation?.pendingReview?.drafts;

  const pendingComments = useMemo<PendingComments>(
    () => new Map((drafts ?? []).map((draft) => [draft.id, draft])),
    [drafts],
  );

  const list = useMemo(() => pendingThreadsOf(threadList, drafts ?? []), [threadList, drafts]);

  const draw = useCallback<ChangesThreads["draw"]>(
    (thread, place) => <InlineThread thread={thread} place={place} now={now} picture={picture} />,
    [now, picture],
  );

  const changesThreads = useMemo<ChangesThreads>(
    () => ({ list, draw, refresh }),
    [list, draw, refresh],
  );

  return { drafts, pendingComments, threadList, changesThreads };
}

type OtherPullRequest = ReturnType<typeof otherRepositoryPullRequests<AgentPullRequest>>[number];

function RepositoryChanges({
  repository,
  grouped = true,
  open,
  onOpenChange,
  children,
}: {
  repository: string;
  grouped?: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <>
      {grouped ? (
        <div className="flex-none border-t border-border p-tight-gap first:border-t-0">
          <GroupHeader
            label={repository}
            look={GROUP_LOOK.SECTION}
            heading={GROUP_HEADING.H3}
            fold={{ open, onOpenChange }}
          />
        </div>
      ) : null}
      <Fill className={open || !grouped ? undefined : "hidden"}>{children}</Fill>
    </>
  );
}

function OtherRepositoryChanges({
  other,
  place,
  workspaceId,
  shown,
  tree,
}: {
  other: OtherPullRequest;
  place: PullRequestSource["place"];
  workspaceId: string;
  shown: boolean;
  tree: TreeShown;
}): React.JSX.Element {
  const { repository, number } = other.address;
  const [open, setOpen] = useState(false);
  const drawn = shown && open;

  const pullRequest = useMemo(
    () => ({ workspaceId, repository, number }),
    [workspaceId, repository, number],
  );

  const source = usePullRequestSourceOf(pullRequest, place, other.pullRequest);
  const changes = useChangesReads(source, drawn);

  const conversationRead = partRead(
    useLiveRead(repositoryPullRequestConversationQuery(drawn ? pullRequest : undefined)),
  );

  const conversation = landed(partOf(conversationRead));
  const pictures = useMemo(() => ({ workspaceId, repository }), [workspaceId, repository]);
  const picture = usePictureDrawer(pictures);

  const { pendingComments, changesThreads } = useFilesThreads(
    conversation,
    picture,
    conversationRead.ask,
  );

  const written = () => Promise.resolve(conversationRead.ask()).then(() => undefined);

  return (
    <PullRequestSourceProvider value={source}>
      <ThreadWritesProvider value={{ onWritten: written }}>
        <ThreadJumpContext value={undefined}>
          <AnchorsContext value={undefined}>
            <OpenFileTabProvider value={undefined}>
              <HandTabActionsContext value={undefined}>
                <PendingSurfaceProvider value={drawn}>
                  <PendingCommentsProvider value={pendingComments}>
                    <RepositoryChanges repository={repository} open={open} onOpenChange={setOpen}>
                      <AgentChangesTab
                        source={source}
                        shown={drawn}
                        tree={tree}
                        threads={changesThreads}
                        lineComments={{ pending: conversation?.pendingReview, onWritten: written }}
                        reads={changes}
                        fileCount={other.pullRequest.changedFiles}
                      />
                    </RepositoryChanges>
                  </PendingCommentsProvider>
                </PendingSurfaceProvider>
              </HandTabActionsContext>
            </OpenFileTabProvider>
          </AnchorsContext>
        </ThreadJumpContext>
      </ThreadWritesProvider>
    </PullRequestSourceProvider>
  );
}

function PullRequestTabBody({
  source,
  shown,
  repository: taskRepository,
  tree,
  view,
  onView,
  onActions,
  openerId,
  others,
}: Omit<PullRequestTabProps, "control" | "pullRequest" | "taskId"> & {
  source: PullRequestSource;
  openerId: string | undefined;
  others: readonly OtherPullRequest[];
}): React.JSX.Element {
  const id = useId();

  const tabsFold =
    useContext(ShellRoomContext) === SHELL_ROOM.NARROW
      ? CHOICE_BAR_FOLD.OWN
      : CHOICE_BAR_FOLD.CHOSEN_LAST;

  const ids = (each: PullRequestView) => ({
    tab: `${id}-${each}-tab`,
    panel: `${id}-${each}-panel`,
  });

  const { pullRequest } = source;

  const repository =
    taskRepository !== null && ofRepository(pullRequest.repository, taskRepository)
      ? taskRepository
      : null;

  const pictures = useMemo(
    () => ({ workspaceId: pullRequest.workspaceId, repository: pullRequest.repository }),
    [pullRequest.workspaceId, pullRequest.repository],
  );

  const asked = shown ? pullRequest : undefined;

  const pullRequestRead = partRead(useLiveRead(repositoryPullRequestQuery(asked)));

  const conversationRead = partRead(useLiveRead(repositoryPullRequestConversationQuery(asked)));

  const checksRead = partRead(useLiveRead(repositoryPullRequestChecksQuery(asked)));

  const publishedRead = partRead(useLiveRead(repositoryPullRequestPublishedQuery(asked)));

  const ask = {
    pullRequest: pullRequestRead.ask,
    checks: checksRead.ask,
    conversation: conversationRead.ask,
  };

  const refresh = () => {
    const header = Promise.all([ask.pullRequest(), ask.conversation(), ask.checks()]);
    void publishedRead.ask();

    return header.then(() => undefined);
  };

  const conversationPart = partOf(conversationRead);
  const older = useConversationOlder(asked, landed(conversationPart));

  const parts: OverviewParts = {
    pullRequest: partOf(pullRequestRead),
    checks: partOf(checksRead),
    conversation: conversationPart,
    older,
    ask,
  };

  const reading = pullRequestRead.out || checksRead.out || conversationRead.out;
  const publishedPart = publishedRead.answer;

  const published =
    publishedPart !== undefined && "pullRequest" in publishedPart
      ? (publishedPart.pullRequest ?? source.published)
      : source.published;

  const held = headerPullRequestOf(landed(parts.pullRequest), landed(parts.checks), published);

  const unreachable =
    parts.pullRequest.kind === PART.FAILED &&
    parts.pullRequest.failed.failure === AGENT_CALL_FAILURE.REPOSITORY_NOT_REACHABLE
      ? parts.pullRequest
      : undefined;

  const none =
    unreachable !== undefined ||
    [parts.pullRequest, parts.checks, parts.conversation].some((part) => part.kind === PART.NONE);

  const refreshAllNow = useRef<() => void>(refresh);
  const url = none ? undefined : held?.url;
  useShortcutTarget(
    url === undefined ? undefined : pullRequestTabSubject(url),
    PULL_REQUEST_TAB_KEYS,
  );

  const standing = usePlaceStanding(
    source.place,
    shown && parts.pullRequest.kind === PART.PENDING ? url : undefined,
  );

  const copyLink = useGitHubLinkCopy();
  const copyNow = useRef(copyLink);
  copyNow.current = copyLink;

  const handed = useMemo(
    () =>
      url === undefined
        ? undefined
        : [
            pullRequestActions(
              url,
              reading,
              (link) => copyNow.current(link),
              () => refreshAllNow.current(),
            ),
          ],
    [url, reading],
  );

  const phone = usePhoneRoom();
  const openLink = useOpenLink();
  const viewActions = useViewActions();
  const checksLanded = landed(parts.checks);
  useHandedTabActions(
    onActions,
    handed === undefined
      ? undefined
      : [
          ...handed,
          phone ? previewActions(checksLanded, openLink) : [],
          ...(phone && viewActions.held?.view === view ? viewActions.held.actions : []),
        ].filter((group) => group.length > 0),
  );

  const changes = useChangesReads(
    source,
    shown && !none && (view === PULL_REQUEST_VIEW.FILES || view === PULL_REQUEST_VIEW.CHAPTERS),
  );

  refreshAllNow.current = () => {
    refresh();

    if (askedYet(changes)) changes.ask();
  };

  const [filesOpen, setFilesOpen] = useState(true);
  const [chaptersSeen, setChaptersSeen] = useState(false);

  if (!chaptersSeen && view === PULL_REQUEST_VIEW.CHAPTERS) setChaptersSeen(true);
  const overview = landed(parts.pullRequest);

  const chapters = useChaptersRead(
    source,
    shown && overview !== undefined,
    overview === undefined
      ? undefined
      : { number: overview.number, head: overview.merging?.headSha },
    () => refreshAllNow.current(),
  );

  const title = overview ?? published;
  const reviewable = held !== undefined;
  const now = useMinute();
  const written = refresh;
  const writes = usePullRequestWrites(written);
  const review = usePullRequestWrites(written);
  const pendingReview = landed(parts.conversation)?.pendingReview;
  const picture = usePictureDrawer(pictures);
  const comment = usePullRequestComment(written);
  const options = useReviewOptions(pullRequest);
  const picks = usePullRequestPicks(overview, writes);
  const conversation = landed(parts.conversation);

  const { drafts, pendingComments, threadList, changesThreads } = useFilesThreads(
    conversation,
    picture,
    conversationRead.ask,
  );

  const threadJumps = useThreadJumps({
    pullRequest,
    shown,
    threads: threadList,
    conversation: parts.conversation,
    onView,
  });

  const anchors = useConversationAnchors({
    pullRequestUrl: title?.url,
    conversation: conversation?.conversation,
    jumps: threadJumps.jumps,
    onView,
  });

  const kept = new Set(
    [threadJumps.kept, anchors.kept].filter((each): each is string => each !== undefined),
  );

  const fold = useHeaderFold(phone);
  const claimHeadRoom = useContext(PanelHeadRoomContext);
  const headRoom = phone ? undefined : claimHeadRoom;
  const listRoom = phone && fold.extent.lead ? fold.extent.room : 0;

  const page = (
    <ThreadWritesProvider value={{ onWritten: written }}>
      <ThreadJumpContext value={threadJumps.jumps}>
        <AnchorsContext value={anchors.open}>
          <Fill
            ref={fold.root}
            className="file-view pull-request-tab"
            data-header-fold={phone ? "" : undefined}
            data-fold-lead={phone && fold.extent.lead ? "" : undefined}
            onScrollCapture={fold.onScrollCapture}
            onScrollEndCapture={fold.onScrollEndCapture}
          >
            <PullRequestWriteNote writes={writes} />
            {unreachable !== undefined ? (
              <PullRequestUnreachable
                failure={failureShown({
                  surface: FAILURE_SURFACE.PULL_REQUEST_READ,
                  cause: unreachable.failed,
                })}
                onRetry={() => void refresh()}
              />
            ) : none ? (
              <EmptyState icon={<GLYPH.PULL_REQUEST />}>
                {PULL_REQUEST_WORDS.NO_PULL_REQUEST}
              </EmptyState>
            ) : (
              <>
                <header
                  ref={fold.header}
                  className="pull-request-header relative z-1 flex-none px-column-inset py-row-inset"
                >
                  <div
                    className="pull-request-title-row"
                    data-docked={headRoom === undefined ? undefined : ""}
                  >
                    {headRoom === undefined ? (
                      <HeaderTitle title={title} writes={writes} />
                    ) : (
                      <div className="pull-request-title-line">
                        <HeaderTitle title={title} writes={writes} />
                        <div ref={headRoom} className="pull-request-head-room" />
                      </div>
                    )}
                    {held === undefined ? null : (
                      <div className="pull-request-state">
                        <PullRequestStateMenu
                          pullRequest={held}
                          queued={headerQueuedOf(overview, published, held.number)}
                          shown={shown}
                          writes={writes}
                        />
                      </div>
                    )}
                    <div className="pull-request-title-actions">
                      {overview === undefined ? null : <MergeStatus pullRequest={overview} />}
                      {held === undefined ? null : <OpenOnGitHubButton url={held.url} />}
                      {phone ? null : (
                        <PreviewControl checks={landed(parts.checks)} shown={shown} />
                      )}
                      {phone || overview === undefined ? null : (
                        <MergeControl
                          pullRequest={overview}
                          repository={repository}
                          shown={shown}
                          writes={writes}
                        />
                      )}
                    </div>
                  </div>
                  {phone && overview !== undefined ? (
                    <div className="pull-request-merge-row">
                      <MergeControl
                        pullRequest={overview}
                        repository={repository}
                        shown={shown}
                        writes={writes}
                        width={SPLIT_BUTTON_WIDTH.FULL}
                      />
                    </div>
                  ) : null}
                  <PullRequestHead
                    parts={parts}
                    standing={standing}
                    now={now}
                    writes={writes}
                    editing={{ options, picks, refreshing: pullRequestRead.out }}
                    lines={linesOf(published, changes)}
                  />
                  {phone ? <CompactTitle ref={fold.compact} title={title} /> : null}
                </header>
                <PaneBar
                  middle={
                    <ChoiceBar<PullRequestView>
                      label="Pull request"
                      items={tabsOf(parts, published, held, changes, chapters)}
                      value={view}
                      onChange={onView}
                      look={CHOICE_BAR_LOOK.UNDERLINE}
                      fold={tabsFold}
                      panels={ids}
                    />
                  }
                  menu={
                    phone || view !== PULL_REQUEST_VIEW.FILES || viewActions.held?.view !== view
                      ? undefined
                      : handedBarMenu(FILES_MENU_THING, viewActions.held.actions)
                  }
                  actions={
                    reviewable ? (
                      <PullRequestReview
                        writes={review}
                        pending={pendingReview}
                        pendingItems={drafts?.map((draft) => ({
                          key: draft.id,
                          comment: <PendingDraft draft={draft} now={now} picture={picture} />,
                        }))}
                      />
                    ) : null
                  }
                />
                <Fill
                  className={VIEW_CLASS}
                  role="tabpanel"
                  id={ids(PULL_REQUEST_VIEW.CONVERSATION).panel}
                  aria-labelledby={ids(PULL_REQUEST_VIEW.CONVERSATION).tab}
                  hidden={view !== PULL_REQUEST_VIEW.CONVERSATION}
                >
                  <ConversationView
                    pictures={pictures}
                    parts={parts}
                    url={title?.url}
                    comment={comment}
                    kept={kept}
                    landing={threadJumps.conversationLanding ?? anchors.landing}
                    shown={view === PULL_REQUEST_VIEW.CONVERSATION}
                    origin={{ pullRequest, openerId }}
                  />
                </Fill>
                <Fill
                  className={VIEW_CLASS}
                  role="tabpanel"
                  id={ids(PULL_REQUEST_VIEW.CHECKS).panel}
                  aria-labelledby={ids(PULL_REQUEST_VIEW.CHECKS).tab}
                  hidden={view !== PULL_REQUEST_VIEW.CHECKS}
                >
                  <DetailPage
                    frame={PAGE_FRAME.TOOLBAR}
                    label="Pull request checks"
                    subject={url}
                    inset={DETAIL_PAGE_INSET.READING}
                  >
                    <ChecksPart
                      pictures={pictures}
                      parts={parts}
                      live={shown && view === PULL_REQUEST_VIEW.CHECKS}
                    />
                  </DetailPage>
                </Fill>
                <Fill
                  className={VIEW_CLASS}
                  role="tabpanel"
                  id={ids(PULL_REQUEST_VIEW.CHAPTERS).panel}
                  aria-labelledby={ids(PULL_REQUEST_VIEW.CHAPTERS).tab}
                  hidden={view !== PULL_REQUEST_VIEW.CHAPTERS}
                >
                  {chaptersSeen ? (
                    <HandTabActionsContext value={viewActions.handFor(PULL_REQUEST_VIEW.CHAPTERS)}>
                      <LazyBoundary
                        fallback={
                          <SpinnerRegion delay label={PULL_REQUEST_WORDS.READING_CHAPTERS} />
                        }
                        loaded={chaptersTabLoaded}
                      >
                        <CHAPTERS_TAB
                          source={source}
                          shown={shown && view === PULL_REQUEST_VIEW.CHAPTERS}
                          tree={tree}
                          chapters={chapters}
                          changes={changes}
                          threads={changesThreads}
                          lineComments={{ pending: pendingReview, onWritten: written }}
                        />
                      </LazyBoundary>
                    </HandTabActionsContext>
                  ) : null}
                </Fill>
              </>
            )}
            <Fill
              className={VIEW_CLASS}
              role="tabpanel"
              id={ids(PULL_REQUEST_VIEW.FILES).panel}
              aria-labelledby={ids(PULL_REQUEST_VIEW.FILES).tab}
              hidden={none || view !== PULL_REQUEST_VIEW.FILES}
            >
              <DiffListTopRoomContext value={listRoom}>
                <PendingSurfaceProvider value={shown && !none && view === PULL_REQUEST_VIEW.FILES}>
                  <HandTabActionsContext value={viewActions.handFor(PULL_REQUEST_VIEW.FILES)}>
                    <RepositoryChanges
                      repository={pullRequest.repository}
                      grouped={others.length > 0}
                      open={filesOpen}
                      onOpenChange={setFilesOpen}
                    >
                      <AgentChangesTab
                        source={source}
                        shown={shown && !none && view === PULL_REQUEST_VIEW.FILES}
                        tree={tree}
                        threads={changesThreads}
                        lineComments={{ pending: pendingReview, onWritten: written }}
                        reads={changes}
                        reveal={threadJumps.filesReveal}
                        fileCount={published?.changedFiles}
                      />
                    </RepositoryChanges>
                  </HandTabActionsContext>
                  {others.map((other) => (
                    <OtherRepositoryChanges
                      key={other.address.repository}
                      other={other}
                      place={source.place}
                      workspaceId={pullRequest.workspaceId}
                      shown={shown && !none && view === PULL_REQUEST_VIEW.FILES}
                      tree={tree}
                    />
                  ))}
                </PendingSurfaceProvider>
              </DiffListTopRoomContext>
            </Fill>
          </Fill>
        </AnchorsContext>
      </ThreadJumpContext>
    </ThreadWritesProvider>
  );

  return <PendingCommentsProvider value={pendingComments}>{page}</PendingCommentsProvider>;
}
