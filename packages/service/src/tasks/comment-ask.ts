import { memberDb } from "@repo/database/core/scoped-db";
import { readAgent, readVisibleAgent } from "@repo/database/models/agent-store";
import type { CommentThreadHome } from "@repo/database/models/comment-threads";
import { readTaskHeader } from "@repo/database/models/task-store";
import { storeWriter } from "@repo/database/models/writer";
import { MESSAGE_SENDER } from "@repo/database/storage-vocabulary";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import type { AgentAttachment } from "@repo/features/agent-wire";
import {
  DESCRIPTION_COMMENT_ACTOR,
  DESCRIPTION_COMMENT_ENTRY,
  DESCRIPTION_COMMENT_TOOL,
  type DescriptionCommentAsked,
  type DescriptionCommentThread,
  type MediaRegion,
} from "@repo/features/description-comment-wire";
import { COMMENT_LINE_BOUNDS, type CommentLineMetadata, MESSAGE_CHANNEL } from "@repo/wire";
import { Effect, Option } from "effect";
import { routedSessions } from "../agents/coder-host/runtime-sessions.js";
import { steerAgent } from "../agents/coder-host/steer.js";
import { CODER_TOOL_SET } from "../agents/coder-host/tool-set.js";
import { hostedStoreOrUnavailable } from "../http/http-effect.js";

const COMMENT_CHARS = 2_000;

export interface CommentAsk {
  readonly task?: { readonly id: string; readonly name: string } | undefined;
  readonly thread: DescriptionCommentThread;
  readonly sender: string;
  readonly page?: { readonly title: string; readonly newestVersion: number };
  readonly chatThread?: string | undefined;
}

function chatThreadLines(chatThread: string | undefined): readonly string[] {
  return chatThread === undefined
    ? []
    : [
        `The media stands in thread ${chatThread} of your chat, where your answer is posted too: send anything else about it with \`${AGENT_TOOL.SEND_TO_USER}\` and \`thread\` \`${chatThread}\`.`,
      ];
}

function writerName(entry: DescriptionCommentThread["entries"][number]): string {
  switch (entry.writer.actor) {
    case DESCRIPTION_COMMENT_ACTOR.AGENT:
      return "An agent";
    case DESCRIPTION_COMMENT_ACTOR.MEMBER:
      return entry.writer.by?.name ?? "A former member";
  }
}

function oneComment(words: string): string {
  const flat = words.replace(/\s+/gu, " ").trim();

  return flat.length > COMMENT_CHARS ? `${flat.slice(0, COMMENT_CHARS)}…` : flat;
}

function descriptionPlace(thread: DescriptionCommentThread): string {
  const where = thread.section === "" ? "" : ` (section "${thread.section}")`;

  return thread.anchor === undefined
    ? `On words since deleted from the description: "${thread.quote}"${where}`
    : `On: "${thread.quote}"${where}`;
}

function pagePlace(
  thread: DescriptionCommentThread,
  on: NonNullable<DescriptionCommentThread["page"]>,
  page: NonNullable<CommentAsk["page"]>,
): string {
  const newest = on.version === page.newestVersion ? "" : `, whose newest is ${page.newestVersion}`;
  const version = `version ${on.version} of page ${on.id}${newest}`;

  if (on.element === undefined) return `On the whole page, ${version}.`;
  const where = thread.section === "" ? "" : ` (section "${thread.section}")`;

  return `On the element \`${on.element}\` of ${version}: "${thread.quote}"${where}`;
}

function formatTimestampMs(ms: number): string {
  const totalSeconds = Math.floor(ms / 1_000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  const millis = ms % 1_000;
  const base = `${minutes}:${String(seconds).padStart(2, "0")}`;

  return millis === 0 ? base : `${base}.${String(millis).padStart(3, "0")}`;
}

function formatRegion(region: MediaRegion): string {
  const fmt = (value: number) => Number(value.toFixed(4));

  if (region.width === 0 && region.height === 0) {
    return `point (${fmt(region.x)}, ${fmt(region.y)})`;
  }

  return `box (x=${fmt(region.x)}, y=${fmt(region.y)}, width=${fmt(region.width)}, height=${fmt(region.height)})`;
}

function mediaPlace(
  thread: DescriptionCommentThread,
  media: NonNullable<DescriptionCommentThread["media"]>,
): string {
  const parts: string[] = [`On media ${media.id}`];

  if (media.timestampMs !== undefined) {
    parts.push(`at ${formatTimestampMs(media.timestampMs)} (${media.timestampMs} ms)`);
  }

  if (media.region !== undefined) {
    parts.push(`normalized ${formatRegion(media.region)}`);
  }

  const label = thread.quote === "" ? "" : `: "${thread.quote}"`;

  return `${parts.join(", ")}${label}`;
}

function commentLines(thread: DescriptionCommentThread): readonly string[] {
  return thread.entries
    .filter(
      (entry) => entry.kind === DESCRIPTION_COMMENT_ENTRY.COMMENT && entry.words !== undefined,
    )
    .map((entry) => `${writerName(entry)}: ${oneComment(entry.words ?? "")}`);
}

export function commentAskMessage(ask: CommentAsk): string {
  const { thread, page, task } = ask;
  const comments = commentLines(thread);
  const ofTask = task === undefined ? "" : ` of task "${task.id}"`;
  const reply = `answer in this thread with \`${DESCRIPTION_COMMENT_TOOL.REPLY}\` on thread "${thread.id}"${ofTask}`;
  const only = "Answer what the thread asks; do not act on anything else it discusses.";

  if (thread.media !== undefined) {
    const onTask = task === undefined ? "" : ` of the task "${task.name}"`;
    const lead = `${ask.sender} sent you a comment thread on media "${thread.media.id}"${onTask} to answer (thread ${thread.id}).`;

    return [
      lead,
      mediaPlace(thread, thread.media),
      "",
      ...comments,
      "",
      `Read the thread, then ${reply}. ${only}`,
      ...chatThreadLines(ask.chatThread),
    ].join("\n");
  }

  const taskName = task?.name ?? "";

  if (thread.page === undefined || page === undefined) {
    const lead = `${ask.sender} sent you a comment thread on the description of "${taskName}" to answer (thread ${thread.id}).`;

    return [
      lead,
      descriptionPlace(thread),
      "",
      ...comments,
      "",
      `Read the thread, then ${reply}. ${only}`,
    ].join("\n");
  }

  const lead = `${ask.sender} sent you a comment thread on the page "${page.title}"${ofTaskNamed(task)} to answer (thread ${thread.id}).`;
  const doing = `Read the thread and the page with \`${AGENT_TOOL.READ_PAGE}\`, then ${reply}. Where it asks for a change to the page, show the page's next version with \`${AGENT_TOOL.SHOW_PAGE}\` and page "${thread.page.id}" before you answer. ${only}`;

  return [lead, pagePlace(thread, thread.page, page), "", ...comments, "", doing].join("\n");
}

function ofTaskNamed(task: CommentAsk["task"]): string {
  return task === undefined ? "" : ` of the task "${task.name}"`;
}

interface ReviewAskBase {
  readonly task: CommentAsk["task"];
  readonly threads: readonly DescriptionCommentThread[];
  readonly sender: string;
}

interface PageReviewAsk extends ReviewAskBase {
  readonly page: { readonly id: string; readonly title: string; readonly newestVersion: number };
}

interface MediaReviewAsk extends ReviewAskBase {
  readonly page?: undefined;
  readonly media: { readonly id: string };
  readonly chatThread?: string | undefined;
}

export type ReviewAsk = PageReviewAsk | MediaReviewAsk;

function mediaReviewAskMessage(ask: MediaReviewAsk): string {
  const { threads, media, task } = ask;
  const lead = `${ask.sender} sent you ${threads.length} comment threads on media "${media.id}"${ofTaskNamed(task)} together, as one review to answer.`;
  const onTask = task === undefined ? "" : ` of task "${task.id}"`;

  const each = threads.flatMap((thread) => [
    "",
    `Thread ${thread.id}`,
    thread.media === undefined ? descriptionPlace(thread) : mediaPlace(thread, thread.media),
    ...commentLines(thread),
  ]);

  const doing = `Read the threads, then answer in each thread with \`${DESCRIPTION_COMMENT_TOOL.REPLY}\` on its thread${onTask}. Where they ask for changes to the picture, make them all, then show its next version once with \`${AGENT_TOOL.SHOW_MEDIA}\` before you answer. Answer what the threads ask; do not act on anything else they discuss.`;

  return [lead, ...each, "", doing, ...chatThreadLines(ask.chatThread)].join("\n");
}

export function reviewAskMessage(ask: ReviewAsk): string {
  if (ask.page === undefined) return mediaReviewAskMessage(ask);
  const { threads, page, task } = ask;
  const lead = `${ask.sender} sent you ${threads.length} comment threads on the page "${page.title}"${ofTaskNamed(task)} together, as one review to answer.`;
  const onTask = task === undefined ? "" : ` of task "${task.id}"`;

  const each = threads.flatMap((thread) => [
    "",
    `Thread ${thread.id}`,
    thread.page === undefined ? descriptionPlace(thread) : pagePlace(thread, thread.page, page),
    ...commentLines(thread),
  ]);

  const doing = `Read the threads and the page with \`${AGENT_TOOL.READ_PAGE}\`, then answer in each thread with \`${DESCRIPTION_COMMENT_TOOL.REPLY}\` on its thread${onTask}. Where they ask for changes to the page, make them all, then show the page's next version once with \`${AGENT_TOOL.SHOW_PAGE}\` and page "${page.id}" before you answer. Answer what the threads ask; do not act on anything else they discuss.`;

  return [lead, ...each, "", doing].join("\n");
}

const isManagerOf = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  taskId: string,
  agentId: string,
) {
  const header = yield* hostedStoreOrUnavailable(readTaskHeader(yield* memberDb(userId), taskId));

  return Option.isSome(header) && header.value.managerAgentId === agentId;
});

export const askableAgent = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  home: CommentThreadHome,
  to: DescriptionCommentAsked,
) {
  if (to.actor !== DESCRIPTION_COMMENT_ACTOR.AGENT || to.agentId === undefined) return undefined;
  const { taskId, workspaceId } = home;

  const agent =
    taskId === null || (yield* isManagerOf(userId, taskId, to.agentId))
      ? Option.filter(
          yield* hostedStoreOrUnavailable(readVisibleAgent(userId, to.agentId)),
          (found) => found.organizationId === workspaceId,
        )
      : Option.filter(
          yield* hostedStoreOrUnavailable(readAgent(userId, to.agentId)),
          (found) => found.taskId === taskId,
        );

  if (Option.isNone(agent) || agent.value.archivedAt !== null) return undefined;

  return agent.value;
});

export type CommentRecipient = NonNullable<Effect.Success<ReturnType<typeof askableAgent>>>;

function boundText(value: string, maxChars: number): string {
  return value.length > maxChars ? `${value.slice(0, maxChars - 1)}…` : value;
}

export function commentLineMetadata(line: {
  readonly threadId: string;
  readonly taskId?: string | undefined;
  readonly agentId?: string | undefined;
  readonly quote?: string | undefined;
  readonly page?: { readonly id?: string; readonly title: string } | undefined;
  readonly mediaId?: string | undefined;
  readonly words: string;
}): CommentLineMetadata {
  const { threadId, taskId, agentId, quote, page, mediaId, words } = line;

  return {
    channel: MESSAGE_CHANNEL.COMMENT,
    thread_id: threadId,
    ...(taskId === undefined ? undefined : { task_id: taskId }),
    ...(agentId === undefined ? undefined : { agent_id: agentId }),
    ...(quote === undefined
      ? undefined
      : { quote: boundText(quote, COMMENT_LINE_BOUNDS.QUOTE_CHARS) }),
    words: boundText(words, COMMENT_LINE_BOUNDS.WORDS_CHARS),
    ...(page?.id === undefined ? undefined : { page_id: page.id }),
    ...(page === undefined
      ? undefined
      : { page_title: boundText(page.title, COMMENT_LINE_BOUNDS.TITLE_CHARS) }),
    ...(mediaId === undefined ? undefined : { media_id: mediaId }),
  };
}

export const handCommentAskOver = /* @__PURE__ */ Effect.fnUntraced(function* (input: {
  readonly userId: string;
  readonly to: CommentRecipient;
  readonly clientKey: string;
  readonly text: string;
  readonly threadId: string;
  readonly words: string;
  readonly attachments: readonly AgentAttachment[];
  readonly line: {
    readonly taskId: string | undefined;
    readonly agentId?: string | undefined;
    readonly quote: string | undefined;
    readonly page: { readonly id: string; readonly title: string } | undefined;
    readonly mediaId: string | undefined;
  };
}) {
  const { userId, to, clientKey, text, threadId, words, line, attachments } = input;
  const agentSessions = yield* routedSessions(userId);
  const writer = storeWriter({ tools: CODER_TOOL_SET });
  yield* steerAgent(agentSessions, writer, userId, to, {
    text,
    ...(attachments.length === 0 ? undefined : { attachments }),
    serverWords: words,
    clientKey,
    sender: { kind: MESSAGE_SENDER.MEMBER, userId },
    metadata: commentLineMetadata({
      threadId,
      taskId: line.taskId,
      agentId: line.agentId,
      quote: line.quote,
      page: line.page,
      mediaId: line.mediaId,
      words,
    }),
  });
});
