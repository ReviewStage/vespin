import { randomUUID } from "node:crypto";
import type { DatabaseServices } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import {
  type Agent,
  hasRepository,
  readAgentOfConversation,
  readVisibleAgent,
} from "@repo/database/models/agent-store";
import { readCommentThreadHolder } from "@repo/database/models/comment-threads";
import { readPictureChatThread } from "@repo/database/models/manager-chat-messages";
import { readTaskHeader } from "@repo/database/models/task-store";
import type { StoreWriter } from "@repo/database/models/writer";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import { AGENT_KIND } from "@repo/features/agent-wire";
import { DESCRIPTION_COMMENT_ACTOR } from "@repo/features/description-comment-wire";
import type { InboxAttachmentRef } from "@repo/features/inbox-attachment-link";
import { commentPlace, linkOf } from "@repo/features/link-grammar";
import { agentPageOwner, PAGE_SHOWER, taskPageOwner } from "@repo/features/page-wire";
import { ACTION_RESULT_STATUS } from "@repo/wire";
import { Effect, Option, Result, Schema } from "effect";
import type { HttpClient } from "effect/http";
import type { UnparsedWireValue, WireRecord } from "../../core.js";
import type { GitHubApp } from "../../github/github-app.js";
import { logStoreFailure } from "../../http/store-failure.js";
import { type InboxStoreEffect, readInboxItemHome } from "../../inbox/inbox-store.js";
import type { SlackBot } from "../../slack/slack-bot.js";
import {
  COMMENT_TOOL_REFUSAL,
  type CommentToolName,
  commentedTaskOf,
  commentToolRejected,
  runCommentTool,
} from "../../tasks/comment-tools.js";
import { runShowPage, SHOW_PAGE_REFUSAL, showPageRejected } from "../../tasks/page-tool.js";
import {
  lookedTaskOf,
  lookedThreadPictureOf,
  type PdfWrite,
  PICTURE_LOOK_REFUSAL,
  PICTURE_LOOK_STATUS,
  type PictureLookResult,
  pictureNotLooked,
  runLookAtPicture,
  runLookAtThreadPicture,
} from "../../tasks/picture-look.js";
import {
  type AnswerReach,
  agentAnswerReach,
  holderRefusal,
  SIDE_USE,
  taskWriteRefusal,
} from "../answer-reach.js";
import type { AdmittedConversation } from "../sessions/admitted-conversation.js";
import { taskIdOfInput } from "../task-ref.js";
import { workspaceStepOf } from "../written-mentions.js";
import { CODER_REFUSAL } from "./bounds.js";
import {
  DESCRIPTION_EDIT_REFUSAL,
  type DescriptionEditResult,
  descriptionEditRejected,
  editedTaskOf,
  recordDescriptionEdit,
} from "./description-edit.js";
import type { InboxSandboxDoor } from "./inbox-image.js";
import { writeManagerSaid } from "./manager-chat-row.js";
import {
  openPullRequest,
  PULL_REQUEST_UNAVAILABLE,
  type PullRequestToolResult,
  pullRequestRejected,
} from "./pull-request.js";
import {
  EVIDENCE_WORDS,
  type EvidenceToolResult,
  evidenceRejected,
  postPullRequestEvidence,
} from "./pull-request-evidence.js";
import type { SummaryModelOf } from "./replay-summary.js";
import { repositoryReachOf } from "./repository-media.js";
import { runShowMedia } from "./show-media.js";

export interface AgentDoorSeams {
  readonly writer: () => Effect.Effect<StoreWriter>;
  readonly summaryModel?: SummaryModelOf;
}

function foundOrRefused<A>(found: Option.Option<A>) {
  return Option.match(found, {
    onNone: () => Result.fail(CODER_REFUSAL.NO_AGENT),
    onSome: (agent) => Result.succeed(agent),
  });
}

function agentOfConversation(admitted: AdmittedConversation) {
  return Effect.map(
    readAgentOfConversation(admitted.target.userId, admitted.target.conversationId),
    foundOrRefused,
  );
}

function agentTaskOf(
  admitted: AdmittedConversation,
  agent: Pick<Agent, "organizationId">,
  written: string,
  words: { readonly opening: string; readonly noTask: string },
) {
  return Effect.gen(function* () {
    const named = yield* taskIdOfInput(
      admitted.caller,
      agent.organizationId,
      { opening: words.opening, field: "taskId" },
      written,
    );

    if (Result.isFailure(named)) return named;

    const task = Option.filter(
      yield* readTaskHeader(yield* memberDb(admitted.caller), named.success),
      (header) => header.workspaceId === agent.organizationId,
    );

    return Option.isSome(task) ? named : Result.fail(words.noTask);
  });
}

export function runAgentEditDescription(
  admitted: AdmittedConversation,
  input: UnparsedWireValue,
  takenInTurn: number,
  sandbox: InboxSandboxDoor,
): Effect.Effect<DescriptionEditResult, never, DatabaseServices> {
  return Effect.gen(function* () {
    const found = yield* agentOfConversation(admitted);

    if (Result.isFailure(found)) return descriptionEditRejected(found.failure);
    const taskId = editedTaskOf(input);

    if (taskId === undefined)
      return descriptionEditRejected(DESCRIPTION_EDIT_REFUSAL.NO_TASK_NAMED);

    const task = yield* agentTaskOf(admitted, found.success, taskId, {
      opening: "Not saved",
      noTask: DESCRIPTION_EDIT_REFUSAL.NO_TASK,
    });

    if (Result.isFailure(task)) return descriptionEditRejected(task.failure);

    const shut = yield* taskWriteRefusal(
      agentAnswerReach(found.success),
      admitted.caller,
      task.success,
      DESCRIPTION_EDIT_REFUSAL.NO_TASK,
    );

    if (shut !== undefined) return descriptionEditRejected(shut);
    const agentId = found.success.id;
    const binding = { userId: admitted.caller, taskId: task.success };

    return yield* recordDescriptionEdit(binding, { agentId }, input, takenInTurn, sandbox);
  }).pipe(
    Effect.tapError(logStoreFailure),
    Effect.catch(() =>
      Effect.succeed(descriptionEditRejected(DESCRIPTION_EDIT_REFUSAL.UNAVAILABLE)),
    ),
  );
}

function lookInThread(
  agent: Agent,
  named: InboxAttachmentRef,
): InboxStoreEffect<PictureLookResult> {
  return Effect.gen(function* () {
    const home = yield* readInboxItemHome(agent.userId, named.itemId);

    if (Option.isNone(home) || home.value.workspaceId !== agent.organizationId) {
      return pictureNotLooked(PICTURE_LOOK_REFUSAL.ELSEWHERE);
    }

    const hidden = yield* holderRefusal(
      agentAnswerReach(agent),
      agent.userId,
      { taskId: null, agentId: home.value.agentId },
      SIDE_USE.READ,
      PICTURE_LOOK_REFUSAL.ELSEWHERE,
    );

    if (hidden !== undefined) return pictureNotLooked(hidden);

    return yield* runLookAtThreadPicture(agent.userId, named);
  });
}

function descriptionPdfName(attachmentId: string): string {
  return `description/${attachmentId}.pdf`;
}

function pdfWriteThrough(sandbox: InboxSandboxDoor): PdfWrite {
  return ({ attachmentId, bytes }) =>
    Effect.tryPromise(async () => {
      const door = await sandbox();

      if (door.writeFile === undefined) throw new Error("the sandbox door writes no file");

      return door.writeFile({ name: descriptionPdfName(attachmentId), contents: bytes });
    }).pipe(
      Effect.map((path): PictureLookResult => ({ status: PICTURE_LOOK_STATUS.WRITTEN, path })),
      Effect.catch(() => Effect.succeed(pictureNotLooked(PICTURE_LOOK_REFUSAL.PDF_UNWRITTEN))),
    );
}

const pdfElsewhere: PdfWrite = () =>
  Effect.succeed(pictureNotLooked(PICTURE_LOOK_REFUSAL.PDF_ELSEWHERE));

export function runAgentLookAtPicture(
  admitted: AdmittedConversation,
  input: UnparsedWireValue,
  sandbox: InboxSandboxDoor,
): Effect.Effect<PictureLookResult, never, DatabaseServices> {
  return Effect.gen(function* () {
    const found = yield* agentOfConversation(admitted);

    if (Result.isFailure(found)) return pictureNotLooked(found.failure);
    const inThread = lookedThreadPictureOf(input);

    if (inThread !== undefined) return yield* lookInThread(found.success, inThread);
    const taskId = lookedTaskOf(input);

    if (taskId === undefined) return pictureNotLooked(PICTURE_LOOK_REFUSAL.UNREADABLE);

    const task = yield* agentTaskOf(admitted, found.success, taskId, {
      opening: "Not looked at",
      noTask: PICTURE_LOOK_REFUSAL.ELSEWHERE,
    });

    if (Result.isFailure(task)) return pictureNotLooked(PICTURE_LOOK_REFUSAL.ELSEWHERE);

    const hidden = yield* holderRefusal(
      agentAnswerReach(found.success),
      admitted.caller,
      { taskId: task.success, agentId: null },
      SIDE_USE.READ,
      PICTURE_LOOK_REFUSAL.ELSEWHERE,
    );

    if (hidden !== undefined) return pictureNotLooked(hidden);

    const writePdf = taskId === found.success.taskId ? pdfWriteThrough(sandbox) : pdfElsewhere;

    return yield* runLookAtPicture({ userId: admitted.caller, taskId }, input, writePdf);
  }).pipe(
    Effect.tapError(logStoreFailure),
    Effect.catch(() => Effect.succeed(pictureNotLooked(PICTURE_LOOK_REFUSAL.UNAVAILABLE))),
  );
}

export function runAgentOpenPullRequest(
  admitted: AdmittedConversation,
  input: UnparsedWireValue,
): Effect.Effect<
  PullRequestToolResult,
  never,
  DatabaseServices | HttpClient.HttpClient | GitHubApp | SlackBot
> {
  return Effect.gen(function* () {
    const found = yield* agentOfConversation(admitted);

    if (Result.isFailure(found)) return pullRequestRejected(found.failure);

    if (!hasRepository(found.success)) return pullRequestRejected(CODER_REFUSAL.NO_REPOSITORY);

    return yield* openPullRequest(admitted.target, found.success, input);
  }).pipe(
    Effect.tapError(logStoreFailure),
    Effect.catch(() => Effect.succeed(pullRequestRejected(PULL_REQUEST_UNAVAILABLE))),
  );
}

export function runAgentPostPullRequestEvidence(
  admitted: AdmittedConversation,
  input: UnparsedWireValue,
  sandbox?: InboxSandboxDoor,
): Effect.Effect<EvidenceToolResult, never, DatabaseServices | HttpClient.HttpClient | GitHubApp> {
  return Effect.gen(function* () {
    const found = yield* agentOfConversation(admitted);

    if (Result.isFailure(found)) return evidenceRejected(found.failure);

    if (!hasRepository(found.success)) return evidenceRejected(CODER_REFUSAL.NO_REPOSITORY);

    return yield* postPullRequestEvidence(admitted.target, found.success, input, sandbox);
  }).pipe(
    Effect.tapError(logStoreFailure),
    Effect.catch(() => Effect.succeed(evidenceRejected(EVIDENCE_WORDS.UNAVAILABLE))),
  );
}

const ACCEPTED_MEDIA_COMMENT_REPLY = Schema.Struct({
  status: Schema.Literal(ACTION_RESULT_STATUS.ACCEPTED),
  mediaId: Schema.NonEmptyString,
  thread: Schema.NonEmptyString,
});

const COMMENT_REPLY_INPUT = Schema.Struct({
  words: Schema.NonEmptyString,
});

export function runAgentComment(
  admitted: AdmittedConversation,
  name: CommentToolName,
  input: UnparsedWireValue,
): Effect.Effect<WireRecord, never, DatabaseServices> {
  return Effect.gen(function* () {
    const found = yield* agentOfConversation(admitted);

    if (Result.isFailure(found)) return commentToolRejected(found.failure);
    const named = commentedTaskOf(input);

    if (Result.isFailure(named)) return commentToolRejected(named.failure);

    const writer = {
      actor: DESCRIPTION_COMMENT_ACTOR.AGENT,
      userId: admitted.caller,
      agentId: found.success.id,
    } as const;

    const workspaceId = found.success.organizationId;
    const reach: AnswerReach = agentAnswerReach(found.success);

    if (named.success === undefined) {
      const answered = yield* runCommentTool(name, { workspaceId, writer, reach }, input);

      const mediaReply =
        name === AGENT_TOOL.REPLY_TO_COMMENT
          ? Option.getOrUndefined(
              Schema.decodeUnknownOption(ACCEPTED_MEDIA_COMMENT_REPLY)(answered),
            )
          : undefined;

      const replyInput =
        mediaReply === undefined
          ? undefined
          : Option.getOrUndefined(Schema.decodeUnknownOption(COMMENT_REPLY_INPUT)(input));

      const replyWords = replyInput?.words.trim() ?? "";

      if (mediaReply !== undefined && replyWords !== "") {
        const { mediaId, thread: threadId } = mediaReply;

        yield* Effect.gen(function* () {
          const holder = yield* readCommentThreadHolder(admitted.caller, threadId);

          if (
            Option.isNone(holder) ||
            holder.value.agentId === null ||
            holder.value.taskId !== null
          ) {
            return;
          }

          const manager =
            found.success.id === holder.value.agentId
              ? found.success
              : Option.getOrUndefined(
                  yield* readVisibleAgent(admitted.caller, holder.value.agentId),
                );

          if (manager === undefined || manager.kind !== AGENT_KIND.MANAGER) return;
          const place = commentPlace({ agentId: manager.id }, threadId, { mediaId });

          if (place === undefined) return;
          const step = yield* workspaceStepOf(admitted.caller, workspaceId);
          const href = linkOf(place, step);

          const inReplyTo = Option.getOrUndefined(
            yield* readPictureChatThread(admitted.caller, manager.id, mediaId),
          );

          yield* writeManagerSaid(manager, {
            clientKey: `comment-reply:${randomUUID()}`,
            text: `[a picture](${href})\n\n${replyWords}`,
            attachments: [],
            inReplyTo,
          });
        }).pipe(Effect.tapError(logStoreFailure), Effect.ignore);
      }

      return answered;
    }

    const task = yield* agentTaskOf(admitted, found.success, named.success, {
      opening: "Not run",
      noTask: COMMENT_TOOL_REFUSAL.NO_TASK,
    });

    if (Result.isFailure(task)) return commentToolRejected(task.failure);

    const shut = yield* holderRefusal(
      reach,
      admitted.caller,
      { taskId: task.success, agentId: null },
      name === AGENT_TOOL.READ_COMMENTS ? SIDE_USE.READ : SIDE_USE.WRITE,
      COMMENT_TOOL_REFUSAL.NO_TASK,
    );

    if (shut !== undefined) return commentToolRejected(shut);

    return yield* runCommentTool(name, { taskId: task.success, workspaceId, writer }, input);
  }).pipe(
    Effect.tapError(logStoreFailure),
    Effect.catch(() => Effect.succeed(commentToolRejected(COMMENT_TOOL_REFUSAL.UNAVAILABLE))),
  );
}

export function runAgentShowPage(
  admitted: AdmittedConversation,
  input: UnparsedWireValue,
  sandbox: InboxSandboxDoor,
): Effect.Effect<WireRecord, never, DatabaseServices> {
  return Effect.gen(function* () {
    const found = yield* agentOfConversation(admitted);

    if (Result.isFailure(found)) return showPageRejected(found.failure);
    const { id: agentId, taskId } = found.success;
    const home = taskId === null ? agentPageOwner(agentId) : taskPageOwner(taskId);
    const reach = agentAnswerReach(found.success);
    const binding = { userId: admitted.target.userId, home, reach, sandbox };

    return yield* runShowPage(binding, input, {
      kind: PAGE_SHOWER.AGENT,
      agentId,
    });
  }).pipe(
    Effect.tapError(logStoreFailure),
    Effect.catch(() => Effect.succeed(showPageRejected(SHOW_PAGE_REFUSAL.UNAVAILABLE))),
  );
}

export function runAgentShowMedia(
  admitted: AdmittedConversation,
  input: UnparsedWireValue,
  sandbox: InboxSandboxDoor,
): Effect.Effect<WireRecord, never, DatabaseServices | HttpClient.HttpClient | GitHubApp> {
  const repositories = (named: string) => repositoryReachOf(admitted.target, named);

  return runShowMedia({ target: admitted.target, sandbox, repositories }, input);
}
