import {
  ACTION_RESULT_STATUS,
  type AgentMessageMetadata,
  type CarryOnLineMetadata,
  type CommentLineMetadata,
  GITHUB_CHECK_CONCLUSION,
  GITHUB_LINE_EVENT,
  type GitHubCheckConclusion,
  type GitHubLineMetadata,
  isDeveloperLine,
  isFailingConclusion,
  isRecord,
  isWireNumber,
  MESSAGE_CHANNEL,
  MESSAGE_ROLE,
  type SlackLineMetadata,
  START_LINE_BRIEF,
  type SuggestedBy,
  THREAD_LINE_EVENT,
  type ThreadLineMetadata,
  USER_MESSAGE_METADATA,
  type UserMessageMetadata,
} from "@repo/wire";
import { Option, Schema } from "effect";
import { AGENT_PART, type AgentPart, agentParts, messageWords } from "./agent-parts.js";
import { AGENT_TOOL, CLAUDE_CODE_TOOL } from "./agent-tools.js";
import {
  AGENT_SENDER,
  type AgentSender,
  type AgentTranscriptMessage,
  agentMessageWords,
  CHECK_STATE,
  type CheckState,
  REVIEW_STATE,
  type ReviewState,
} from "./agent-wire.js";
import { MEDIA_EXTENSION } from "./conversation-picture-wire.js";
import type { DescriptionCommentThread } from "./description-comment-wire.js";
import { threadLineWords } from "./inbox-wire.js";
import {
  GITHUB_PAGE,
  gitHubPageLink,
  LINK_DESTINATION,
  markdownLink,
  readLink,
  readMarkdownLink,
} from "./link-grammar.js";
import { messageFileChips } from "./message-files.js";
import { previewPicturesOf } from "./message-preview-wire.js";
import { suggestionWords } from "./reply-button-wire.js";
import { MESSAGE_BLOCK, messageText } from "./reply-quote.js";
import { workingTime } from "./time-format.js";
import { isVoiceLine } from "./voice-call-lines.js";
import { countWords, TERM } from "./words.js";

const readUserMetadata = Schema.decodeUnknownOption(USER_MESSAGE_METADATA);

export function agentMessageOf(message: AgentTranscriptMessage): AgentMessageMetadata | undefined {
  const read = userMetadataOf(message);

  return read?.channel === MESSAGE_CHANNEL.AGENT_MESSAGE ? read : undefined;
}

export function isPersonChatMetadata(metadata: UserMessageMetadata): boolean {
  if (!isDeveloperLine(metadata) || !("channel" in metadata)) return false;

  if (metadata.channel === MESSAGE_CHANNEL.TYPED) return metadata.app_words !== true;

  if (metadata.channel === MESSAGE_CHANNEL.START) return metadata.brief === START_LINE_BRIEF.PROMPT;

  return (
    metadata.channel === MESSAGE_CHANNEL.VOICE ||
    metadata.channel === MESSAGE_CHANNEL.SUGGESTION ||
    metadata.channel === MESSAGE_CHANNEL.SLACK
  );
}

export function isWakeupLine(message: AgentTranscriptMessage): boolean {
  return userMetadataOf(message)?.channel === MESSAGE_CHANNEL.APP;
}

export function carryOnLineOf(message: AgentTranscriptMessage): CarryOnLineMetadata | undefined {
  const read = userMetadataOf(message);

  return read?.channel === MESSAGE_CHANNEL.CARRY_ON ? read : undefined;
}

export const WAKEUP_LINE_LEAD = "woke up";

export function wakeupLineSubject(delayMs: number): string {
  return `${workingTime(delayMs)} wakeup`;
}

const SECOND_MS = 1_000;

const WAKEUP_TOOLS: ReadonlySet<string> = new Set([
  CLAUDE_CODE_TOOL.SCHEDULE_WAKEUP,
  AGENT_TOOL.SCHEDULE_WAKEUP,
]);

function booksWakeup(part: AgentPart): boolean {
  if (part.kind !== AGENT_PART.TOOL || !WAKEUP_TOOLS.has(part.tool)) return false;

  if (isRecord(part.input) && part.input.stop === true) return false;

  return !(isRecord(part.output) && part.output.status === ACTION_RESULT_STATUS.REJECTED);
}

export function wakeupDelayOf(turn: AgentTranscriptMessage | undefined): number | undefined {
  if (turn === undefined) return undefined;
  const call = agentParts(turn).findLast(booksWakeup);

  if (call?.kind !== AGENT_PART.TOOL) return undefined;
  const booked = isRecord(call.output) ? call.output.wakeup : undefined;

  const held =
    isRecord(booked) && isWireNumber(booked.delaySeconds) ? booked.delaySeconds : undefined;

  const asked =
    isRecord(call.input) && isWireNumber(call.input.delaySeconds)
      ? call.input.delaySeconds
      : undefined;

  const seconds = held ?? asked;

  return seconds === undefined ? undefined : seconds * SECOND_MS;
}

export function threadLineOf(message: AgentTranscriptMessage): ThreadLineMetadata | undefined {
  const read = userMetadataOf(message);

  return read?.channel === MESSAGE_CHANNEL.THREAD ? read : undefined;
}

const MEDIA_ASK_LEAD =
  /^.+? sent you a comment thread on media "([^"]+)"(?: of the task "[^"]+")? to answer \(thread ([^)]+)\)\.$/u;

const MEDIA_ASK_PLACE =
  /^On media ([^,:\s]+)(?:, at [^,]+)?(?:, normalized (?:box|point) \([^)]+\))?(?:: ".*")?$/u;

const MEDIA_ASK_TAIL = /^Read the thread, then answer in this thread with `reply_to_comment`/u;

function mediaCommentAskOf(text: string): CommentLineMetadata | undefined {
  const sections = text.split("\n\n");

  if (sections.length < 3) return undefined;
  const headerLines = sections[0]?.split("\n") ?? [];

  if (headerLines.length !== 2) return undefined;
  const lead = MEDIA_ASK_LEAD.exec(headerLines[0] ?? "");
  const place = MEDIA_ASK_PLACE.exec(headerLines[1] ?? "");

  if (lead === null || place === null || lead[1] !== place[1]) return undefined;
  const tail = sections.at(-1) ?? "";

  if (!MEDIA_ASK_TAIL.test(tail)) return undefined;
  const mediaId = lead[1];
  const threadId = lead[2];

  if (mediaId === undefined || threadId === undefined) return undefined;
  const body = sections.slice(1, -1).join("\n\n").trim();

  if (body === "") return undefined;
  const lines = body.split("\n");

  const stripped =
    lines.length === 1
      ? body.replace(/^[^:\n]+:\s+/u, "")
      : lines.map((line) => line.replace(/^[^:\n]+:\s+/u, "")).join("\n");

  return {
    channel: MESSAGE_CHANNEL.COMMENT,
    thread_id: threadId,
    media_id: mediaId,
    words: stripped,
  };
}

export function commentLineOf(message: AgentTranscriptMessage): CommentLineMetadata | undefined {
  const read = userMetadataOf(message);

  if (read?.channel === MESSAGE_CHANNEL.COMMENT && read.words !== undefined) return read;

  return mediaCommentAskOf(messageWords(message));
}

export interface MediaCommentReplyLine {
  readonly line: CommentLineMetadata & { readonly media_id: string };
  readonly name: string;
  readonly words: string;
}

export function mediaCommentReplyText({
  href,
  quote,
  words,
}: {
  readonly href: string;
  readonly quote: string;
  readonly words: string;
}): string {
  return `${markdownLink(commentedMediaName({ quote }) ?? PICTURE_WORDS, href)}\n\n${words}`;
}

export function mediaCommentReplyOf(text: string): MediaCommentReplyLine | undefined {
  const split = text.indexOf("\n\n");

  if (split <= 0) return undefined;
  const lead = readMarkdownLink(text.slice(0, split).trim());

  if (lead === undefined) return undefined;
  const place = readLink(lead.target)?.place;

  if (place?.kind !== LINK_DESTINATION.COMMENT || !("mediaId" in place)) return undefined;
  const words = text.slice(split + 2).trim();

  if (words === "") return undefined;

  return {
    line: {
      channel: MESSAGE_CHANNEL.COMMENT,
      thread_id: place.threadId,
      media_id: place.mediaId,
      ...("taskId" in place ? { task_id: place.taskId } : undefined),
      ...("agentId" in place ? { agent_id: place.agentId } : undefined),
      words,
    },
    name: lead.label,
    words,
  };
}

export function commentLineWords(line: CommentLineMetadata): string {
  const words = line.words ?? "";

  if (line.quote === undefined || line.quote === "") return words;

  return messageText([
    { kind: MESSAGE_BLOCK.QUOTE, words: line.quote },
    { kind: MESSAGE_BLOCK.WORDS, lines: words.split("\n") },
  ]);
}

export function slackLineOf(message: AgentTranscriptMessage): SlackLineMetadata | undefined {
  const read = userMetadataOf(message);

  return read?.channel === MESSAGE_CHANNEL.SLACK ? read : undefined;
}

export function suggestedByOf(message: AgentTranscriptMessage): SuggestedBy | undefined {
  const read = userMetadataOf(message);

  if (read?.channel === MESSAGE_CHANNEL.SUGGESTION) return read.suggested_by;

  return read?.channel === MESSAGE_CHANNEL.START ? read.suggested_by : undefined;
}

export function suggestionStartOf(message: AgentTranscriptMessage): SuggestedBy | undefined {
  const read = userMetadataOf(message);

  return read?.channel === MESSAGE_CHANNEL.START ? read.suggested_by : undefined;
}

export function shownLineWords(message: AgentTranscriptMessage): string {
  const words = messageWords(message);

  if (message.role !== MESSAGE_ROLE.USER) return words;

  if (agentMessageOf(message) !== undefined) return agentMessageWords(words) ?? words;
  const comment = commentLineOf(message);

  if (comment !== undefined) return commentLineWords(comment);
  const slack = slackLineOf(message);

  if (slack !== undefined) return slack.words;

  if (suggestedByOf(message) !== undefined) return suggestionWords(words);
  const thread = threadLineOf(message);

  return thread === undefined ? words : threadLineWords(words, thread.event);
}

const FORWARDED_SENDERS: ReadonlySet<AgentSender["kind"]> = new Set([
  undefined,
  AGENT_SENDER.MEMBER,
  AGENT_SENDER.FORMER,
  AGENT_SENDER.SLACK,
]);

export function mayForwardLine(message: AgentTranscriptMessage): boolean {
  if (isVoiceLine(message)) return false;

  if (message.role !== MESSAGE_ROLE.USER) {
    return message.role === MESSAGE_ROLE.ASSISTANT && shownLineWords(message) !== "";
  }

  const metadata = userMetadataOf(message);

  if (metadata === undefined || message.sentBy === undefined) return false;

  const said = metadata.channel === MESSAGE_CHANNEL.AGENT_MESSAGE || isPersonChatMetadata(metadata);

  return (
    said &&
    FORWARDED_SENDERS.has(message.sentBy.kind) &&
    (shownLineWords(message) !== "" || linePicturesOf(message).length > 0)
  );
}

export function linePicturesOf(
  message: AgentTranscriptMessage,
): ReturnType<typeof previewPicturesOf> {
  return previewPicturesOf(
    messageFileChips(message).map(({ mediaId, name, mediaType }) => ({
      ...(mediaId === undefined ? undefined : { id: mediaId }),
      name,
      mediaType,
    })),
  );
}

export function githubLineOf(message: AgentTranscriptMessage): GitHubLineMetadata | undefined {
  const read = userMetadataOf(message);

  return read?.channel === MESSAGE_CHANNEL.GITHUB ? read : undefined;
}

const VERDICT_WORDS: ReadonlyMap<string, string> = new Map([
  ["approved", "approved"],
  ["changes_requested", "requested changes on"],
]);

const REVIEWED = "reviewed";

const COMMENTED = "commented on";

const DEQUEUED = "dequeued";

const MERGED = "merged";

const CLOSED = "closed";

export const CONCLUSION_WORDS = {
  [GITHUB_CHECK_CONCLUSION.SUCCESS]: "Passed",
  [GITHUB_CHECK_CONCLUSION.FAILURE]: "Failed",
  [GITHUB_CHECK_CONCLUSION.NEUTRAL]: "Neutral",
  [GITHUB_CHECK_CONCLUSION.CANCELED]: "Canceled",
  [GITHUB_CHECK_CONCLUSION.SKIPPED]: "Skipped",
  [GITHUB_CHECK_CONCLUSION.TIMED_OUT]: "Timed out",
  [GITHUB_CHECK_CONCLUSION.ACTION_REQUIRED]: "Needs action",
  [GITHUB_CHECK_CONCLUSION.STALE]: "Stale",
  [GITHUB_CHECK_CONCLUSION.STARTUP_FAILURE]: "Failed to start",
} as const satisfies Record<GitHubCheckConclusion, string>;

const SOME_FAILED_WORDS = /\bAt least one failed\b/u;

type GitHubLineCheck = NonNullable<GitHubLineMetadata["checks"]>[number];

interface GitHubLineHead {
  readonly event: string;
  readonly does: string;
  readonly target: string;
}

function githubChecksFailed(line: GitHubLineMetadata, words: string): boolean {
  if (line.event === GITHUB_LINE_EVENT.CHECK_FAILED) return true;

  return line.failing ?? SOME_FAILED_WORDS.test(words);
}

function githubLineChecks(line: GitHubLineMetadata): readonly GitHubLineCheck[] {
  const checks = line.checks ?? [];

  return [
    ...checks.filter((check) => isFailingConclusion(check.conclusion)),
    ...checks.filter((check) => !isFailingConclusion(check.conclusion)),
  ];
}

function githubChecksPassed(line: GitHubLineMetadata, words: string): boolean {
  if (githubChecksFailed(line, words)) return false;

  return (line.checks ?? []).every((check) => check.conclusion === GITHUB_CHECK_CONCLUSION.SUCCESS);
}

function allChecks(count: number): string {
  return count === 1 ? "1 check" : `all ${count} checks`;
}

function checksDid(line: GitHubLineMetadata, words: string): string {
  const checks = line.checks ?? [];
  const failed = checks.filter((check) => isFailingConclusion(check.conclusion)).length;
  const noun = checks.length === 1 ? "check" : "checks";

  if (failed > 0) return `${failed} of ${checks.length} ${noun} failed on`;

  if (line.event === GITHUB_LINE_EVENT.CHECK_FAILED) return "a check failed on";

  if (githubChecksFailed(line, words)) return "some checks failed on";

  if (checks.length === 0) return "every check passed on";

  const passed = checks.filter(
    (check) => check.conclusion === GITHUB_CHECK_CONCLUSION.SUCCESS,
  ).length;

  const skipped = checks.length - passed;

  if (skipped === 0) return `${allChecks(passed)} passed on`;

  return passed === 0
    ? `${allChecks(skipped)} skipped on`
    : `${passed} passed, ${skipped} skipped on`;
}

function githubLineHead(line: GitHubLineMetadata, words: string): GitHubLineHead {
  const target = line.number === undefined ? "its checks" : `#${line.number}`;

  switch (line.event) {
    case GITHUB_LINE_EVENT.REVIEW: {
      const does = VERDICT_WORDS.get(line.verdict ?? "") ?? REVIEWED;

      return { event: `@${line.by} ${does}`, does, target };
    }

    case GITHUB_LINE_EVENT.COMMENT:
      return { event: `@${line.by} ${COMMENTED}`, does: COMMENTED, target };
    case GITHUB_LINE_EVENT.CHECK_FAILED:
    case GITHUB_LINE_EVENT.CHECKS_COMPLETED: {
      const does = checksDid(line, words);

      return { event: `${does.charAt(0).toUpperCase()}${does.slice(1)}`, does, target };
    }

    case GITHUB_LINE_EVENT.DEQUEUED:
      return { event: `@${line.by} ${DEQUEUED}`, does: DEQUEUED, target };
    case GITHUB_LINE_EVENT.MERGED:
      return { event: `@${line.by} ${MERGED}`, does: MERGED, target };
    case GITHUB_LINE_EVENT.CLOSED:
      return { event: `@${line.by} ${CLOSED}`, does: CLOSED, target };
  }
}

export function githubLineWords(line: GitHubLineMetadata, words: string): string {
  const head = githubLineHead(line, words);

  const comments = (line.comments ?? []).map((comment) => {
    const where = comment.line === undefined ? comment.path : `${comment.path} L${comment.line}`;

    return comment.body === "" ? where : `${where}\n\n${comment.body}`;
  });

  const checks = githubChecksPassed(line, words)
    ? ""
    : githubLineChecks(line)
        .map((check) => `${check.name}: ${CONCLUSION_WORDS[check.conclusion]}`)
        .join("\n");

  return [`${head.event} ${head.target}`, line.words ?? "", ...comments, checks]
    .filter((part) => part !== "")
    .join("\n\n");
}

export function githubCheckState(conclusion: GitHubCheckConclusion): CheckState {
  if (isFailingConclusion(conclusion)) return CHECK_STATE.FAILED;

  return conclusion === GITHUB_CHECK_CONCLUSION.SUCCESS ? CHECK_STATE.PASSED : CHECK_STATE.SKIPPED;
}

const VERDICT_STATE: ReadonlyMap<string, ReviewState> = new Map([
  ["approved", REVIEW_STATE.APPROVED],
  ["changes_requested", REVIEW_STATE.CHANGES_REQUESTED],
]);

export const GITHUB_LINE_MARK = {
  REVIEW: "review",
  COMMENT: "comment",
  CHECKS: "checks",
  MERGED: "merged",
  CLOSED: "closed",
} as const;

export type GitHubLineMark =
  | { readonly kind: typeof GITHUB_LINE_MARK.REVIEW; readonly review: ReviewState }
  | { readonly kind: typeof GITHUB_LINE_MARK.COMMENT }
  | { readonly kind: typeof GITHUB_LINE_MARK.CHECKS; readonly checks: CheckState }
  | { readonly kind: typeof GITHUB_LINE_MARK.MERGED }
  | { readonly kind: typeof GITHUB_LINE_MARK.CLOSED };

function checksStanding(line: GitHubLineMetadata, words: string): CheckState {
  if (githubChecksFailed(line, words)) return CHECK_STATE.FAILED;
  const checks = line.checks ?? [];

  const nonePassed =
    checks.length > 0 &&
    checks.every((check) => check.conclusion !== GITHUB_CHECK_CONCLUSION.SUCCESS);

  return nonePassed ? CHECK_STATE.SKIPPED : CHECK_STATE.PASSED;
}

function githubLineMark(line: GitHubLineMetadata, words: string): GitHubLineMark {
  switch (line.event) {
    case GITHUB_LINE_EVENT.REVIEW:
      return {
        kind: GITHUB_LINE_MARK.REVIEW,
        review: VERDICT_STATE.get(line.verdict ?? "") ?? REVIEW_STATE.COMMENTED,
      };
    case GITHUB_LINE_EVENT.COMMENT:
      return { kind: GITHUB_LINE_MARK.COMMENT };
    case GITHUB_LINE_EVENT.CHECK_FAILED:
    case GITHUB_LINE_EVENT.CHECKS_COMPLETED:
      return { kind: GITHUB_LINE_MARK.CHECKS, checks: checksStanding(line, words) };
    case GITHUB_LINE_EVENT.DEQUEUED:
      return { kind: GITHUB_LINE_MARK.CHECKS, checks: CHECK_STATE.FAILED };
    case GITHUB_LINE_EVENT.MERGED:
      return { kind: GITHUB_LINE_MARK.MERGED };
    case GITHUB_LINE_EVENT.CLOSED:
      return { kind: GITHUB_LINE_MARK.CLOSED };
  }
}

function githubLinePage(line: GitHubLineMetadata): string {
  const reviewed =
    line.event === GITHUB_LINE_EVENT.REVIEW || line.event === GITHUB_LINE_EVENT.COMMENT;

  if (reviewed || line.number === undefined) return line.url;

  return gitHubPageLink({
    kind: GITHUB_PAGE.PULL_REQUEST,
    repository: line.repository,
    number: line.number,
  });
}

function commentsWords(count: number): string {
  return countWords(count, TERM.COMMENT);
}

export interface GitHubLineFold {
  readonly mark: GitHubLineMark;
  readonly by: string | undefined;
  readonly does: string;
  readonly target: string;
  readonly page: string;
  readonly count: string | undefined;
  readonly heard: string;
  readonly said: string;
  readonly comments: NonNullable<GitHubLineMetadata["comments"]>;
  readonly checks: readonly GitHubLineCheck[];
  readonly folds: boolean;
}

export function githubLineFold(line: GitHubLineMetadata, words: string): GitHubLineFold {
  const head = githubLineHead(line, words);
  const said = line.words ?? "";
  const comments = line.comments ?? [];
  const checks = githubChecksPassed(line, words) ? [] : githubLineChecks(line);
  const count = comments.length === 0 ? undefined : commentsWords(comments.length);

  const checked =
    line.event === GITHUB_LINE_EVENT.CHECK_FAILED ||
    line.event === GITHUB_LINE_EVENT.CHECKS_COMPLETED;

  const named = checked ? `${head.event} ${head.target}` : `${line.by} ${head.does} ${head.target}`;

  return {
    mark: githubLineMark(line, words),
    by: checked ? undefined : line.by,
    does: checked ? head.event : head.does,
    target: head.target,
    page: githubLinePage(line),
    count,
    heard: count === undefined ? named : `${named}, ${count}`,
    said,
    comments,
    checks,
    folds: said !== "" || comments.length > 0 || checks.length > 0,
  };
}

function userMetadataOf(
  message: AgentTranscriptMessage,
): Extract<UserMessageMetadata, { readonly channel: unknown }> | undefined {
  if (message.role !== MESSAGE_ROLE.USER || message.metadata === undefined) return undefined;
  const read = Option.getOrUndefined(readUserMetadata(message.metadata));

  return read === undefined || !("channel" in read) ? undefined : read;
}

const TASK_ROW_ID = "task";

export function workerLines(
  task: string,
  messages: readonly AgentTranscriptMessage[],
): readonly AgentTranscriptMessage[] {
  const first = messages.find((message) => message.role === MESSAGE_ROLE.USER);
  const words = task === "" && first !== undefined ? messageWords(first) : task;

  return [
    { id: TASK_ROW_ID, role: MESSAGE_ROLE.USER, parts: [{ type: AGENT_PART.TEXT, text: words }] },
    ...messages.filter((message) => message.role !== MESSAGE_ROLE.USER),
  ];
}

export interface LineLead {
  readonly AFTER_NAME: string;
  readonly OWN: string;
}

export const THREAD_LINE_DID = {
  [THREAD_LINE_EVENT.MESSAGE]: { AFTER_NAME: "wrote in", OWN: "Wrote in" },
  [THREAD_LINE_EVENT.ANSWER]: { AFTER_NAME: "answered", OWN: "Answered" },
  [THREAD_LINE_EVENT.CLOSE]: { AFTER_NAME: "resolved", OWN: "Resolved" },
} as const satisfies Record<ThreadLineMetadata["event"], LineLead>;

export const COMMENT_LINE_LEAD = {
  AFTER_NAME: "commented on",
  OWN: "Commented on",
} as const satisfies LineLead;

export const COMMENT_LINE_REPLY_LEAD = {
  AFTER_NAME: "replied on",
  OWN: "Replied on",
} as const satisfies LineLead;

const DESCRIPTION_WORDS = "the description";

const PICTURE_WORDS = "a picture";

export function commentLineSubject(line: CommentLineMetadata): string {
  if (line.page_title !== undefined) return line.page_title;

  return line.media_id === undefined ? DESCRIPTION_WORDS : PICTURE_WORDS;
}

const MEDIA_FILE_ENDING = new RegExp(
  `\\.(?:${[
    ...Object.values(MEDIA_EXTENSION),
    ...Object.keys(MEDIA_EXTENSION).map((type) => type.slice(type.indexOf("/") + 1)),
  ].join("|")})$`,
  "iu",
);

export function commentedMediaName(
  thread: Pick<DescriptionCommentThread, "quote">,
): string | undefined {
  const name = thread.quote.replace(MEDIA_FILE_ENDING, "").trim();

  return name === "" ? undefined : name;
}

export const SLACK_LINE_LEAD = {
  AFTER_NAME: "wrote in",
  OWN: "Wrote in",
} as const satisfies LineLead;

export const SLACK_LINE_SUBJECT = "Slack";
