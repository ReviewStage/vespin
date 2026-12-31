import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { memberDb } from "@repo/database/core/scoped-db";
import {
  type Agent,
  type AgentBriefText,
  agentTaskId,
  createAgent,
  type NewAgent,
} from "@repo/database/models/agent-store";
import { keepConversationPicture } from "@repo/database/models/conversation-pictures";
import { DESCRIPTION_ATTACHMENT_KEEP } from "@repo/database/models/description-attachments";
import {
  readDescriptionCommentThreads,
  startDescriptionCommentThread,
} from "@repo/database/models/description-comments";
import {
  queryManagerChat,
  writeManagerChatMessage,
} from "@repo/database/models/manager-chat-messages";
import { startMediaCommentThread } from "@repo/database/models/media-comments";
import { readTask, saveDescriptionText } from "@repo/database/models/task-store";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import {
  createTask,
  getTestDB,
  joinWorkspace,
  openManagerAgent,
  openWorkspace,
  startTask,
  storedAttachmentOf,
} from "@repo/database/testing";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import { AGENT_PAYER } from "@repo/features/agent-wire";
import { CONVERSATION_MEDIA_TYPE } from "@repo/features/conversation-picture-wire";
import { descriptionAttachmentAddress } from "@repo/features/description-attachment-link";
import {
  DESCRIPTION_COMMENT_ACTOR,
  DESCRIPTION_COMMENT_SCOPE,
  DESCRIPTION_COMMENT_STATUS,
} from "@repo/features/description-comment-wire";
import { inboxAttachmentAddress } from "@repo/features/inbox-attachment-link";
import { LINK_DESTINATION } from "@repo/features/link-grammar";
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import { encodeMention, MENTION_KIND } from "@repo/features/mention-link";
import { PICTURE_TYPE } from "@repo/features/picture-wire";
import { mediaCommentReplyOf } from "@repo/features/transcript-lines";
import { MESSAGE_CHANNEL } from "@repo/wire";
import { Effect, Layer, Option } from "effect";
import { ACTION_RESULT_STATUS, unparsedWire } from "../../core.js";
import { postInboxMessage, readInboxItem, taskInboxItems } from "../../inbox/inbox-store.js";
import { keepDescriptionFileBytes } from "../../storage/attachment-keeps.js";
import { COMMENT_TOOL_REFUSAL } from "../../tasks/comment-tools.js";
import {
  PICTURE_LOOK_REFUSAL,
  PICTURE_LOOK_STATUS,
  pictureNotLooked,
} from "../../tasks/picture-look.js";
import { memoryBlobStore } from "../../testing/blob-store-fake.js";
import { openGithubUser } from "../../testing/github-app-fake.js";
import type { AdmittedConversation } from "../sessions/admitted-conversation.js";
import { runAgentComment, runAgentEditDescription, runAgentLookAtPicture } from "./agent-doors.js";
import { DESCRIPTION_EDIT_REFUSAL } from "./description-edit.js";
import { postToInbox } from "./inbox.js";
import type { InboxSandboxDoor } from "./inbox-image.js";

const noSandbox: InboxSandboxDoor = () => Promise.reject(new Error("the sandbox was opened"));

const DESCRIPTION_TEXT = "# Teammate invitations\n\n## Goal\n\nInvite a teammate by email.\n";

function admittedOf(agent: Agent): AdmittedConversation {
  return {
    caller: agent.userId,
    target: { userId: agent.userId, conversationId: agent.conversationId },
    runtimeSessionId: undefined,
    timeZone: undefined,
  };
}

const ON_CLAUDE_CODE = {
  model: "anthropic/claude-opus-5.5",
  effort: "high",
  runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
  payer: AGENT_PAYER.CLAUDE_SUBSCRIPTION,
} as const;

const describingAgent = (userId: string, started: NewAgent) =>
  Effect.map(createAgent(userId, started), (created) => Option.getOrThrow(created).agent);

const agentOn = (
  userId: string,
  taskId: string,
  brief: AgentBriefText = { descriptionSnapshot: DESCRIPTION_TEXT, prompt: null },
) =>
  describingAgent(userId, {
    ...ON_CLAUDE_CODE,
    ...brief,
    taskId,
    repository: "acme/relay",
    idempotencyKey: randomUUID(),
  });

const openAgent = (brief?: AgentBriefText) =>
  Effect.gen(function* () {
    const userId = yield* openGithubUser();

    const task = yield* startTask(userId, {
      name: "Teammate invitations",
      repository: "acme/relay",
    });

    const agent = yield* agentOn(userId, task.id, brief);

    return { userId, agent, admitted: admittedOf(agent) };
  });

const openThread = (userId: string, taskId: string) =>
  Effect.gen(function* () {
    yield* saveDescriptionText(yield* memberDb(userId), taskId, DESCRIPTION_TEXT);
    const quote = "Invite a teammate";
    const from = DESCRIPTION_TEXT.indexOf(quote);

    const started = yield* startDescriptionCommentThread(
      { actor: DESCRIPTION_COMMENT_ACTOR.MEMBER, userId },
      taskId,
      {
        clientKey: randomUUID(),
        scope: DESCRIPTION_COMMENT_SCOPE.WORDS,
        quote,
        anchor: { from, to: from + quote.length },
        text: DESCRIPTION_TEXT,
        words: "By link too?",
      },
    );

    assert.ok("answer" in started && "thread" in started.answer);

    return started.answer.thread.id;
  });

const blobs = memoryBlobStore();

it.layer(Layer.merge(getTestDB(), blobs.layer))("a coding agent's tool doors", (it) => {
  it.effect(
    "an agent's notes naming no task, or a task of another workspace its member is also in, are refused and save nothing",
    () =>
      Effect.gen(function* () {
        const { userId, admitted } = yield* openAgent();
        const elsewhere = yield* openWorkspace(userId);

        const other = yield* createTask(userId, {
          name: "Side project",
          organizationId: elsewhere,
        });

        const before = Option.getOrThrow(yield* readTask(yield* memberDb(userId), other.id));
        const notes = [{ kind: "add", section: "Approach", text: "- Ship it." }];

        const unnamed = yield* runAgentEditDescription(
          admitted,
          unparsedWire({ notes }),
          0,
          noSandbox,
        );

        const outside = yield* runAgentEditDescription(
          admitted,
          unparsedWire({ taskId: other.id, notes }),
          0,
          noSandbox,
        );

        assert.deepEqual(unnamed, {
          status: ACTION_RESULT_STATUS.REJECTED,
          reason: DESCRIPTION_EDIT_REFUSAL.NO_TASK_NAMED,
        });
        assert.deepEqual(outside, {
          status: ACTION_RESULT_STATUS.REJECTED,
          reason: DESCRIPTION_EDIT_REFUSAL.NO_TASK,
        });
        const after = Option.getOrThrow(yield* readTask(yield* memberDb(userId), other.id));
        assert.equal(after.text, before.text);
      }),
  );

  it.effect(
    "an agent looks at a picture of another task's description of its workspace, and one of a task of another workspace its member is also in is refused",
    () =>
      Effect.gen(function* () {
        const { userId, admitted } = yield* openAgent();
        const sibling = yield* startTask(userId, { name: "Seat billing" });

        const elsewhere = yield* createTask(userId, {
          name: "Side project",
          organizationId: yield* openWorkspace(userId),
        });

        const picture = {
          contentType: PICTURE_TYPE.PNG,
          bytes: Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 4, 2]),
        };

        const look = (taskId: string) =>
          Effect.gen(function* () {
            const kept = yield* keepDescriptionFileBytes(yield* memberDb(userId), taskId, picture);
            assert.equal(kept.status, DESCRIPTION_ATTACHMENT_KEEP.KEPT);

            if (kept.status !== DESCRIPTION_ATTACHMENT_KEEP.KEPT) return assert.fail("no picture");
            const address = descriptionAttachmentAddress({ taskId, attachmentId: kept.id }, "acme");

            return yield* runAgentLookAtPicture(admitted, unparsedWire({ address }), noSandbox);
          });

        const onSibling = yield* look(sibling.id);
        const outside = yield* look(elsewhere.id);

        assert.equal(onSibling.status, PICTURE_LOOK_STATUS.LOOKED);
        assert.deepEqual(outside, pictureNotLooked(PICTURE_LOOK_REFUSAL.ELSEWHERE));
      }),
  );

  it.effect(
    "an agent looks at a picture a member put on a thread of its workspace, and one on a thread of another workspace its member is also in is refused",
    () =>
      Effect.gen(function* () {
        const { userId, agent, admitted } = yield* openAgent();

        const elsewhere = yield* createTask(userId, {
          name: "Side project",
          organizationId: yield* openWorkspace(userId),
        });

        const outsider = yield* agentOn(userId, elsewhere.id);
        const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 4, 2]);

        const look = (on: Agent) =>
          Effect.gen(function* () {
            const poster = {
              userId,
              taskId: agentTaskId(on),
              agentId: on.id,
              organizationId: on.organizationId,
              conversationId: on.conversationId,
            };

            yield* postToInbox(
              poster,
              unparsedWire({
                key: "mockup",
                to: `[@Ada](${encodeMention({ kind: MENTION_KIND.PERSON, userId: userId }, { workspace: "acme", repository: null })})`,
                title: "Which mockup?",
                body: "Have a look.",
              }),
              noSandbox,
              randomUUID(),
            );
            const [item] = yield* taskInboxItems(yield* memberDb(userId), poster.taskId);
            assert.ok(item);
            yield* postInboxMessage(yield* memberDb(userId), item.id, {
              text: "This one.",
              clientKey: randomUUID(),
              files: [
                {
                  name: "mockup.png",
                  mediaType: PICTURE_TYPE.PNG,
                  data: Buffer.from(png).toString("base64"),
                },
              ],
            });

            const read = Option.getOrThrow(
              yield* readInboxItem(yield* memberDb(userId), item.id),
            ).item;

            const attachmentId = read.thread?.flatMap((message) => message.files ?? [])[0]
              ?.attachmentId;

            assert.ok(attachmentId);
            const place = { kind: LINK_DESTINATION.INBOX_ITEM, taskId: on.taskId, itemId: item.id };
            const address = inboxAttachmentAddress(place, attachmentId, "acme");

            return yield* runAgentLookAtPicture(admitted, unparsedWire({ address }), noSandbox);
          });

        const inWorkspace = yield* look(agent);
        const outside = yield* look(outsider);

        assert.deepEqual(inWorkspace, {
          status: PICTURE_LOOK_STATUS.LOOKED,
          mediaType: PICTURE_TYPE.PNG,
          image: Buffer.from(png).toString("base64"),
        });
        assert.deepEqual(outside, pictureNotLooked(PICTURE_LOOK_REFUSAL.ELSEWHERE));
      }),
  );

  it.effect(
    "an agent's comment call naming a task of another workspace is refused and changes no thread, and it reads a teammate's task's comments",
    () =>
      Effect.gen(function* () {
        const userId = yield* openGithubUser();
        const teammate = yield* openGithubUser();
        const own = yield* startTask(userId, { name: "Seat billing" });
        yield* joinWorkspace(own.workspaceId, teammate);

        const theirs = yield* createTask(teammate, {
          name: "Teammate's invites",
          organizationId: own.workspaceId,
        });

        const elsewhere = yield* createTask(userId, {
          name: "Side project",
          organizationId: yield* openWorkspace(userId),
        });

        yield* openThread(teammate, theirs.id);
        const outsideThread = yield* openThread(userId, elsewhere.id);
        const agent = yield* agentOn(userId, own.id);
        const admitted = admittedOf(agent);

        const reply = (input: Readonly<Record<string, string>>) =>
          runAgentComment(admitted, AGENT_TOOL.REPLY_TO_COMMENT, unparsedWire(input));

        const outside = yield* reply({ taskId: elsewhere.id, thread: outsideThread, words: "x" });

        const read = yield* runAgentComment(
          admitted,
          AGENT_TOOL.READ_COMMENTS,
          unparsedWire({ taskId: theirs.id, status: DESCRIPTION_COMMENT_STATUS.OPEN }),
        );

        assert.deepEqual(outside, {
          status: ACTION_RESULT_STATUS.REJECTED,
          reason: COMMENT_TOOL_REFUSAL.NO_TASK,
        });
        assert.equal(read.status, ACTION_RESULT_STATUS.ACCEPTED);

        for (const [owner, taskId] of [
          [teammate, theirs.id],
          [userId, elsewhere.id],
        ] as const) {
          const [stored] = Option.getOrThrow(
            yield* readDescriptionCommentThreads(yield* memberDb(owner), taskId),
          );

          assert.equal(stored?.entries.length, 1, taskId);
        }
      }),
  );

  it.effect(
    "replying to a media comment on a Manager mirrors a message linking the comment thread into the chat thread its picture stands in",
    () =>
      Effect.gen(function* () {
        const userId = yield* openGithubUser();
        const workspaceId = yield* openWorkspace(userId);
        const manager = yield* openManagerAgent(userId, workspaceId);
        const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
        const stored = storedAttachmentOf(png.length);
        blobs.objects.set(stored.blobKey, {
          bytes: png,
          contentType: CONVERSATION_MEDIA_TYPE.PNG,
          etag: stored.id,
        });

        const mediaId = Option.getOrThrow(
          yield* keepConversationPicture(
            { userId, conversationId: manager.conversationId },
            {
              stored,
              sha256: randomUUID().replaceAll("-", "").repeat(2),
              contentType: CONVERSATION_MEDIA_TYPE.PNG,
              width: 800,
              height: 600,
            },
          ),
        ).id;

        const say = (id: string, inReplyTo: string | null, pictureId?: string) =>
          Effect.flatMap(memberDb(userId), (db) =>
            writeManagerChatMessage(db, {
              agentId: manager.id,
              id,
              clientKey: randomUUID(),
              authorKind: MANAGER_CHAT_AUTHOR.AGENT,
              authorUserId: null,
              authorName: "Release manager",
              text: "The mockup",
              attachments:
                pictureId === undefined
                  ? []
                  : [{ id: pictureId, mediaType: CONVERSATION_MEDIA_TYPE.PNG }],
              inReplyTo,
              broadcast: false,
              turnId: null,
              lineId: null,
              now: new Date(0),
            }),
          );

        yield* say("a1b2c3d4", null);
        yield* say("0f0f0f0f", "a1b2c3d4", mediaId);
        yield* say("1e1e1e1e", null, mediaId);

        const started = yield* startMediaCommentThread(
          { actor: DESCRIPTION_COMMENT_ACTOR.MEMBER, userId },
          {
            clientKey: randomUUID(),
            media: { id: mediaId, region: { x: 0.1, y: 0.2, width: 0.3, height: 0.4 } },
            quote: "mockup.png",
            words: "Tighten the header spacing.",
          },
        );

        assert.ok("answer" in started && "thread" in started.answer);
        const threadId = started.answer.thread.id;

        const admitted: AdmittedConversation = {
          caller: userId,
          target: { userId, conversationId: manager.conversationId },
          runtimeSessionId: undefined,
          timeZone: undefined,
        };

        const answered = yield* runAgentComment(
          admitted,
          AGENT_TOOL.REPLY_TO_COMMENT,
          unparsedWire({ thread: threadId, words: "Tightened the header spacing." }),
        );

        assert.equal(answered.status, ACTION_RESULT_STATUS.ACCEPTED);

        const messages = yield* queryManagerChat(yield* memberDb(userId), manager.id, {
          limit: 10,
        });

        const mirrored = messages.find(
          (message) => mediaCommentReplyOf(message.text) !== undefined,
        );

        assert.ok(mirrored);
        assert.equal(mirrored.threadRoot, "a1b2c3d4");
        assert.deepEqual(mediaCommentReplyOf(mirrored.text), {
          line: {
            channel: MESSAGE_CHANNEL.COMMENT,
            thread_id: threadId,
            agent_id: manager.id,
            media_id: mediaId,
            words: "Tightened the header spacing.",
          },
          name: "mockup",
          words: "Tightened the header spacing.",
        });
      }),
  );
});
