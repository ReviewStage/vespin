import { AGENT_CALL_FAILURE, type AgentPullRequestWriteAnswerView } from "./agent-view.js";
import {
  type AgentOverviewConversation,
  type AgentOverviewPullRequest,
  CHANGES_BOUNDS,
  CHECK_STATE,
  CHECK_SUMMARY,
  type CheckState,
  type CheckSummary,
  MERGE_STATE,
  type MergeState,
  PULL_REQUEST_STATE,
  type PullRequestCheck,
  type PullRequestMerging,
  type PullRequestReviewer,
  type PullRequestState,
  REVIEW_DECISION,
  REVIEW_STATE,
  type ReviewState,
  type ReviewThread,
} from "./agent-wire.js";
import { saidWords } from "./integration-health.js";
import {
  MERGE_METHOD,
  type MergeMethod,
  PULL_REQUEST_ACTION,
  PULL_REQUEST_WRITE_OUTCOME,
  type PullRequestAction,
  type PullRequestActionRequest,
  REACTION,
  REVIEW_EVENT,
  type Reaction,
  type ReviewEvent,
} from "./pull-request-write-wire.js";
import { STATUS_TONE, type StatusTone } from "./status-tone.js";
import { andList, countWords, IRREVERSIBLE_WORDS, loadingWords, TERM } from "./words.js";

export const PULL_REQUEST_STATE_LABEL = {
  [PULL_REQUEST_STATE.OPEN]: "Open",
  [PULL_REQUEST_STATE.DRAFT]: "Draft",
  [PULL_REQUEST_STATE.MERGED]: "Merged",
  [PULL_REQUEST_STATE.CLOSED]: "Closed",
} as const satisfies Record<PullRequestState, string>;

export const PULL_REQUEST_MARK_QUEUED = "queued";

export type PullRequestMarkState = PullRequestState | typeof PULL_REQUEST_MARK_QUEUED;

export const PULL_REQUEST_TONE = {
  [PULL_REQUEST_STATE.OPEN]: STATUS_TONE.COMPLETE,
  [PULL_REQUEST_STATE.DRAFT]: STATUS_TONE.NEUTRAL,
  [PULL_REQUEST_STATE.MERGED]: STATUS_TONE.MERGED,
  [PULL_REQUEST_STATE.CLOSED]: STATUS_TONE.DANGER,
  [PULL_REQUEST_MARK_QUEUED]: STATUS_TONE.ATTENTION,
} as const satisfies Record<PullRequestMarkState, StatusTone>;

export interface PullRequestMarked {
  readonly number: number;
  readonly state: PullRequestState;
  readonly queued?: true | undefined;
  readonly checks?: CheckSummary | undefined;
}

export function pullRequestMarkState(pullRequest: {
  readonly state: PullRequestState;
  readonly queued?: boolean | undefined;
}): PullRequestMarkState {
  return pullRequest.queued === true && pullRequest.state === PULL_REQUEST_STATE.OPEN
    ? PULL_REQUEST_MARK_QUEUED
    : pullRequest.state;
}

export const QUEUED_LABEL = "Queued";

export function pullRequestMarkLabel(pullRequest: {
  readonly state: PullRequestState;
  readonly queued?: boolean | undefined;
}): string {
  const mark = pullRequestMarkState(pullRequest);

  return mark === PULL_REQUEST_MARK_QUEUED ? QUEUED_LABEL : PULL_REQUEST_STATE_LABEL[mark];
}

export function queuedLabel(position: number | undefined): string {
  return position === undefined ? QUEUED_LABEL : `${QUEUED_LABEL} #${position}`;
}

export const REVIEW_PICKER_WORDS = {
  REVIEWER: "Reviewer",
  LABEL: "Label",
  REVIEWERS_MENU: "Request a review",
  LABELS_MENU: "Labels",
  TEAM: "Team",
  READING: loadingWords("the repository"),
  FAILED: "Couldn't load the repository.",
  NO_REVIEWERS: "Nobody else may be asked.",
  NO_LABELS: "This repository has no labels.",
} as const;

export const STACK_WORDS = {
  CHIP: "Stack",
  MENU: "Pull requests in the stack",
} as const;

export interface StackPlace {
  readonly at: number;
  readonly of: number;
}

export function stackPlaceOf(
  stack: readonly { readonly number: number }[],
  number: number,
): StackPlace | undefined {
  const index = stack.findIndex((entry) => entry.number === number);

  return stack.length > 1 && index !== -1 ? { at: index + 1, of: stack.length } : undefined;
}

export function stackHeard(place: StackPlace): string {
  return `${STACK_WORDS.CHIP}, ${place.at} of ${place.of}`;
}

export const QUEUE_WARNING =
  "Removing this pull request from the queue could impact other pull requests in the queue.";

export type PullRequestStateAction =
  | typeof PULL_REQUEST_ACTION.READY_FOR_REVIEW
  | typeof PULL_REQUEST_ACTION.CONVERT_TO_DRAFT
  | typeof PULL_REQUEST_ACTION.CLOSE
  | typeof PULL_REQUEST_ACTION.REOPEN;

export const PULL_REQUEST_STATE_ACTION_WORDS = {
  [PULL_REQUEST_ACTION.READY_FOR_REVIEW]: "Ready for review",
  [PULL_REQUEST_ACTION.CONVERT_TO_DRAFT]: "Convert to draft",
  [PULL_REQUEST_ACTION.CLOSE]: "Close pull request",
  [PULL_REQUEST_ACTION.REOPEN]: "Reopen pull request",
} as const satisfies Record<PullRequestStateAction, string>;

export const PULL_REQUEST_TITLE_WORDS = {
  EDIT: "Edit title",
  SAVE: "Save",
} as const;

export function isStateAction(
  action: PullRequestAction | undefined,
): action is PullRequestStateAction {
  return action !== undefined && action in PULL_REQUEST_STATE_ACTION_WORDS;
}

export function pullRequestStateActions(
  state: PullRequestState,
  queued: boolean,
): readonly PullRequestStateAction[] {
  if (queued && state === PULL_REQUEST_STATE.OPEN) return [PULL_REQUEST_ACTION.CLOSE];

  switch (state) {
    case PULL_REQUEST_STATE.DRAFT:
      return [PULL_REQUEST_ACTION.READY_FOR_REVIEW, PULL_REQUEST_ACTION.CLOSE];
    case PULL_REQUEST_STATE.OPEN:
      return [PULL_REQUEST_ACTION.CONVERT_TO_DRAFT, PULL_REQUEST_ACTION.CLOSE];
    case PULL_REQUEST_STATE.CLOSED:
      return [PULL_REQUEST_ACTION.REOPEN];
    case PULL_REQUEST_STATE.MERGED:
      return [];
  }
}

export const CLOSE_WORDS = {
  QUESTION: "Close this pull request?",
  QUEUED: `Closing it takes it out of the merge queue, and reopening it does not queue it again. ${QUEUE_WARNING}`,
  UNKNOWN: `Couldn't tell whether this pull request is in the merge queue. If it is, closing it takes it out, and reopening it does not queue it again. ${QUEUE_WARNING}`,
  RUNNING: "Closing",
  CLOSED: "Pull request closed",
  CLOSED_NAMED: "Closed",
  REOPEN: "Reopen",
} as const;

export const REVIEW_WORDS = {
  [REVIEW_STATE.APPROVED]: "Approved",
  [REVIEW_STATE.CHANGES_REQUESTED]: "Changes requested",
  [REVIEW_STATE.DISMISSED]: "Dismissed",
  [REVIEW_STATE.COMMENTED]: "Commented",
  [REVIEW_STATE.REQUESTED]: "Review requested",
} as const satisfies Record<ReviewState, string>;

export const MERGE_ACTION = {
  MERGE: "merge",
  MERGE_WHEN_READY: "merge-when-ready",
  ENABLE_AUTO_MERGE: "enable-auto-merge",
  DISABLE_AUTO_MERGE: "disable-auto-merge",
  DEQUEUE: "dequeue",
  BYPASS: "bypass",
} as const;

export type MergeAction = (typeof MERGE_ACTION)[keyof typeof MERGE_ACTION];

export const MERGE_PRESS_WORDS = {
  [MERGE_METHOD.MERGE]: "Merge pull request",
  [MERGE_METHOD.SQUASH]: "Squash and merge",
  [MERGE_METHOD.REBASE]: "Rebase and merge",
} as const satisfies Record<MergeMethod, string>;

export const MERGE_METHOD_WORDS = {
  [MERGE_METHOD.MERGE]: "Create a merge commit",
  [MERGE_METHOD.SQUASH]: "Squash and merge",
  [MERGE_METHOD.REBASE]: "Rebase and merge",
} as const satisfies Record<MergeMethod, string>;

const METHOD_NOUNS = {
  [MERGE_METHOD.MERGE]: "merge commit",
  [MERGE_METHOD.SQUASH]: "squash",
  [MERGE_METHOD.REBASE]: "rebase",
} as const satisfies Record<MergeMethod, string>;

export const MERGE_WORDS = {
  MERGE_WHEN_READY: "Merge when ready",
  ENABLE_AUTO_MERGE: "Enable auto-merge",
  DISABLE_AUTO_MERGE: "Disable auto-merge",
  DEQUEUE: "Remove from queue",
  MERGE_QUESTION: "Merge this pull request?",
  DEQUEUE_QUESTION: "Remove from the merge queue?",
  BYPASS: "Bypass rules and merge",
  BYPASS_QUESTION: "Merge without waiting for requirements?",
  CHOOSE_METHOD: "Choose how to merge",
  autoMerge: (method: MergeMethod | null) =>
    method === null ? "Auto-merge is on" : `Auto-merge is on (${METHOD_NOUNS[method]})`,
} as const;

export const MERGE_BUSY_WORDS = {
  [PULL_REQUEST_ACTION.MERGE]: "Merging",
  [PULL_REQUEST_ACTION.ENABLE_AUTO_MERGE]: "Turning on auto-merge",
  [PULL_REQUEST_ACTION.DISABLE_AUTO_MERGE]: "Turning off auto-merge",
  [PULL_REQUEST_ACTION.DEQUEUE]: "Removing from queue",
} as const;

export type MergeWrite = keyof typeof MERGE_BUSY_WORDS;

export function isMergeWrite(action: PullRequestAction | undefined): action is MergeWrite {
  return action !== undefined && action in MERGE_BUSY_WORDS;
}

const MERGEABLE: ReadonlySet<MergeState> = new Set([MERGE_STATE.CLEAN, MERGE_STATE.UNSTABLE]);

const BYPASSABLE: ReadonlySet<MergeState> = new Set([MERGE_STATE.BLOCKED, MERGE_STATE.BEHIND]);

function mergeActionOf(
  merge: MergeState,
  merging: PullRequestMerging,
  canBypassRules: boolean,
): MergeAction | undefined {
  if (merging.queued !== null) return MERGE_ACTION.DEQUEUE;

  if (merging.autoMerge !== null) return MERGE_ACTION.DISABLE_AUTO_MERGE;

  if (merge === MERGE_STATE.CONFLICTS || merge === MERGE_STATE.DRAFT) return undefined;

  if (merging.queue) return MERGE_ACTION.MERGE_WHEN_READY;

  if (merging.methods.length === 0) return undefined;

  if (MERGEABLE.has(merge)) return MERGE_ACTION.MERGE;
  const waiting = merging.checks === CHECK_SUMMARY.PENDING;

  if (merging.autoMergeAllowed && waiting) return MERGE_ACTION.ENABLE_AUTO_MERGE;

  return canBypassRules && BYPASSABLE.has(merge) ? MERGE_ACTION.BYPASS : undefined;
}

export function mergeActionFor(pullRequest: AgentOverviewPullRequest): MergeAction | undefined {
  const { merging } = pullRequest;

  if (merging === undefined || pullRequest.state !== PULL_REQUEST_STATE.OPEN) return undefined;

  return mergeActionOf(pullRequest.merge, merging, pullRequest.canBypassRules === true);
}

export interface MergeRequest {
  readonly words: string;
  readonly request: Extract<PullRequestActionRequest, { readonly action: MergeWrite }>;
}

export function mergeRequestOf(
  action: MergeAction,
  method: MergeMethod,
  headSha: string,
): MergeRequest;
export function mergeRequestOf(
  action: MergeAction | undefined,
  method: MergeMethod | undefined,
  headSha: string,
): MergeRequest | undefined;
export function mergeRequestOf(
  action: MergeAction | undefined,
  method: MergeMethod | undefined,
  headSha: string,
): MergeRequest | undefined {
  switch (action) {
    case MERGE_ACTION.MERGE:
      if (method === undefined) return undefined;

      return {
        words: MERGE_PRESS_WORDS[method],
        request: { action: PULL_REQUEST_ACTION.MERGE, method, headSha },
      };
    case MERGE_ACTION.BYPASS:
      if (method === undefined) return undefined;

      return {
        words: MERGE_WORDS.BYPASS,
        request: { action: PULL_REQUEST_ACTION.MERGE, method, headSha, bypass: true },
      };
    case MERGE_ACTION.ENABLE_AUTO_MERGE:
      if (method === undefined) return undefined;

      return {
        words: MERGE_WORDS.ENABLE_AUTO_MERGE,
        request: { action: PULL_REQUEST_ACTION.ENABLE_AUTO_MERGE, method, headSha },
      };
    case MERGE_ACTION.MERGE_WHEN_READY:
      return {
        words: MERGE_WORDS.MERGE_WHEN_READY,
        request: { action: PULL_REQUEST_ACTION.ENABLE_AUTO_MERGE, headSha },
      };
    case MERGE_ACTION.DISABLE_AUTO_MERGE:
      return {
        words: MERGE_WORDS.DISABLE_AUTO_MERGE,
        request: { action: PULL_REQUEST_ACTION.DISABLE_AUTO_MERGE },
      };
    case MERGE_ACTION.DEQUEUE:
      return {
        words: MERGE_WORDS.DEQUEUE,
        request: { action: PULL_REQUEST_ACTION.DEQUEUE },
      };
    case undefined:
      return undefined;
  }
}

export function isLivePullRequest(pullRequest: AgentOverviewPullRequest): boolean {
  return (
    pullRequest.state === PULL_REQUEST_STATE.OPEN || pullRequest.state === PULL_REQUEST_STATE.DRAFT
  );
}

const HELD_WORDS = ", so it can't be merged yet";

function blockedWords(merging: PullRequestMerging | undefined, held: boolean): string | undefined {
  if (merging === undefined) return undefined;
  const plain = (words: string) => (held ? `${words}${HELD_WORDS}` : words);

  if (merging.review === REVIEW_DECISION.CHANGES_REQUESTED) return plain("Changes were requested");

  if (merging.review === REVIEW_DECISION.REVIEW_REQUIRED) {
    return plain("A required review is missing");
  }

  if (merging.checks === CHECK_SUMMARY.PENDING) return "Waiting on required checks";

  if (merging.checks === CHECK_SUMMARY.FAILING) return "Required checks are failing";

  return undefined;
}

function mergeWords(merge: MergeState, base: string): string {
  switch (merge) {
    case MERGE_STATE.CLEAN:
      return "Ready to merge";
    case MERGE_STATE.UNSTABLE:
      return "Can merge, though some checks are not passing";
    case MERGE_STATE.BLOCKED:
      return "Merging is blocked by a required review or check";
    case MERGE_STATE.BEHIND:
      return `Behind ${base}; it must be brought up to date`;
    case MERGE_STATE.CONFLICTS:
      return `Conflicts with ${base}`;
    case MERGE_STATE.DRAFT:
      return "A draft; mark it ready for review to merge";
    case MERGE_STATE.UNKNOWN:
      return "GitHub is still checking whether it merges";
  }
}

export function mergeSentence(
  pullRequest: AgentOverviewPullRequest,
  action: MergeAction | undefined,
  { queueShown = false }: { readonly queueShown?: boolean } = {},
): string {
  const { merging } = pullRequest;

  const merge =
    pullRequest.state === PULL_REQUEST_STATE.DRAFT ? MERGE_STATE.DRAFT : pullRequest.merge;

  const line = mergeWords(merge, pullRequest.base);
  const blocked = merge === MERGE_STATE.BLOCKED;
  const standing = (blocked ? blockedWords(merging, action === undefined) : undefined) ?? line;
  const queued = merging?.queued ?? null;
  const autoMerge = merging?.autoMerge ?? null;

  const lead =
    queued !== null && !queueShown
      ? queuedLabel(queued.position)
      : autoMerge !== null
        ? MERGE_WORDS.autoMerge(autoMerge.method)
        : undefined;

  return lead === undefined ? standing : `${lead}. ${standing}`;
}

export function bypassSentence(pullRequest: AgentOverviewPullRequest, method: MergeMethod): string {
  const { base } = pullRequest;

  return `${mergeSentence(pullRequest, MERGE_ACTION.BYPASS)}. This merges it into ${base} now by ${METHOD_NOUNS[method]}, as you on GitHub, bypassing the rules ${base} requires.`;
}

const DESCRIPTION_FOLD = { LINES: 12, CHARACTERS: 900 } as const;

export function descriptionFolds(markdown: string): boolean {
  const lines = markdown.split("\n").filter((line) => line.trim() !== "").length;

  return lines > DESCRIPTION_FOLD.LINES || markdown.length > DESCRIPTION_FOLD.CHARACTERS;
}

export const THREAD_STATE_WORDS = {
  RESOLVED: "Resolved",
  OUTDATED: "Outdated",
} as const;

export const THREAD_ACT_WORDS = {
  REPLY: "Reply",
  REPLYING: "Replying",
  RESOLVE: "Resolve",
  RESOLVING: "Resolving",
  REOPEN: "Reopen",
  REOPENING: "Reopening",
} as const;

export function threadLineSpan(
  thread: Pick<ReviewThread, "line" | "startLine" | "originalLine" | "originalStartLine">,
): string | undefined {
  const line = thread.line ?? thread.originalLine;
  const start = thread.line === null ? thread.originalStartLine : thread.startLine;

  if (line === null) return undefined;

  return start === null || start === line ? `L${line}` : `L${start}–${line}`;
}

export function threadStateWords(
  thread: Pick<ReviewThread, "resolved" | "outdated">,
): readonly string[] {
  return [
    ...(thread.resolved ? [THREAD_STATE_WORDS.RESOLVED] : []),
    ...(thread.outdated ? [THREAD_STATE_WORDS.OUTDATED] : []),
  ];
}

export const REACTION_FACES = {
  [REACTION.THUMBS_UP]: { emoji: "👍", name: "thumbs up", item: "Thumbs up" },
  [REACTION.THUMBS_DOWN]: { emoji: "👎", name: "thumbs down", item: "Thumbs down" },
  [REACTION.LAUGH]: { emoji: "😄", name: "laugh", item: "Laugh" },
  [REACTION.HOORAY]: { emoji: "🎉", name: "hooray", item: "Hooray" },
  [REACTION.CONFUSED]: { emoji: "😕", name: "confused", item: "Confused" },
  [REACTION.HEART]: { emoji: "❤️", name: "heart", item: "Heart" },
  [REACTION.ROCKET]: { emoji: "🚀", name: "rocket", item: "Rocket" },
  [REACTION.EYES]: { emoji: "👀", name: "eyes", item: "Eyes" },
} as const satisfies Record<
  Reaction,
  { readonly emoji: string; readonly name: string; readonly item: string }
>;

export function moreRepliesWords(count: number): string {
  return `${countWords(count, { one: "more reply", many: "more replies" })} on GitHub`;
}

export const ADD_REACTION_WORDS = "Add reaction";

export function reactedWho(names: readonly string[], count: number): string {
  const others = count - names.length;

  if (names.length === 0) return String(count);

  return andList(others > 0 ? [...names, `${others} more`] : names);
}

export function reactedWords(names: readonly string[], count: number, name: string): string {
  return `${reactedWho(names, count)} reacted with ${name}`;
}

export const CHECK_WORDS = {
  [CHECK_STATE.FAILED]: "failed",
  [CHECK_STATE.PENDING]: "running",
  [CHECK_STATE.PASSED]: "passed",
  [CHECK_STATE.SKIPPED]: "skipped",
} as const satisfies Record<CheckState, string>;

export const CHECK_SUMMARY_WORDS = {
  [CHECK_SUMMARY.FAILING]: "failing",
  [CHECK_SUMMARY.PENDING]: "running",
  [CHECK_SUMMARY.PASSING]: "passing",
  [CHECK_SUMMARY.NONE]: "none",
} as const satisfies Record<CheckSummary, string>;

export function checksSummaryOf(checks: readonly PullRequestCheck[]): CheckSummary {
  if (checks.some((check) => check.state === CHECK_STATE.FAILED)) return CHECK_SUMMARY.FAILING;

  if (checks.some((check) => check.state === CHECK_STATE.PENDING)) return CHECK_SUMMARY.PENDING;

  return checks.length === 0 ? CHECK_SUMMARY.NONE : CHECK_SUMMARY.PASSING;
}

const CHECK_LINE_ORDER = [
  CHECK_STATE.FAILED,
  CHECK_STATE.PENDING,
  CHECK_STATE.PASSED,
  CHECK_STATE.SKIPPED,
] as const satisfies readonly CheckState[];

export function checksLineOf(checks: readonly PullRequestCheck[]): string | undefined {
  const parts = CHECK_LINE_ORDER.flatMap((state) => {
    const count = checks.filter((check) => check.state === state).length;

    return count === 0 ? [] : [`${count} ${CHECK_WORDS[state]}`];
  });

  return parts.length === 0 ? undefined : parts.join(" · ");
}

export function checksCountOf(checks: readonly PullRequestCheck[], summary: CheckSummary): number {
  if (summary === CHECK_SUMMARY.FAILING) {
    return checks.filter((check) => check.state === CHECK_STATE.FAILED).length;
  }

  if (summary === CHECK_SUMMARY.PENDING) {
    return checks.filter((check) => check.state === CHECK_STATE.PENDING).length;
  }

  return checks.length;
}

export const REVIEW_EVENT_WORDS = {
  [REVIEW_EVENT.COMMENT]: "Comment",
  [REVIEW_EVENT.APPROVE]: "Approve",
  [REVIEW_EVENT.REQUEST_CHANGES]: "Request changes",
} as const satisfies Record<ReviewEvent, string>;

export const REVIEW_SUBMIT_WORDS = {
  REVIEW: "Review",
  LEAD: "Submitted on GitHub as you.",
  CHANGES_PLACEHOLDER: "Summarize the requested changes",
  OPTIONAL_PLACEHOLDER: "Leave a summary comment (optional)",
} as const;

export function pendingCommentsWords(count: number): string {
  return countWords(count, { one: "pending comment", many: "pending comments" });
}

export function reviewSubmitLead(pending: number): string {
  return pending === 0
    ? REVIEW_SUBMIT_WORDS.LEAD
    : `${REVIEW_SUBMIT_WORDS.LEAD} ${pendingCommentsWords(pending)} will be published.`;
}

export const DISCARD_REVIEW_WORDS = {
  MENU: "Discard pending review…",
  QUESTION: "Discard your pending review?",
  MESSAGE: `This deletes every pending comment you added to it. ${IRREVERSIBLE_WORDS}`,
  ACT: "Discard review",
} as const;

export function reviewersOf(
  requested: readonly AgentOverviewPullRequest["requested"][number][],
  standings: readonly PullRequestReviewer[],
  author: string | undefined,
): readonly PullRequestReviewer[] {
  const by = new Map<string, PullRequestReviewer>();

  for (const reviewer of standings) by.set(reviewer.by.login, reviewer);

  for (const person of requested) {
    if (by.get(person.login)?.state === REVIEW_STATE.CHANGES_REQUESTED) continue;
    by.set(person.login, { by: person, state: REVIEW_STATE.REQUESTED });
  }

  const named = [...by.values()].filter((reviewer) => reviewer.by.login !== author);

  return [
    ...named.filter((reviewer) => !reviewer.by.bot),
    ...named.filter((reviewer) => reviewer.by.bot),
  ].slice(0, CHANGES_BOUNDS.MAX_PEOPLE);
}

export function conversationCount(conversation: AgentOverviewConversation): number {
  const threads = conversation.conversation.reduce(
    (sum, entry) => sum + (entry.threads?.length ?? 0),
    0,
  );

  return conversation.earlier + conversation.conversation.length + threads;
}

export function unresolvedThreadCount(conversation: AgentOverviewConversation): number {
  return conversation.conversation.reduce(
    (sum, entry) => sum + (entry.threads ?? []).filter((thread) => !thread.resolved).length,
    0,
  );
}

export function unresolvedWords(count: number): string {
  return countWords(count, { one: "unresolved conversation", many: "unresolved conversations" });
}

export const PULL_REQUEST_WRITE_WORDS = {
  SIGN_IN: "Sign in with GitHub to make this change as you.",
  REFUSED: "GitHub refused this change.",
  SOURCE: "GitHub",
  NOT_FOUND: "This pull request can no longer be found.",
  UNREACHED: "GitHub could not be reached. Try again in a moment.",
} as const;

export function pullRequestWriteWords(
  answer: AgentPullRequestWriteAnswerView,
): { readonly words: string; readonly said?: string } | undefined {
  if ("failure" in answer) {
    return {
      words:
        answer.failure === AGENT_CALL_FAILURE.NOT_FOUND
          ? PULL_REQUEST_WRITE_WORDS.NOT_FOUND
          : PULL_REQUEST_WRITE_WORDS.UNREACHED,
    };
  }

  switch (answer.outcome) {
    case PULL_REQUEST_WRITE_OUTCOME.DONE:
      return undefined;
    case PULL_REQUEST_WRITE_OUTCOME.SIGN_IN_REQUIRED:
      return { words: PULL_REQUEST_WRITE_WORDS.SIGN_IN };
    case PULL_REQUEST_WRITE_OUTCOME.REFUSED:
      return {
        words: PULL_REQUEST_WRITE_WORDS.REFUSED,
        said: saidWords(PULL_REQUEST_WRITE_WORDS.SOURCE, answer.words),
      };
  }
}

export const PULL_REQUEST_READ_WORDS = {
  READING: "Loading pull request",
  READING_CHECKS: "Loading checks",
  READING_CONVERSATION: "Loading conversation",
  FAILED: "Couldn't load the pull request.",
  CHECKS_FAILED: "Couldn't load the checks.",
  CONVERSATION_FAILED: "Couldn't load the conversation.",
  NO_PULL_REQUEST: "No pull request yet.",
  NO_CHECKS: "No checks have run on this pull request.",
  NO_CONVERSATION: "Nobody has commented yet.",
  commentCount: (count: number) => countWords(count, TERM.COMMENT),
  earlierCount: (count: number) =>
    `${countWords(count, { one: "earlier comment", many: "earlier comments" })} on GitHub`,
  earlierToRead: (count: number) =>
    countWords(count, { one: "earlier comment", many: "earlier comments" }),
  READING_EARLIER: "Loading earlier comments",
  EARLIER_FAILED: "Couldn't load the earlier comments.",
} as const;

export function conversationOlderBefore(
  conversation: Pick<AgentOverviewConversation, "conversation" | "earlier"> | undefined,
): string | undefined {
  if (conversation === undefined || conversation.earlier === 0) return undefined;

  return conversation.conversation.every((entry) => entry.id !== undefined)
    ? conversation.conversation[0]?.id
    : undefined;
}
