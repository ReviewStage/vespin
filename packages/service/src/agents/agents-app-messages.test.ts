import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import type { LiveStatement } from "@repo/database/core/live-statement";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { settleRunnerLostTurns } from "@repo/database/models/abandoned-turns";
import {
  agentQueueNow,
  pauseAgentQueue,
  queueAgentMessage,
} from "@repo/database/models/agent-queue-store";
import { readAgent } from "@repo/database/models/agent-store";
import { upsertComposerDraft } from "@repo/database/models/composer-drafts";
import { listLaterItems } from "@repo/database/models/later-items";
import {
  readManagerChatPage,
  readManagerChatThread,
  writeManagerChatMessage,
} from "@repo/database/models/manager-chat-messages";
import { readManagerChatPins, readMessagePins } from "@repo/database/models/manager-chat-pins";
import {
  readManagerChatReactions,
  readMessageReactions,
} from "@repo/database/models/manager-chat-reactions";
import { removeProviderKey } from "@repo/database/models/provider-key-store";
import {
  linkSlackInstallation,
  recordSlackChatMessage,
} from "@repo/database/models/slack-installation-store";
import { readTask } from "@repo/database/models/task-store";
import { markThreadDone, readThreadMarks } from "@repo/database/models/thread-reads";
import { storeWriter } from "@repo/database/models/writer";
import { agentTable } from "@repo/database/schemas/agent";
import { agentBootTable } from "@repo/database/schemas/agent-boot";
import { queuedMessage } from "@repo/database/schemas/agent-queue";
import { inboxMessage } from "@repo/database/schemas/inbox-message";
import { messages } from "@repo/database/schemas/storage";
import { task as taskTable } from "@repo/database/schemas/task";
import { MESSAGE_SENDER } from "@repo/database/storage-vocabulary";
import {
  createTask,
  getTestDB,
  joinWorkspace,
  madeChiefOfStaffInPlace,
  openWorkspace,
  startTask,
} from "@repo/database/testing";
import { THREAD_KIND } from "@repo/database/thread-read-vocabulary";
import { HOSTED_API_ERROR } from "@repo/features";
import { BOOT_PHASE } from "@repo/features/agent-boot";
import { endLineParts } from "@repo/features/agent-end-line";
import { QUEUE_PAUSE } from "@repo/features/agent-queue-wire";
import {
  AGENT_BOUNDS,
  AGENT_FAILURE,
  AGENT_KIND,
  AGENT_MACHINE,
  AGENT_STATUS,
  agentChatSendAnswerSchema,
  agentListAnswerSchema,
  agentMessageAnswerSchema,
  agentMessagesAnswerSchema,
  agentPageAnswerSchema,
  agentThreadDoneAnswerSchema,
  agentThreadRemindAnswerSchema,
  attachmentUploadAnswerSchema,
  QUEUE_CHANGE,
} from "@repo/features/agent-wire";
import { CLIENT_HEADER, CLIENT_PLATFORM, HOSTED_API_VERSION } from "@repo/features/client-identity";
import { COMPOSER_DRAFT_PLACE, composerDraftPlaceKey } from "@repo/features/composer-draft-wire";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import { INBOX_ASK, INBOX_CURSOR_START, inboxAnswerSchema } from "@repo/features/inbox-wire";
import { INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import {
  MANAGER_CHAT_AUTHOR,
  MANAGER_CHAT_REACTION,
  type ManagerChatAuthor,
  managerChatEditAnswerSchema,
  managerChatPinAnswerSchema,
  managerChatReactAnswerSchema,
} from "@repo/features/manager-chat-live";
import { MANAGER_THREADS_CLAIMS, MANAGER_THREADS_READ } from "@repo/features/manager-threads-live";
import { MENTION_KIND, mentionMarkdown } from "@repo/features/mention-link";
import { messagePreviewAnswerSchema } from "@repo/features/message-preview-wire";
import { PROVIDER_KEY_KIND, PROVIDER_KEY_PROVIDER } from "@repo/features/provider-key-wire";
import { taskDeleteAnswerSchema } from "@repo/features/task-wire";
import { RUN_ON_MAC_OFF, workspaceToolsAnswerSchema } from "@repo/features/workspace-tools-wire";
import { memorySandbox } from "@repo/sandbox/testing";
import {
  MESSAGE_CHANNEL,
  MESSAGE_ROLE,
  SANDBOX_PROVIDER,
  type WireBoundaryInput,
} from "@repo/wire";
import { sentLineId } from "@repo/wire/host-ids";
import { mp4Bytes, pngBytes } from "@repo/wire/testing";
import { eq } from "drizzle-orm";
import { Array as Arr, Clock, Duration, Effect, Layer, Option, Result, Schema } from "effect";
import { SqlClient } from "effect/sql";
import { TestClock } from "effect/testing";
import { expect, vi } from "vitest";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import { postInboxThread } from "../inbox/inbox-store.js";
import {
  beginIntegrationSignIn,
  completeIntegrationSignIn,
} from "../integrations/integration-store.js";
import { listComposerDrafts } from "../live/reads/composer-drafts.js";
import { managerThreadsRead } from "../live/reads/manager-threads.js";
import type { SlackWebApi } from "../slack/slack-bot.js";
import { CLIENT_UPLOAD_LANDING_SECONDS } from "../storage/client-uploads.js";
import {
  AGENT,
  AGENT_ATTACHMENT_UPLOADS,
  AGENT_CHAT_MESSAGES,
  AGENT_INBOX,
  AGENT_MESSAGES,
  AGENT_QUEUE,
  AGENT_STOP,
  AGENT_WORKSPACE_TOOLS,
  agentStartedOn,
  chatMessagePath,
  chatPinPath,
  chatReactionPath,
  chatThreadDonePath,
  chatThreadRemindPath,
  fakeAgentSessions,
  messageAs,
  messagedAgent,
  openTask,
  RELAY_FULL_NAME,
  readAnswer,
  refusal,
  request,
  SNAPSHOT,
  sessionCookieOf,
  startAs,
  startedAgentOf,
  TASK,
  TASK_AGENTS,
  userTexts,
} from "../testing/agents-app-support.js";
import { movedOntoHostVm } from "../testing/host-vm-agent.js";
import { firstIntegrationAccount } from "../testing/integration-connect.js";
import { harnessFor } from "../testing/native-harness-fake.js";
import { STORED_FILE_OPTION } from "./attached-files.js";
import { runnerContent } from "./coder-host/runner-message.js";
import { HOST_VM_AWAY_DETAIL, hostAwayDetail } from "./coder-host/status.js";
import { CODER_TOOL_SET } from "./coder-host/tool-set.js";
import { REPOSITORY_REFUSAL } from "./repository-shell.js";
import { PLAN_REFUSAL, type PlanRefusal } from "./sessions/agent-sessions.js";

const TRANSCRIPT_ANSWER = Schema.Struct({
  ...agentMessagesAnswerSchema.fields,
  holds: Schema.optionalKey(Schema.Boolean),
});

const SUITE = Layer.merge(getTestDB(), memorySandbox().layer);

const FIXTURE_AUTH_SECRET = "fixture-auth-secret-of-thirty-two-characters";

it.layer(SUITE)("messaging a coding agent", (it) => {
  it.effect(
    "a host VM agent whose Mac went to sleep mid-turn ends on the Mac's name for its owner, and on no name for a teammate",
    () =>
      Effect.gen(function* () {
        const { owner, other, task, agent, ask } = yield* messagedAgent(fakeAgentSessions(), {
          running: true,
        });

        yield* joinWorkspace(task.workspaceId, other);

        const unavailable = () =>
          Effect.map(ask(request(AGENT, owner, { id: agent.id })), (answered) => {
            const read = readAnswer(agentPageAnswerSchema, HOSTED_HTTP_STATUS.OK, answered).agent;

            return [read.portsUnavailable, read.interactiveUnavailable, read.takeoverUnavailable];
          });

        const onCloud = yield* unavailable();

        yield* movedOntoHostVm(owner, agent.id, "Studio Mac");

        const stored = Option.getOrThrow(yield* readAgent(owner, agent.id));

        yield* settleRunnerLostTurns(
          yield* storeWriter({ tools: CODER_TOOL_SET }),
          stored.conversationId,
          yield* Clock.currentTimeMillis,
          HOST_VM_AWAY_DETAIL,
        );

        const readAs = (userId: string) =>
          Effect.map(ask(request(AGENT_MESSAGES, userId, { id: agent.id })), (answered) => {
            const read = readAnswer(agentMessagesAnswerSchema, HOSTED_HTTP_STATUS.OK, answered);

            return [read.failureReason, read.hostAsleep, read.hostLost];
          });

        assert.deepEqual(
          [yield* readAs(owner), yield* readAs(other)],
          [
            [AGENT_FAILURE.SANDBOX, { host: "Studio Mac" }, undefined],
            [AGENT_FAILURE.SANDBOX, {}, undefined],
          ],
        );
        assert.deepEqual(
          [onCloud, yield* unavailable()],
          [
            [undefined, undefined, undefined],
            [true, true, true],
          ],
        );
      }),
  );

  it.effect.each([
    ["the words of a lapse that went before", hostAwayDetail("origin")],
    ["the words of its own lapse", HOST_VM_AWAY_DETAIL],
  ])(
    "a host VM agent whose checkout failed on stderr ending in %s reads as the checkout's failure, never its Mac asleep",
    ([, words]) =>
      Effect.gen(function* () {
        const { owner, agent, ask } = yield* messagedAgent(fakeAgentSessions(), { running: true });
        yield* movedOntoHostVm(owner, agent.id, "Studio Mac");
        const stored = Option.getOrThrow(yield* readAgent(owner, agent.id));

        yield* settleRunnerLostTurns(
          yield* storeWriter({ tools: CODER_TOOL_SET }),
          stored.conversationId,
          yield* Clock.currentTimeMillis,
          `${REPOSITORY_REFUSAL.CHECKOUT_FAILED}: fatal: ${words}`,
        );

        const read = readAnswer(
          agentMessagesAnswerSchema,
          HOSTED_HTTP_STATUS.OK,
          yield* ask(request(AGENT_MESSAGES, owner, { id: agent.id })),
        );

        assert.deepEqual([read.failureReason, read.hostAsleep], [AGENT_FAILURE.SANDBOX, undefined]);
      }),
  );

  it.effect(
    "a teammate's session cookie messages the owner's agent through its harness acting for the owner, and stops it and deletes its task through the harness acting for the teammate and never for the owner the rows name",
    () =>
      Effect.gen(function* () {
        const messaged = yield* messagedAgent(fakeAgentSessions(), { running: false });
        yield* joinWorkspace(messaged.task.workspaceId, messaged.other);
        const stopped = yield* messagedAgent(fakeAgentSessions(), { running: true });
        yield* joinWorkspace(stopped.task.workspaceId, stopped.other);
        const teammate = sessionCookieOf(stopped.other);

        const sent = yield* messaged.ask(
          request(AGENT_MESSAGES, undefined, {
            method: "POST",
            id: messaged.agent.id,
            cookie: sessionCookieOf(messaged.other),
            body: { text: "Use the new table.", clientKey: randomUUID() },
          }),
        );

        const agentStop = yield* stopped.ask(
          request(AGENT_STOP, undefined, {
            method: "POST",
            id: stopped.agent.id,
            cookie: teammate,
          }),
        );

        const deleted = yield* stopped.ask(
          request(TASK(stopped.task.id), undefined, { method: "DELETE", cookie: teammate }),
        );

        assert.equal(sent.status, HOSTED_HTTP_STATUS.ACCEPTED, JSON.stringify(sent.body));
        assert.deepEqual(
          messaged.agentSessions.sent.map((each) => [each.authorization, each.sessionId]),
          [[harnessFor(messaged.owner), messaged.sessionId]],
        );
        assert.equal(agentStop.status, HOSTED_HTTP_STATUS.OK);
        assert.equal(
          readAnswer(taskDeleteAnswerSchema, HOSTED_HTTP_STATUS.OK, deleted).deleted,
          true,
        );
        assert.deepEqual(stopped.agentSessions.canceled, [[stopped.sessionId, "turn_0"]]);
        assert.deepEqual(stopped.agentSessions.canceledAs, [harnessFor(stopped.other)]);
        assert.deepEqual(stopped.agentSessions.reset, [stopped.sessionId]);
        assert.deepEqual(stopped.agentSessions.resetAs, [harnessFor(stopped.other)]);
      }),
  );

  it.effect(
    "a message the plan refuses stays in the transcript with its turn failed, and its resend hands it over once whether or not it says it is a retry",
    () =>
      Effect.gen(function* () {
        let refusing: PlanRefusal | undefined = PLAN_REFUSAL.UNREADABLE;
        const agentSessions = fakeAgentSessions({ refusing: () => refusing });
        const { owner, agent, ask } = yield* messagedAgent(agentSessions, { running: false });
        const clientKey = randomUUID();
        const text = "Ship the invite links.";
        const send = (body: WireBoundaryInput) => ask(messageAs(owner, agent.id, body));

        const page = () =>
          Effect.map(ask(request(AGENT, owner, { id: agent.id })), (answered) =>
            readAnswer(agentPageAnswerSchema, HOSTED_HTTP_STATUS.OK, answered),
          );

        const said = () =>
          Effect.map(ask(request(AGENT_MESSAGES, owner, { id: agent.id })), (answered) =>
            userTexts(readAnswer(TRANSCRIPT_ANSWER, HOSTED_HTTP_STATUS.OK, answered)),
          );

        const refused = yield* send({ text, clientKey });
        const failed = (yield* page()).agent;

        const stood = {
          said: yield* said(),
          status: failed.status,
          ended: endLineParts(failed.status, failed.turn?.failure)?.words,
        };

        refusing = undefined;
        const handed = () => agentSessions.sent.map((each) => each.message.lineId);
        const resent = yield* send({ text, clientKey });
        const handedOnResend = handed();
        const retried = yield* send({ text, clientKey, retry: true });

        assert.deepEqual(
          refused,
          refusal(HOSTED_HTTP_STATUS.CONFLICT, HOSTED_API_ERROR.AGENT_PLAN_SIGNED_OUT),
        );
        assert.deepEqual(stood, {
          said: [SNAPSHOT, text],
          status: AGENT_STATUS.FAILED,
          ended:
            "Failed: the plan paying for this agent can't be read; its starter connects it again in Settings",
        });
        assert.deepEqual(
          [resent.status, retried.status],
          [HOSTED_HTTP_STATUS.ACCEPTED, HOSTED_HTTP_STATUS.ACCEPTED],
        );
        assert.deepEqual([handedOnResend.length, handed().length], [1, 1]);
        assert.deepEqual(yield* said(), [SNAPSHOT, text]);
      }),
  );

  it.effect(
    "a member's video lands in storage once by a presigned PUT and reaches the agent as a stored file beside a picture sent inline as before",
    () =>
      Effect.gen(function* () {
        vi.stubEnv("BETTER_AUTH_SECRET", FIXTURE_AUTH_SECRET);
        const agentSessions = fakeAgentSessions();

        const { owner, agent, ask, blobs } = yield* messagedAgent(agentSessions, {
          running: false,
        });

        const video = new Uint8Array(10_000_000);
        video.set(mp4Bytes(4, 3));
        const picture = Buffer.from(pngBytes(2, 2)).toString("base64");

        const presigned = readAnswer(
          attachmentUploadAnswerSchema,
          HOSTED_HTTP_STATUS.OK,
          yield* ask(
            request(AGENT_ATTACHMENT_UPLOADS, owner, {
              method: "POST",
              body: { mediaType: "video/mp4", byteCount: video.byteLength },
            }),
          ),
        );

        blobs.acceptUpload(presigned.url, "video/mp4", video);
        const stored = new URL(presigned.url).pathname.slice(1);

        const body = {
          text: "Watch the recording.",
          clientKey: randomUUID(),
          attachments: [
            {
              name: "recording.mp4",
              mediaType: "video/mp4",
              upload: presigned.upload,
              byteCount: video.byteLength,
            },
            { name: "screen.png", mediaType: "image/png", data: picture },
          ],
        };

        const sent = yield* ask(messageAs(owner, agent.id, body));
        const handed = agentSessions.sent.at(-1)?.message.message;
        const files = Arr.isArray(handed) ? handed.filter((part) => part.type === "file") : [];

        assert.equal(sent.status, HOSTED_HTTP_STATUS.ACCEPTED, JSON.stringify(sent.body));
        assert.ok(JSON.stringify(body).length < 2_000);
        assert.deepEqual(
          files.map((part) => [
            part.filename,
            part.data,
            part.providerOptions?.[STORED_FILE_OPTION],
          ]),
          [
            ["recording.mp4", "", { blobKey: stored, byteCount: video.byteLength }],
            ["screen.png", `data:image/png;base64,${picture}`, undefined],
          ],
        );
        assert.deepEqual(
          [...blobs.objects.values()].filter(
            (object) => object.bytes.byteLength === video.byteLength,
          ).length,
          1,
        );
      }),
  );

  it.effect(
    "four uploaded screenshots past the 3 MB inline cap send once by reference, deliver as file-backed vision blocks, and refuse another user's token, animated GIFs, or oversized images",
    () =>
      Effect.gen(function* () {
        vi.stubEnv("BETTER_AUTH_SECRET", FIXTURE_AUTH_SECRET);
        const agentSessions = fakeAgentSessions();

        const { owner, other, task, agent, ask, blobs } = yield* messagedAgent(agentSessions, {
          running: false,
        });

        yield* joinWorkspace(task.workspaceId, other);

        const uploadPng = (marker: number, size: number) =>
          Effect.gen(function* () {
            const bytes = new Uint8Array(size);
            bytes.set(pngBytes(2, 2));
            bytes[bytes.byteLength - 1] = marker;

            const presigned = readAnswer(
              attachmentUploadAnswerSchema,
              HOSTED_HTTP_STATUS.OK,
              yield* ask(
                request(AGENT_ATTACHMENT_UPLOADS, owner, {
                  method: "POST",
                  body: { mediaType: "image/png", byteCount: bytes.byteLength },
                }),
              ),
            );

            blobs.acceptUpload(presigned.url, "image/png", bytes);

            return {
              upload: presigned.upload,
              stored: new URL(presigned.url).pathname.slice(1),
              byteCount: bytes.byteLength,
            };
          });

        const shots = yield* Effect.forEach([1, 2, 3, 4], (marker) => uploadPng(marker, 1_300_000));

        const body = {
          text: "Compare all four screenshots.",
          clientKey: randomUUID(),
          attachments: shots.map((shot, index) => ({
            name: `shot-${index + 1}.png`,
            mediaType: "image/png",
            upload: shot.upload,
            byteCount: shot.byteCount,
          })),
        };

        const sent = yield* ask(messageAs(owner, agent.id, body));
        const handed = agentSessions.sent.at(-1)?.message.message;

        expect(sent.status).toBe(HOSTED_HTTP_STATUS.ACCEPTED);
        expect(JSON.stringify(body).length).toBeLessThan(2_500);
        expect(Arr.isArray(handed)).toBe(true);

        const files = Arr.isArray(handed) ? handed.filter((part) => part.type === "file") : [];

        expect(
          files.map((part) => [
            part.filename,
            part.data,
            part.providerOptions?.[STORED_FILE_OPTION],
          ]),
        ).toStrictEqual(
          shots.map((shot, index) => [
            `shot-${index + 1}.png`,
            "",
            { blobKey: shot.stored, byteCount: shot.byteCount },
          ]),
        );

        expect(
          [...blobs.objects.values()].filter((object) => object.bytes.byteLength === 1_300_000)
            .length,
        ).toBe(4);

        const rendered = runnerContent(handed ?? "", {
          harness: "Claude Code",
          lineId: "line-1",
          attachments: "/home/agent/.user_uploaded",
          fetches: true,
          fileImages: true,
        });

        const imageBlocks = rendered.content.filter((block) => block.type === "image");

        expect(imageBlocks).toHaveLength(4);
        expect(
          imageBlocks.every(
            (block) =>
              block.source.type === "file" &&
              block.source.media_type === "image/png" &&
              block.source.path.startsWith("/home/agent/.user_uploaded/line-1/"),
          ),
        ).toBe(true);
        expect(rendered.files).toHaveLength(4);
        expect(JSON.stringify(rendered.content).length).toBeLessThan(2_000);

        const legacy = runnerContent(handed ?? "", {
          harness: "Claude Code",
          lineId: "line-1",
          attachments: "/home/agent/.user_uploaded",
          fetches: true,
          fileImages: false,
        });

        expect(legacy.content.filter((block) => block.type === "image")).toHaveLength(0);
        expect(legacy.files).toHaveLength(4);

        const stolen = yield* uploadPng(9, 1_000);

        const theft = yield* ask(
          messageAs(other, agent.id, {
            text: "Steal owner upload",
            clientKey: randomUUID(),
            attachments: [
              {
                name: "stolen.png",
                mediaType: "image/png",
                upload: stolen.upload,
                byteCount: stolen.byteCount,
              },
            ],
          }),
        );

        expect(theft).toStrictEqual(
          refusal(HOSTED_HTTP_STATUS.CONFLICT, HOSTED_API_ERROR.UPLOAD_NOT_KEPT),
        );

        const gifHead = [
          0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x01, 0x00, 0x01, 0x00, 0x80, 0x00, 0x00, 0x00, 0x00,
          0x00, 0xff, 0xff, 0xff,
        ];

        const gifFrame = [
          0x21, 0xf9, 0x04, 0x01, 0x00, 0x00, 0x00, 0x00, 0x2c, 0x00, 0x00, 0x00, 0x00, 0x01, 0x00,
          0x01, 0x00, 0x00, 0x02, 0x01, 0x44, 0x00,
        ];

        const uploadGif = (frames: number) =>
          Effect.gen(function* () {
            const bytes = new Uint8Array([
              ...gifHead,
              ...Array.from({ length: frames }, () => gifFrame).flat(),
              0x3b,
            ]);

            const presigned = readAnswer(
              attachmentUploadAnswerSchema,
              HOSTED_HTTP_STATUS.OK,
              yield* ask(
                request(AGENT_ATTACHMENT_UPLOADS, owner, {
                  method: "POST",
                  body: { mediaType: "image/gif", byteCount: bytes.byteLength },
                }),
              ),
            );

            blobs.acceptUpload(presigned.url, "image/gif", bytes);

            return { upload: presigned.upload, byteCount: bytes.byteLength };
          });

        const animated = yield* uploadGif(2);

        const animatedAnswer = yield* ask(
          messageAs(owner, agent.id, {
            text: "Animated gif",
            clientKey: randomUUID(),
            attachments: [
              {
                name: "loop.gif",
                mediaType: "image/gif",
                upload: animated.upload,
                byteCount: animated.byteCount,
              },
            ],
          }),
        );

        expect(animatedAnswer).toStrictEqual(
          refusal(HOSTED_HTTP_STATUS.CONFLICT, HOSTED_API_ERROR.UPLOAD_NOT_KEPT),
        );

        const still = yield* uploadGif(1);

        const stillAnswer = yield* ask(
          messageAs(owner, agent.id, {
            text: "Still gif",
            clientKey: randomUUID(),
            attachments: [
              {
                name: "still.gif",
                mediaType: "image/gif",
                upload: still.upload,
                byteCount: still.byteCount,
              },
            ],
          }),
        );

        expect(stillAnswer.status).toBe(HOSTED_HTTP_STATUS.ACCEPTED);

        const oversized = new Uint8Array(AGENT_BOUNDS.MAX_IMAGE_BYTES + 1_000);
        oversized.set(pngBytes(2, 2));

        const disguised = readAnswer(
          attachmentUploadAnswerSchema,
          HOSTED_HTTP_STATUS.OK,
          yield* ask(
            request(AGENT_ATTACHMENT_UPLOADS, owner, {
              method: "POST",
              body: { mediaType: "video/mp4", byteCount: oversized.byteLength },
            }),
          ),
        );

        blobs.acceptUpload(disguised.url, "video/mp4", oversized);

        const disguisedAnswer = yield* ask(
          messageAs(owner, agent.id, {
            text: "Oversized disguised PNG",
            clientKey: randomUUID(),
            attachments: [
              {
                name: "huge.png",
                mediaType: "video/mp4",
                upload: disguised.upload,
                byteCount: oversized.byteLength,
              },
            ],
          }),
        );

        expect(disguisedAnswer).toStrictEqual(
          refusal(HOSTED_HTTP_STATUS.CONFLICT, HOSTED_API_ERROR.UPLOAD_NOT_KEPT),
        );
      }),
  );

  it.effect(
    "a member's upload gone from storage or past its landing window is refused, and the agent is handed nothing",
    () =>
      Effect.gen(function* () {
        vi.stubEnv("BETTER_AUTH_SECRET", FIXTURE_AUTH_SECRET);
        const agentSessions = fakeAgentSessions();

        const { owner, agent, ask, blobs } = yield* messagedAgent(agentSessions, {
          running: false,
        });

        const video = new Uint8Array(1_000_000);
        video.set(mp4Bytes(4, 3));

        const uploaded = Effect.gen(function* () {
          const presigned = readAnswer(
            attachmentUploadAnswerSchema,
            HOSTED_HTTP_STATUS.OK,
            yield* ask(
              request(AGENT_ATTACHMENT_UPLOADS, owner, {
                method: "POST",
                body: { mediaType: "video/mp4", byteCount: video.byteLength },
              }),
            ),
          );

          blobs.acceptUpload(presigned.url, "video/mp4", video);

          return { presigned, stored: new URL(presigned.url).pathname.slice(1) };
        });

        const sendWith = (upload: string) =>
          ask(
            messageAs(owner, agent.id, {
              text: "Watch the recording.",
              clientKey: randomUUID(),
              attachments: [
                {
                  name: "Screen Recording.mov",
                  mediaType: "video/mp4",
                  upload,
                  byteCount: video.byteLength,
                },
              ],
            }),
          );

        const unkept = refusal(HOSTED_HTTP_STATUS.CONFLICT, HOSTED_API_ERROR.UPLOAD_NOT_KEPT);
        const gone = yield* uploaded;
        blobs.objects.delete(gone.stored);

        assert.deepEqual(yield* sendWith(gone.presigned.upload), unkept);

        const lapsed = yield* uploaded;
        yield* TestClock.adjust(Duration.seconds(CLIENT_UPLOAD_LANDING_SECONDS + 1));

        assert.deepEqual(yield* sendWith(lapsed.presigned.upload), unkept);
        assert.equal(agentSessions.sent.length, 0);
      }),
  );

  it.effect(
    "a start hands its first turn a member's uploaded video in the order attached, and one whose upload is gone is refused with nothing handed",
    () =>
      Effect.gen(function* () {
        vi.stubEnv("BETTER_AUTH_SECRET", FIXTURE_AUTH_SECRET);
        const agentSessions = fakeAgentSessions();
        const { owner, task, ask, blobs } = yield* openTask({ agentSessions });
        const video = new Uint8Array(5_000_000);
        video.set(mp4Bytes(4, 3));
        const picture = Buffer.from(pngBytes(2, 2)).toString("base64");

        const uploaded = Effect.gen(function* () {
          const presigned = readAnswer(
            attachmentUploadAnswerSchema,
            HOSTED_HTTP_STATUS.OK,
            yield* ask(
              request(AGENT_ATTACHMENT_UPLOADS, owner, {
                method: "POST",
                body: { mediaType: "video/mp4", byteCount: video.byteLength },
              }),
            ),
          );

          blobs.acceptUpload(presigned.url, "video/mp4", video);

          return { upload: presigned.upload, stored: new URL(presigned.url).pathname.slice(1) };
        });

        const startWith = (upload: string) =>
          ask(
            startAs(owner, task.id, {
              idempotencyKey: randomUUID(),
              task: "Watch the recording.",
              attachments: [
                {
                  name: "recording.mp4",
                  mediaType: "video/mp4",
                  upload,
                  byteCount: video.byteLength,
                },
                { name: "screen.png", mediaType: "image/png", data: picture },
              ],
            }),
          );

        const kept = yield* uploaded;
        const started = yield* startWith(kept.upload);
        const handed = agentSessions.opened.at(-1)?.message.message;
        const files = Arr.isArray(handed) ? handed.filter((part) => part.type === "file") : [];

        assert.equal(started.status, HOSTED_HTTP_STATUS.CREATED, JSON.stringify(started.body));
        assert.deepEqual(
          files.map((part) => [part.filename, part.providerOptions?.[STORED_FILE_OPTION]]),
          [
            ["recording.mp4", { blobKey: kept.stored, byteCount: video.byteLength }],
            ["screen.png", undefined],
          ],
        );

        const gone = yield* uploaded;
        blobs.objects.delete(gone.stored);
        const handedBefore = agentSessions.opened.length;

        assert.deepEqual(
          yield* startWith(gone.upload),
          refusal(HOSTED_HTTP_STATUS.CONFLICT, HOSTED_API_ERROR.UPLOAD_NOT_KEPT),
        );
        assert.equal(agentSessions.opened.length, handedBefore);
      }),
  );

  it.effect("a retry of a message its failed turn never took hands it over again", () =>
    Effect.gen(function* () {
      const agentSessions = fakeAgentSessions();
      const { owner, agent, ask } = yield* messagedAgent(agentSessions, { running: false });
      const clientKey = randomUUID();
      const send = (body: WireBoundaryInput) => ask(messageAs(owner, agent.id, body));

      yield* send({ text: "Ship the invite links.", clientKey });
      const stored = yield* readAgent(owner, agent.id);

      assert.ok(Option.isSome(stored));
      const writer = yield* storeWriter({ tools: CODER_TOOL_SET });
      const now = yield* Clock.currentTimeMillis;
      yield* settleRunnerLostTurns(writer, stored.value.conversationId, now, "the sandbox failed");
      const retried = yield* send({ text: "Ship the invite links.", clientKey, retry: true });

      assert.equal(retried.status, HOSTED_HTTP_STATUS.ACCEPTED);
      assert.deepEqual(
        agentSessions.sent.map((each) => each.message.lineId),
        [sentLineId(clientKey), sentLineId(clientKey)],
      );
    }),
  );

  it.effect.each([
    { kind: AGENT_KIND.MANAGER, lifts: true, paused: undefined },
    { kind: AGENT_KIND.CODER, lifts: false, paused: QUEUE_PAUSE.STOPPED },
  ])("a member's send to a stopped $kind lifts its queue's pause: $lifts", ({ kind, paused }) =>
    Effect.gen(function* () {
      const agentSessions = fakeAgentSessions();
      const { owner, agent, ask } = yield* messagedAgent(agentSessions, { running: false });

      yield* (yield* Database).update(agentTable).set({ kind }).where(eq(agentTable.id, agent.id));

      yield* queueAgentMessage(owner, agent.id, {
        id: randomUUID(),
        text: "Then post the notes.",
      });

      yield* pauseAgentQueue(agent.id, QUEUE_PAUSE.STOPPED);
      yield* ask(messageAs(owner, agent.id, { text: "Draft the notes.", clientKey: randomUUID() }));

      assert.equal((yield* agentQueueNow(agent.id)).paused?.because, paused);
    }),
  );

  it.effect(
    "another account's session cookie reaches none of an agent's or its task's controls, which answer as nothing there and ask the harness nothing",
    () =>
      Effect.gen(function* () {
        const agentSessions = fakeAgentSessions();

        const { owner, other, task, agent, ask } = yield* messagedAgent(agentSessions, {
          running: true,
        });

        const cookie = sessionCookieOf(other);
        const notFound = refusal(HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_API_ERROR.NOT_FOUND);

        for (const asked of [
          request(AGENT_MESSAGES, undefined, {
            method: "POST",
            id: agent.id,
            cookie,
            body: { text: "Push to main.", clientKey: randomUUID() },
          }),
          request(AGENT_STOP, undefined, { method: "POST", id: agent.id, cookie }),
          request(AGENT, undefined, {
            method: "PATCH",
            id: agent.id,
            cookie,
            body: { archived: true },
          }),
          request(TASK(task.id), undefined, {
            method: "PATCH",
            cookie,
            body: { archived: true },
          }),
          request(TASK(task.id), undefined, { method: "DELETE", cookie }),
        ]) {
          const { pathname } = new URL(asked.url);
          assert.deepEqual(yield* ask(asked), notFound, `${asked.method} ${pathname}`);
        }

        assert.deepEqual(
          [agentSessions.sent, agentSessions.canceled, agentSessions.reset],
          [[], [], []],
          "the owner's Start is all the harness heard",
        );
        assert.ok(Option.isSome(yield* readTask(yield* memberDb(owner), task.id)));
      }),
  );

  it.effect(
    "a teammate's session cookie reaches nothing of a member's Chief of Staff: a message, a chat message or a reply in its thread, and a queued message answer as nothing there and hand the harness nothing, while its member's own chat message goes, and the teammate's went before it was one",
    () =>
      Effect.gen(function* () {
        const agentSessions = fakeAgentSessions();

        const { owner, other, task, agent, ask } = yield* messagedAgent(agentSessions, {
          running: false,
        });

        yield* joinWorkspace(task.workspaceId, other);

        yield* (yield* Database)
          .update(agentTable)
          .set({ kind: AGENT_KIND.MANAGER })
          .where(eq(agentTable.id, agent.id));

        const chatAs = (userId: string, text: string, threadRoot?: string) =>
          ask(
            request(AGENT_CHAT_MESSAGES, userId, {
              method: "POST",
              id: agent.id,
              body: {
                text,
                clientKey: randomUUID(),
                ...(threadRoot === undefined ? undefined : { threadRoot }),
              },
            }),
          );

        readAnswer(
          agentChatSendAnswerSchema,
          HOSTED_HTTP_STATUS.ACCEPTED,
          yield* chatAs(other, "Who owns the board update?"),
        );

        yield* madeChiefOfStaffInPlace(agent.id);
        const handed = agentSessions.sent.length;

        const root = readAnswer(
          agentChatSendAnswerSchema,
          HOSTED_HTTP_STATUS.ACCEPTED,
          yield* chatAs(owner, "Draft the board update."),
        ).messageId;

        assert.equal(agentSessions.sent.length, handed + 1, "its member's own message goes");
        const notFound = refusal(HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_API_ERROR.NOT_FOUND);

        for (const [door, answered] of [
          [
            "message",
            yield* ask(
              request(AGENT_MESSAGES, other, {
                method: "POST",
                id: agent.id,
                body: { text: "Read me the board update.", clientKey: randomUUID() },
              }),
            ),
          ],
          ["chat message", yield* chatAs(other, "Read me the board update.")],
          ["thread reply", yield* chatAs(other, "Send it to me too.", root)],
          [
            "queued message",
            yield* ask(
              request(AGENT_QUEUE, other, {
                method: "POST",
                id: agent.id,
                body: {
                  change: QUEUE_CHANGE.ADD,
                  text: "Read me the board update.",
                  id: randomUUID(),
                },
              }),
            ),
          ],
        ] as const) {
          assert.deepEqual(answered, notFound, door);
        }

        assert.equal(
          agentSessions.sent.length,
          handed + 1,
          "the teammate's words reach no harness",
        );
      }),
  );

  it.effect(
    "an account outside the workspace reaches no agent to delete and asks the harness nothing; the owner's delete of an idle agent on a task leaves the task, and a second delete finds nothing",
    () =>
      Effect.gen(function* () {
        const agentSessions = fakeAgentSessions();

        const { owner, other, task, agent, sessionId, ask } = yield* messagedAgent(agentSessions, {
          running: false,
        });

        const notFound = refusal(HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_API_ERROR.NOT_FOUND);

        const outside = yield* ask(request(AGENT, other, { method: "DELETE", id: agent.id }));
        assert.deepEqual(outside, notFound);
        assert.deepEqual([agentSessions.canceled, agentSessions.reset], [[], []]);
        assert.ok(Option.isSome(yield* readAgent(owner, agent.id)));

        const deleted = yield* ask(request(AGENT, owner, { method: "DELETE", id: agent.id }));
        const again = yield* ask(request(AGENT, owner, { method: "DELETE", id: agent.id }));

        assert.equal(deleted.status, HOSTED_HTTP_STATUS.OK, JSON.stringify(deleted.body));
        assert.deepEqual(again, notFound);
        assert.deepEqual([agentSessions.canceled, agentSessions.reset], [[], [sessionId]]);
        assert.ok(Option.isSome(yield* readTask(yield* memberDb(owner), task.id)));
      }),
  );

  it.effect(
    "a member of the plan's workspace lists, reads, and messages an agent a teammate started, named as its starter and offered its starter's harness switch, the line landing in the starter's conversation",
    () =>
      Effect.gen(function* () {
        const agentSessions = fakeAgentSessions();

        const { owner, other, task, agent, sessionId, ask, transcript } = yield* messagedAgent(
          agentSessions,
          {
            running: false,
          },
        );

        const asOther = (text: string) =>
          ask(messageAs(other, agent.id, { text, clientKey: randomUUID() }));

        assert.deepEqual(
          yield* asOther("Before I joined."),
          refusal(HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_API_ERROR.NOT_FOUND),
        );
        yield* joinWorkspace(task.workspaceId, other);

        const listed = readAnswer(
          agentListAnswerSchema,
          HOSTED_HTTP_STATUS.OK,
          yield* ask(request(TASK_AGENTS, other, { id: task.id })),
        );

        assert.deepEqual(
          listed.agents.map((each) => [each.id, each.status]),
          [[agent.id, AGENT_STATUS.COMPLETED]],
        );
        assert.deepEqual(
          listed.agents.map((each) => each.startedBy?.userId),
          [owner],
        );

        yield* removeProviderKey(
          owner,
          task.workspaceId,
          PROVIDER_KEY_PROVIDER.OPENAI,
          PROVIDER_KEY_KIND.API_KEY,
        );

        const read = readAnswer(
          agentMessagesAnswerSchema,
          HOSTED_HTTP_STATUS.OK,
          yield* ask(request(AGENT_MESSAGES, other, { id: agent.id })),
        );

        assert.deepEqual(userTexts(read), [SNAPSHOT]);
        assert.deepEqual(
          ["anthropic", "openai"].map((each) => read.switchReach?.paidProviders.includes(each)),
          [true, false],
        );

        const sent = readAnswer(
          agentMessageAnswerSchema,
          HOSTED_HTTP_STATUS.ACCEPTED,
          yield* asOther("Rename the subject line too."),
        );

        assert.equal(sent.agent.status, AGENT_STATUS.RUNNING);
        assert.equal(sent.agent.startedBy?.userId, owner);
        assert.deepEqual(
          agentSessions.sent.map((each) => [each.authorization, each.sessionId]),
          [[harnessFor(owner), sessionId]],
        );
        assert.deepEqual(yield* transcript(), {
          lines: [SNAPSHOT, "Rename the subject line too."],
          status: AGENT_STATUS.RUNNING,
        });
      }),
  );

  it.effect(
    "an agent in a VM on its starter's Mac is offered the harnesses its payer reaches, as a cloud agent is",
    () =>
      Effect.gen(function* () {
        const { owner, task, agent, ask } = yield* messagedAgent(fakeAgentSessions(), {
          running: false,
        });

        yield* Database.use((db) =>
          db
            .update(agentTable)
            .set({ machine: AGENT_MACHINE.DEVICE, sandboxProvider: SANDBOX_PROVIDER.HOST })
            .where(eq(agentTable.id, agent.id)),
        );
        yield* removeProviderKey(
          owner,
          task.workspaceId,
          PROVIDER_KEY_PROVIDER.OPENAI,
          PROVIDER_KEY_KIND.API_KEY,
        );

        const read = readAnswer(
          agentMessagesAnswerSchema,
          HOSTED_HTTP_STATUS.OK,
          yield* ask(request(AGENT_MESSAGES, owner, { id: agent.id })),
        );

        assert.deepEqual(
          ["anthropic", "openai"].map((each) => read.switchReach?.paidProviders.includes(each)),
          [true, false],
        );
      }),
  );

  it.effect(
    "an agent reads as its own page by its id, its plan named, with the branch its last turn ended on, for a member of its workspace and no one else",
    () =>
      Effect.gen(function* () {
        const agentSessions = fakeAgentSessions();

        const { owner, other, task, agent, ask } = yield* messagedAgent(agentSessions, {
          running: false,
        });

        const page = () =>
          Effect.map(ask(request(AGENT, owner, { id: agent.id })), (answered) =>
            readAnswer(agentPageAnswerSchema, HOSTED_HTTP_STATUS.OK, answered),
          );

        const onTask = yield* page();
        yield* Database.use((db) =>
          db
            .update(agentTable)
            .set({ branch: "luke/invite-links" })
            .where(eq(agentTable.id, agent.id)),
        );
        const ended = yield* page();
        const outside = yield* ask(request(AGENT, other, { id: agent.id }));

        assert.deepEqual(
          [onTask.agent.id, onTask.agent.taskId, onTask.agent.workspaceId, onTask.agent.repository],
          [agent.id, task.id, task.workspaceId, RELAY_FULL_NAME],
        );
        assert.deepEqual(
          [onTask.agent.branch, ended.agent.branch],
          [undefined, "luke/invite-links"],
        );
        assert.equal(ended.agent.status, AGENT_STATUS.COMPLETED);
        assert.deepEqual(
          outside,
          refusal(HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_API_ERROR.NOT_FOUND),
        );
      }),
  );

  it.effect(
    "an agent's inbox reads by the agent for a member of its workspace, and as not found for anyone else",
    () =>
      Effect.gen(function* () {
        const agentSessions = fakeAgentSessions();

        const { owner, other, task, agent, ask } = yield* messagedAgent(agentSessions, {
          running: false,
        });

        const posted = yield* postInboxThread(
          { userId: owner, taskId: task.id, agentId: agent.id },
          {
            key: "which-queue",
            title: "Which queue?",
            body: "Which queue should the jobs run on?",
            ask: { type: INBOX_ASK.ANSWER },
          },
        );

        assert.ok(Result.isSuccess(posted));

        const read = readAnswer(
          inboxAnswerSchema,
          HOSTED_HTTP_STATUS.OK,
          yield* ask(request(AGENT_INBOX, owner, { id: agent.id, after: INBOX_CURSOR_START })),
        );

        const outside = yield* ask(
          request(AGENT_INBOX, other, { id: agent.id, after: INBOX_CURSOR_START }),
        );

        assert.deepEqual(
          read.items.map((item) => [item.id, item.title]),
          [[posted.success.id, "Which queue?"]],
        );
        assert.deepEqual(
          outside,
          refusal(HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_API_ERROR.NOT_FOUND),
        );
      }),
  );

  it.effect(
    "an agent's run_on_mac standing names its starter's Mac for its starter, an agent on a device's alike with the machines its default may be set to, and reads as not found for a member who reaches the agent but not its task",
    () =>
      Effect.gen(function* () {
        const agentSessions = fakeAgentSessions();

        const { owner, other, task, agent, ask } = yield* messagedAgent(agentSessions, {
          running: false,
        });

        yield* joinWorkspace(task.workspaceId, other);
        yield* Database.use((db) =>
          db
            .update(taskTable)
            .set({ githubAccess: GITHUB_ACCESS.TOKEN })
            .where(eq(taskTable.id, task.id)),
        );

        const read = readAnswer(
          workspaceToolsAnswerSchema,
          HOSTED_HTTP_STATUS.OK,
          yield* ask(request(AGENT_WORKSPACE_TOOLS, owner, { id: agent.id })),
        );

        const teammate = yield* ask(request(AGENT_WORKSPACE_TOOLS, other, { id: agent.id }));

        assert.deepEqual(read.runOnMac, {
          on: false,
          reason: RUN_ON_MAC_OFF.MAC_AWAY,
          owner: { userId: owner, name: "Test User" },
        });
        yield* Database.use((db) =>
          db
            .update(agentTable)
            .set({ machine: AGENT_MACHINE.DEVICE })
            .where(eq(agentTable.id, agent.id)),
        );
        assert.deepEqual(
          readAnswer(
            workspaceToolsAnswerSchema,
            HOSTED_HTTP_STATUS.OK,
            yield* ask(request(AGENT_WORKSPACE_TOOLS, owner, { id: agent.id })),
          ),
          { runOnMac: read.runOnMac, machines: [] },
        );
        assert.deepEqual(
          teammate,
          refusal(HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_API_ERROR.NOT_FOUND),
        );
      }),
  );

  it.effect(
    "a message mentioning an agent on another task of the workspace hands it by its task with how to message it, and one of another workspace the sender is also in as not found",
    () =>
      Effect.gen(function* () {
        const agentSessions = fakeAgentSessions();

        const { owner, other, task, ask, sent } = yield* messagedAgent(agentSessions, {
          running: true,
        });

        const billing = yield* startTask(owner, { name: "Billing", repository: RELAY_FULL_NAME });
        const onBilling = yield* startedAgentOf(owner, billing.id, ask);
        const foreign = yield* startedAgentOf(owner, task.id, ask);
        const elsewhere = yield* openWorkspace(other);
        yield* joinWorkspace(elsewhere, owner);
        const elsewhereTask = yield* createTask(other, { organizationId: elsewhere });
        yield* Database.use((db) =>
          db
            .update(agentTable)
            .set({ taskId: elsewhereTask.id, organizationId: elsewhere })
            .where(eq(agentTable.id, foreign.agent.id)),
        );
        const place = { workspace: "acme", repository: task.repository };

        const mention = (agentId: string, name: string) =>
          mentionMarkdown({ kind: MENTION_KIND.AGENT, agentId }, name, place);

        const words = `Line up with ${mention(onBilling.agent.id, "Billing agent")} and ${mention(foreign.agent.id, "Stranger")}.`;

        yield* sent(words);

        const message = agentSessions.sent.at(-1)?.message.message;
        assert.ok(Arr.isArray(message));
        const part = message[1];
        assert.ok(part?.type === "text");
        assert.match(
          part.text,
          new RegExp(
            `another agent of your workspace on the task "Billing", "[^"]+" \\(id \`${onBilling.agent.id}\`\\)`,
            "u",
          ),
        );
        assert.equal(part.text.match(/To message it, call `message_agent`/gu)?.length, 1);
        assert.match(part.text, /The agent "Stranger": not found in your workspace\./u);
        assert.ok(!part.text.includes(`id \`${foreign.agent.id}\``), part.text);
      }),
  );

  it.effect(
    "a message mentioning people hands a member of the agent's workspace by their role, never their email, and someone of another workspace the sender is also in as not a member",
    () =>
      Effect.gen(function* () {
        const agentSessions = fakeAgentSessions();
        const { owner, other, task, sent } = yield* messagedAgent(agentSessions, { running: true });
        const elsewhere = yield* openWorkspace(other);
        yield* joinWorkspace(elsewhere, owner);
        const place = { workspace: "acme", repository: task.repository };

        const mention = (userId: string, name: string) =>
          mentionMarkdown({ kind: MENTION_KIND.PERSON, userId }, name, place);

        const words = `Ask ${mention(owner, "Me")} and ${mention(other, "Stranger")}.`;

        yield* sent(words);

        const message = agentSessions.sent.at(-1)?.message.message;
        assert.ok(Arr.isArray(message));
        const part = message[1];
        assert.ok(part?.type === "text");
        assert.match(
          part.text,
          /The developer pointed you at [^\n]+, an owner of your workspace\./u,
        );
        assert.ok(!part.text.includes("@"), part.text);
        assert.match(part.text, /The person "Stranger": not a member of your workspace\./u);
      }),
  );

  it.effect(
    "only an agent's starter switches its MCP servers, which are their own accounts; a teammate's switch is refused and changes nothing",
    () =>
      Effect.gen(function* () {
        const { agent, ask, other, owner, task } = yield* messagedAgent(
          fakeAgentSessions(),
          undefined,
        );

        yield* joinWorkspace(task.workspaceId, other);

        const switched = (as: string, disabledServers: readonly string[]) =>
          ask(request(AGENT, as, { method: "PATCH", id: agent.id, body: { disabledServers } }));

        const byStarter = yield* switched(owner, [INTEGRATION_PROVIDER.LINEAR]);
        const byTeammate = yield* switched(other, []);
        const stored = yield* readAgent(owner, agent.id);

        assert.equal(byStarter.status, HOSTED_HTTP_STATUS.OK);
        assert.deepEqual(
          byTeammate,
          refusal(HOSTED_HTTP_STATUS.FORBIDDEN, HOSTED_API_ERROR.NOT_PERMITTED),
        );
        assert.ok(Option.isSome(stored));
        assert.deepEqual(stored.value.disabledServers, [INTEGRATION_PROVIDER.LINEAR]);
      }),
  );

  it.effect(
    "a message is the owner's alone and bounded: another account and no bearer are refused by name, as are words past the bound, no words, and a key missing or past its bound, and the harness hears none of them",
    () =>
      Effect.gen(function* () {
        const agentSessions = fakeAgentSessions();

        const { owner, other, agent, ask, transcript } = yield* messagedAgent(agentSessions, {
          running: true,
        });

        const line = { text: "Rename the helper.", clientKey: randomUUID() };
        assert.deepEqual(
          yield* ask(messageAs(other, agent.id, line)),
          refusal(HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_API_ERROR.NOT_FOUND),
        );
        assert.deepEqual(
          yield* ask(messageAs(undefined, agent.id, line)),
          refusal(HOSTED_HTTP_STATUS.UNAUTHORIZED, HOSTED_API_ERROR.INVALID_TOKEN),
        );
        assert.deepEqual(
          yield* ask(
            messageAs(owner, agent.id, {
              ...line,
              text: "x".repeat(AGENT_BOUNDS.MAX_MESSAGE_CHARS + 1),
            }),
          ),
          refusal(HOSTED_HTTP_STATUS.BAD_REQUEST, HOSTED_API_ERROR.MESSAGE_TOO_LONG),
        );
        const invalid = refusal(HOSTED_HTTP_STATUS.BAD_REQUEST, HOSTED_API_ERROR.INVALID_REQUEST);
        assert.deepEqual(yield* ask(messageAs(owner, agent.id, { ...line, text: "   " })), invalid);
        assert.deepEqual(yield* ask(messageAs(owner, agent.id, { text: "Hi" })), invalid);
        assert.deepEqual(
          yield* ask(messageAs(owner, agent.id, { ...line, delivery: "queue" })),
          invalid,
        );
        assert.deepEqual(
          yield* ask(
            messageAs(owner, agent.id, {
              ...line,
              clientKey: "k".repeat(AGENT_BOUNDS.MAX_KEY_CHARS + 1),
            }),
          ),
          invalid,
        );
        assert.deepEqual(agentSessions.sent, []);
        assert.deepEqual((yield* transcript()).lines, [SNAPSHOT]);
        readAnswer(
          agentMessageAnswerSchema,
          HOSTED_HTTP_STATUS.ACCEPTED,
          yield* ask(
            messageAs(owner, agent.id, {
              text: "y".repeat(AGENT_BOUNDS.MAX_MESSAGE_CHARS),
              clientKey: "k".repeat(AGENT_BOUNDS.MAX_KEY_CHARS),
            }),
          ),
        );
        assert.equal(agentSessions.sent.length, 1);
      }),
  );

  it.effect(
    "a Manager chat send clears the draft it was typed in, a retry of it lands nothing twice, and a save stamped before the send that lands after it does not bring the draft back",
    () =>
      Effect.gen(function* () {
        const agentSessions = fakeAgentSessions();

        const { owner, task, agent, ask } = yield* messagedAgent(agentSessions, {
          running: false,
        });

        yield* (yield* Database)
          .update(agentTable)
          .set({ kind: AGENT_KIND.MANAGER })
          .where(eq(agentTable.id, agent.id));

        const [clock] = yield* (yield* SqlClient.SqlClient)<{
          readonly now: string;
        }>`select (extract(epoch from now()) * 1000)::bigint::text as now`;

        const now = Number(clock?.now);

        const place = {
          kind: COMPOSER_DRAFT_PLACE.AGENT,
          taskId: null,
          agentId: agent.id,
        } as const;

        const placeKey = composerDraftPlaceKey(place);

        const savedAt = (text: string, at: number) =>
          Effect.result(
            upsertComposerDraft(owner, {
              organizationId: task.workspaceId,
              placeKey,
              place,
              text,
              updatedAt: new Date(at),
            }),
          );

        yield* savedAt("Ship the inv", now - 2_000);

        const clientKey = randomUUID();

        const send = () =>
          ask(
            request(AGENT_CHAT_MESSAGES, owner, {
              method: "POST",
              id: agent.id,
              body: {
                text: "Ship the invites.",
                clientKey,
                clearsDraft: { placeKey, updatedAt: now },
              },
            }),
          );

        const handed = agentSessions.sent.length;

        expect(
          readAnswer(agentChatSendAnswerSchema, HOSTED_HTTP_STATUS.ACCEPTED, yield* send()),
        ).toBeDefined();
        expect(
          readAnswer(agentChatSendAnswerSchema, HOSTED_HTTP_STATUS.ACCEPTED, yield* send()),
        ).toBeDefined();
        expect(agentSessions.sent.length).toBe(handed + 1);

        yield* savedAt("Ship the invi", now - 1_000);

        expect(yield* listComposerDrafts(owner, task.workspaceId)).toEqual([]);
      }),
  );

  it.effect(
    "a Manager chat message a member names its own id lands under it once however often it is sent; a teammate naming that id is refused as taken and an account outside the workspace finds nothing, neither one reading or changing the member's words",
    () =>
      Effect.gen(function* () {
        const agentSessions = fakeAgentSessions();

        const { owner, other, task, agent, ask } = yield* messagedAgent(agentSessions, {
          running: false,
        });

        yield* (yield* Database)
          .update(agentTable)
          .set({ kind: AGENT_KIND.MANAGER })
          .where(eq(agentTable.id, agent.id));

        const id = randomUUID();

        const sendAs = (userId: string, text: string) =>
          ask(
            request(AGENT_CHAT_MESSAGES, userId, {
              method: "POST",
              id: agent.id,
              body: { id, text, clientKey: id },
            }),
          );

        const landedId = (text: string) =>
          Effect.map(
            sendAs(owner, text),
            (answered) =>
              readAnswer(agentChatSendAnswerSchema, HOSTED_HTTP_STATUS.ACCEPTED, answered)
                .messageId,
          );

        const handed = agentSessions.sent.length;
        const landed = [yield* landedId("Cut the release."), yield* landedId("Cut it now.")];

        assert.deepEqual(landed, [id, id]);
        assert.deepEqual(
          yield* ask(
            request(AGENT_CHAT_MESSAGES, owner, {
              method: "POST",
              id: agent.id,
              body: { id, text: "Cut it later.", clientKey: randomUUID() },
            }),
          ),
          refusal(HOSTED_HTTP_STATUS.BAD_REQUEST, HOSTED_API_ERROR.INVALID_REQUEST),
        );
        assert.equal(agentSessions.sent.length, handed + 1, "the retry hands the harness nothing");

        assert.deepEqual(
          yield* sendAs(other, "Hold the release."),
          refusal(HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_API_ERROR.NOT_FOUND),
        );
        yield* joinWorkspace(task.workspaceId, other);
        assert.deepEqual(
          yield* sendAs(other, "Hold the release."),
          refusal(HOSTED_HTTP_STATUS.CONFLICT, HOSTED_API_ERROR.ID_TAKEN),
        );
        assert.equal(
          agentSessions.sent.length,
          handed + 1,
          "the teammate's words reach no harness",
        );

        assert.deepEqual(
          (yield* readManagerChatPage(yield* memberDb(owner), agent.id, { limit: 10 })).map(
            (message) => [message.id, message.authorUserId, message.text],
          ),
          [[id, owner, "Cut the release."]],
        );
      }),
  );

  it.effect(
    "a Manager chat message held while its Manager boots keeps its id: a teammate naming it, or a send naming the key of one queued under another id, is refused as taken, and its sender's resend queues nothing more",
    () =>
      Effect.gen(function* () {
        const agentSessions = fakeAgentSessions();

        const { owner, other, task, agent, ask } = yield* messagedAgent(agentSessions, {
          running: false,
        });

        const db = yield* Database;
        const now = yield* Clock.currentTimeMillis;

        yield* db
          .update(agentTable)
          .set({ kind: AGENT_KIND.MANAGER })
          .where(eq(agentTable.id, agent.id));
        yield* joinWorkspace(task.workspaceId, other);
        yield* db
          .insert(agentBootTable)
          .values({
            agentId: agent.id,
            phase: BOOT_PHASE.STARTING,
            phaseAt: new Date(now),
            deadlineAt: new Date(now + 60_000),
          })
          .onConflictDoUpdate({
            target: agentBootTable.agentId,
            set: { phase: BOOT_PHASE.STARTING },
          });

        const id = randomUUID();

        const sendAs = (userId: string, text: string) =>
          ask(
            request(AGENT_CHAT_MESSAGES, userId, {
              method: "POST",
              id: agent.id,
              body: { id, text, clientKey: id },
            }),
          );

        const queued = () =>
          db
            .select({ userId: queuedMessage.userId, text: queuedMessage.text })
            .from(queuedMessage)
            .where(eq(queuedMessage.agentId, agent.id));

        const held = readAnswer(
          agentChatSendAnswerSchema,
          HOSTED_HTTP_STATUS.ACCEPTED,
          yield* sendAs(owner, "Cut the release."),
        );

        assert.equal(held.messageId, id);
        assert.deepEqual(
          yield* sendAs(other, "Hold the release."),
          refusal(HOSTED_HTTP_STATUS.CONFLICT, HOSTED_API_ERROR.ID_TAKEN),
        );
        assert.equal(
          (yield* sendAs(owner, "Cut the release.")).status,
          HOSTED_HTTP_STATUS.ACCEPTED,
        );
        assert.deepEqual(yield* queued(), [{ userId: owner, text: "Cut the release." }]);

        const unnamed = randomUUID();

        const queueUnnamed = yield* ask(
          request(AGENT_CHAT_MESSAGES, owner, {
            method: "POST",
            id: agent.id,
            body: { text: "Tag it.", clientKey: unnamed },
          }),
        );

        assert.equal(queueUnnamed.status, HOSTED_HTTP_STATUS.ACCEPTED);
        assert.deepEqual(
          yield* ask(
            request(AGENT_CHAT_MESSAGES, owner, {
              method: "POST",
              id: agent.id,
              body: { id: unnamed, text: "Tag it.", clientKey: unnamed },
            }),
          ),
          refusal(HOSTED_HTTP_STATUS.CONFLICT, HOSTED_API_ERROR.ID_TAKEN),
        );
      }),
  );

  it.effect(
    "a Manager chat message sent as a retry lands under its own id even when the retry hands over another message that was lost",
    () =>
      Effect.gen(function* () {
        let refusing: PlanRefusal | undefined = PLAN_REFUSAL.UNREADABLE;
        const agentSessions = fakeAgentSessions({ refusing: () => refusing });
        const { owner, agent, ask } = yield* messagedAgent(agentSessions, { running: false });

        yield* (yield* Database)
          .update(agentTable)
          .set({ kind: AGENT_KIND.MANAGER })
          .where(eq(agentTable.id, agent.id));

        const send = (id: string, text: string, retry?: true) =>
          ask(
            request(AGENT_CHAT_MESSAGES, owner, {
              method: "POST",
              id: agent.id,
              body: { id, text, clientKey: id, ...(retry === undefined ? undefined : { retry }) },
            }),
          );

        const lost = randomUUID();
        const next = randomUUID();

        assert.deepEqual(
          yield* send(lost, "Cut the release."),
          refusal(HOSTED_HTTP_STATUS.CONFLICT, HOSTED_API_ERROR.AGENT_PLAN_SIGNED_OUT),
        );
        refusing = undefined;

        const landed = readAnswer(
          agentChatSendAnswerSchema,
          HOSTED_HTTP_STATUS.ACCEPTED,
          yield* send(next, "Tag it v2.", true),
        );

        const chat = yield* readManagerChatPage(yield* memberDb(owner), agent.id, { limit: 10 });

        assert.equal(landed.messageId, next);
        assert.ok(
          chat.some((message) => message.id === next && message.text === "Tag it v2."),
          JSON.stringify(chat.map((message) => [message.id, message.text])),
        );
      }),
  );

  it.effect(
    "a member's reminder on a thread of a Manager's chat lands on their own Later row for one message of that thread, the root when none is named, and clearing it keeps the message saved with no reminder; an account outside the workspace sets none",
    () =>
      Effect.gen(function* () {
        const { owner, other, agent, ask } = yield* messagedAgent(fakeAgentSessions(), {
          running: false,
        });

        yield* (yield* Database)
          .update(agentTable)
          .set({ kind: AGENT_KIND.MANAGER })
          .where(eq(agentTable.id, agent.id));

        const sendIn = (text: string, threadRoot?: string) =>
          Effect.map(
            ask(
              request(AGENT_CHAT_MESSAGES, owner, {
                method: "POST",
                id: agent.id,
                body: {
                  text,
                  clientKey: randomUUID(),
                  ...(threadRoot === undefined ? undefined : { threadRoot }),
                },
              }),
            ),
            (answered) =>
              readAnswer(agentChatSendAnswerSchema, HOSTED_HTTP_STATUS.ACCEPTED, answered)
                .messageId,
          );

        const release = yield* sendIn("Cut the release?");
        const keys = yield* sendIn("Rotate the keys?");
        const reply = yield* sendIn("Not yet.", release);
        const until = (yield* Clock.currentTimeMillis) + 60 * 60_000;

        const remind = (
          userId: string,
          thread: string,
          body: { readonly until: number | null; readonly messageId?: string },
        ) =>
          ask(request(chatThreadRemindPath(thread), userId, { method: "PUT", id: agent.id, body }));

        const reminders = (userId: string) =>
          Effect.map(listLaterItems(userId), (items) =>
            items.map((item) => [item.remindAt?.getTime(), item.messageId]).toSorted(),
          );

        const db = yield* Database;

        const stored = (chatId: string) =>
          Effect.map(
            db
              .select({ id: inboxMessage.id })
              .from(inboxMessage)
              .where(eq(inboxMessage.chatId, chatId)),
            ([row]) => row?.id,
          );

        const threadNotFound = refusal(HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_API_ERROR.NOT_FOUND);

        const threadReminder = (userId: string) =>
          Effect.gen(function* () {
            const statements = Option.getOrThrow(
              managerThreadsRead.statements({
                userId,
                before: "",
                claims: MANAGER_THREADS_CLAIMS.UNSERVED,
              }),
            );

            const sqlClient = yield* SqlClient.SqlClient;

            const run = (statement: LiveStatement) =>
              sqlClient.unsafe(statement.sql, [...statement.params]);

            const { threads } = yield* Schema.decodeUnknownEffect(MANAGER_THREADS_READ.rows)({
              threads: yield* run(statements.threads),
              messages: yield* run(statements.messages),
            });

            const thread = threads.find((row) => row.rootId === release);

            return [thread?.remindAt, thread?.remindMessageId, thread?.remindThrough];
          });

        assert.deepEqual(
          yield* remind(other, release, { until, messageId: reply }),
          threadNotFound,
        );
        assert.deepEqual(yield* remind(owner, keys, { until, messageId: reply }), threadNotFound);

        const reminded = readAnswer(
          agentThreadRemindAnswerSchema,
          HOSTED_HTTP_STATUS.OK,
          yield* remind(owner, release, { until, messageId: reply }),
        );

        assert.deepEqual(
          [reminded.remindAt, yield* reminders(owner), yield* reminders(other)],
          [until, [[until, yield* stored(reply)]], []],
        );
        assert.deepEqual(yield* threadReminder(owner), [until, reply, null]);

        yield* remind(owner, release, { until });

        assert.deepEqual(
          yield* reminders(owner),
          [
            [until, yield* stored(release)],
            [undefined, yield* stored(reply)],
          ].toSorted(),
        );

        yield* remind(owner, release, { until: null });

        assert.deepEqual(
          yield* reminders(owner),
          [
            [undefined, yield* stored(release)],
            [undefined, yield* stored(reply)],
          ].toSorted(),
        );
        assert.deepEqual(yield* threadReminder(owner), [null, null, null]);
      }),
  );

  it.effect(
    "a member marks a thread of a Manager's chat done through its newest message, on their own mark alone, and Undo clears it; an account outside the workspace marks none",
    () =>
      Effect.gen(function* () {
        const { owner, other, agent, ask } = yield* messagedAgent(fakeAgentSessions(), {
          running: false,
        });

        yield* (yield* Database)
          .update(agentTable)
          .set({ kind: AGENT_KIND.MANAGER })
          .where(eq(agentTable.id, agent.id));

        const sendIn = (text: string, threadRoot?: string) =>
          Effect.map(
            ask(
              request(AGENT_CHAT_MESSAGES, owner, {
                method: "POST",
                id: agent.id,
                body: {
                  text,
                  clientKey: randomUUID(),
                  ...(threadRoot === undefined ? undefined : { threadRoot }),
                },
              }),
            ),
            (answered) =>
              readAnswer(agentChatSendAnswerSchema, HOSTED_HTTP_STATUS.ACCEPTED, answered)
                .messageId,
          );

        const release = yield* sendIn("Cut the release?");
        const reply = yield* sendIn("Not yet.", release);

        const repliedAt = (yield* readManagerChatThread(yield* memberDb(owner), agent.id, release))
          .find((message) => message.id === reply)
          ?.createdAt.getTime();

        const done = (userId: string, marked: boolean) =>
          ask(
            request(chatThreadDonePath(release), userId, {
              method: "PUT",
              id: agent.id,
              body: { done: marked },
            }),
          );

        const doneMarks = (userId: string) =>
          Effect.map(
            readThreadMarks(userId, THREAD_KIND.MANAGER_CHAT, [
              { agentId: agent.id, threadId: release },
            ]),
            (marks) => marks.map((mark) => mark.doneThrough?.getTime()),
          );

        assert.deepEqual(
          yield* done(other, true),
          refusal(HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_API_ERROR.NOT_FOUND),
        );

        const marked = readAnswer(
          agentThreadDoneAnswerSchema,
          HOSTED_HTTP_STATUS.OK,
          yield* done(owner, true),
        );

        assert.deepEqual(
          [marked.doneThrough, yield* doneMarks(owner), yield* doneMarks(other)],
          [repliedAt, [repliedAt], [undefined]],
        );

        const again = readAnswer(
          agentThreadDoneAnswerSchema,
          HOSTED_HTTP_STATUS.OK,
          yield* done(owner, true),
        );

        const stale = yield* markThreadDone(
          owner,
          { agentId: agent.id, kind: THREAD_KIND.MANAGER_CHAT, threadId: release },
          new Date(0),
        );

        assert.deepEqual(
          [again.txid, stale.doneThrough?.getTime(), yield* doneMarks(owner)],
          [undefined, repliedAt, [repliedAt]],
        );

        yield* done(owner, false);

        assert.deepEqual(yield* doneMarks(owner), [undefined]);
      }),
  );

  it.effect(
    "no Manager's chat is written by an account outside its workspace, nor through an agent that is no Manager",
    () =>
      Effect.gen(function* () {
        const agentSessions = fakeAgentSessions();
        const opened = yield* openTask({ agentSessions });
        const { owner, other, ask } = opened;
        const { agent } = yield* agentStartedOn(opened, agentSessions, { running: false });
        const coder = yield* agentStartedOn(opened, agentSessions, { running: false });
        const db = yield* Database;

        yield* db
          .update(agentTable)
          .set({ kind: AGENT_KIND.MANAGER })
          .where(eq(agentTable.id, agent.id));

        const sends = agentSessions.sent.length;
        const notFound = refusal(HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_API_ERROR.NOT_FOUND);

        const chatSend = (bearer: string, agentId: string) =>
          ask(
            request(AGENT_CHAT_MESSAGES, bearer, {
              method: "POST",
              id: agentId,
              body: { text: "Ship the invites.", clientKey: randomUUID() },
            }),
          );

        assert.deepEqual(yield* chatSend(other, agent.id), notFound);
        assert.deepEqual(yield* chatSend(owner, coder.agent.id), notFound);
        assert.equal(agentSessions.sent.length, sends);
        assert.deepEqual(
          yield* readManagerChatPage(yield* memberDb(owner), agent.id, { limit: 10 }),
          [],
        );
      }),
  );

  it.effect(
    "a member's reaction on a Manager's chat message, of any emoji by any of its Slack names, stands once however often it is given, comes off as asked, and opens no turn; none lands of a name no emoji has, from outside the workspace, or on a message the chat holds none of",
    () =>
      Effect.gen(function* () {
        const agentSessions = fakeAgentSessions();
        const opened = yield* openTask({ agentSessions });
        const { owner, other, ask } = opened;
        const { agent } = yield* agentStartedOn(opened, agentSessions, { running: false });
        const db = yield* Database;

        yield* db
          .update(agentTable)
          .set({ kind: AGENT_KIND.MANAGER })
          .where(eq(agentTable.id, agent.id));

        yield* writeManagerChatMessage(yield* memberDb(owner), {
          agentId: agent.id,
          id: "m1",
          clientKey: randomUUID(),
          authorKind: MANAGER_CHAT_AUTHOR.AGENT,
          authorUserId: null,
          authorName: "Manager",
          text: "The invites are out.",
          attachments: [],
          inReplyTo: null,
          broadcast: false,
          turnId: null,
          lineId: null,
          now: new Date(yield* Clock.currentTimeMillis),
        });

        const sends = agentSessions.sent.length;

        const react = (
          bearer: string,
          messageId: string,
          reacted: boolean,
          kind: string = MANAGER_CHAT_REACTION.THUMBS_UP,
        ) =>
          ask(
            request(chatReactionPath(messageId), bearer, {
              method: "POST",
              id: agent.id,
              body: { kind, reacted },
            }),
          );

        const changed = (bearer: string, reacted: boolean, kind?: string) =>
          Effect.map(
            react(bearer, "m1", reacted, kind),
            (answered) =>
              readAnswer(managerChatReactAnswerSchema, HOSTED_HTTP_STATUS.OK, answered).changed,
          );

        const given = [
          yield* changed(owner, true),
          yield* changed(owner, true, "+1"),
          yield* changed(owner, true, "tada"),
        ];

        const standing = yield* readManagerChatReactions(owner, agent.id, ["m1"]);
        const takenOff = [yield* changed(owner, false), yield* changed(owner, false, "tada")];
        const notFound = refusal(HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_API_ERROR.NOT_FOUND);
        const invalid = refusal(HOSTED_HTTP_STATUS.BAD_REQUEST, HOSTED_API_ERROR.INVALID_REQUEST);

        assert.deepEqual(given, [true, false, true]);
        assert.deepEqual(
          standing.get("m1")?.map((reaction) => reaction.kind),
          ["thumbsup", "tada"],
        );
        assert.deepEqual(takenOff, [true, true]);
        assert.deepEqual(yield* react(owner, "m1", true, "no_such_emoji"), invalid);
        assert.deepEqual(yield* react(other, "m1", true), notFound);
        assert.deepEqual(yield* react(owner, "nope", true), notFound);
        assert.equal((yield* readManagerChatReactions(owner, agent.id, ["m1"])).size, 0);
        assert.equal(agentSessions.sent.length, sends);
      }),
  );

  it.effect(
    "a member pins a Manager's chat message for everyone and unpins it, opening no turn; none pins from outside the workspace or a message the chat holds none of",
    () =>
      Effect.gen(function* () {
        const agentSessions = fakeAgentSessions();
        const opened = yield* openTask({ agentSessions });
        const { owner, other, ask } = opened;
        const { agent } = yield* agentStartedOn(opened, agentSessions, { running: false });
        const db = yield* Database;

        yield* db
          .update(agentTable)
          .set({ kind: AGENT_KIND.MANAGER })
          .where(eq(agentTable.id, agent.id));

        yield* writeManagerChatMessage(yield* memberDb(owner), {
          agentId: agent.id,
          id: "m1",
          clientKey: randomUUID(),
          authorKind: MANAGER_CHAT_AUTHOR.AGENT,
          authorUserId: null,
          authorName: "Manager",
          text: "The invites are out.",
          attachments: [],
          inReplyTo: null,
          broadcast: false,
          turnId: null,
          lineId: null,
          now: new Date(yield* Clock.currentTimeMillis),
        });

        const sends = agentSessions.sent.length;

        const pin = (bearer: string, messageId: string, pinned: boolean) =>
          ask(
            request(chatPinPath(messageId), bearer, {
              method: "POST",
              id: agent.id,
              body: { pinned },
            }),
          );

        const changed = (pinned: boolean) =>
          Effect.map(
            pin(owner, "m1", pinned),
            (answered) =>
              readAnswer(managerChatPinAnswerSchema, HOSTED_HTTP_STATUS.OK, answered).changed,
          );

        const pinnedTwice = [yield* changed(true), yield* changed(true)];

        const standing = (yield* readManagerChatPins(owner, agent.id)).map(
          (given) => given.messageId,
        );

        const notFound = refusal(HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_API_ERROR.NOT_FOUND);

        assert.deepEqual(pinnedTwice, [true, false]);
        assert.deepEqual(standing, ["m1"]);
        assert.deepEqual(yield* pin(other, "m1", false), notFound);
        assert.deepEqual(yield* pin(owner, "nope", true), notFound);
        assert.deepEqual(yield* changed(false), true);
        assert.deepEqual(yield* readManagerChatPins(owner, agent.id), []);
        assert.equal(agentSessions.sent.length, sends);
      }),
  );

  it.effect(
    "a member reacts to and pins a coding agent's Inbox message by its own id, opening no turn; none does so from outside the workspace",
    () =>
      Effect.gen(function* () {
        const agentSessions = fakeAgentSessions();

        const { owner, other, task, agent, ask } = yield* messagedAgent(agentSessions, {
          running: false,
        });

        const db = yield* Database;

        const posted = yield* postInboxThread(
          { userId: owner, taskId: task.id, agentId: agent.id },
          {
            key: "which-queue",
            title: "Which queue?",
            body: "Which queue should the jobs run on?",
            ask: { type: INBOX_ASK.ANSWER },
          },
        );

        assert.ok(Result.isSuccess(posted));

        const [asked] = yield* db
          .select({ id: inboxMessage.id })
          .from(inboxMessage)
          .where(eq(inboxMessage.itemId, posted.success.id));

        const messageId = asked?.id ?? assert.fail("the ask was not written");
        const sends = agentSessions.sent.length;

        const react = (bearer: string) =>
          ask(
            request(chatReactionPath(messageId), bearer, {
              method: "POST",
              id: agent.id,
              body: { kind: MANAGER_CHAT_REACTION.THUMBS_UP, reacted: true },
            }),
          );

        const pin = (bearer: string) =>
          ask(
            request(chatPinPath(messageId), bearer, {
              method: "POST",
              id: agent.id,
              body: { pinned: true },
            }),
          );

        const reacted = readAnswer(
          managerChatReactAnswerSchema,
          HOSTED_HTTP_STATUS.OK,
          yield* react(owner),
        );

        const pinned = readAnswer(
          managerChatPinAnswerSchema,
          HOSTED_HTTP_STATUS.OK,
          yield* pin(owner),
        );

        const notFound = refusal(HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_API_ERROR.NOT_FOUND);
        const reactions = yield* readMessageReactions(owner, [messageId]);

        assert.deepEqual([reacted.changed, pinned.changed], [true, true]);
        assert.deepEqual(
          reactions.get(messageId)?.map((given) => given.kind),
          ["thumbsup"],
        );
        assert.deepEqual(
          (yield* readMessagePins(owner, [messageId])).map((given) => given.messageId),
          [messageId],
        );
        assert.deepEqual(yield* react(other), notFound);
        assert.deepEqual(yield* pin(other), notFound);
        assert.equal(agentSessions.sent.length, sends);
      }),
  );

  it.effect(
    "a member reacts to, pins and edits their own Manager chat message by the id their client chose for it; no client may choose an id an Inbox message already holds",
    () =>
      Effect.gen(function* () {
        const agentSessions = fakeAgentSessions();
        const opened = yield* openTask({ agentSessions });
        const { owner, ask } = opened;
        const { agent } = yield* agentStartedOn(opened, agentSessions, { running: false });
        const db = yield* Database;
        const chosen = randomUUID();

        yield* db
          .update(agentTable)
          .set({ kind: AGENT_KIND.MANAGER })
          .where(eq(agentTable.id, agent.id));

        yield* writeManagerChatMessage(yield* memberDb(owner), {
          agentId: agent.id,
          id: chosen,
          clientKey: randomUUID(),
          authorKind: MANAGER_CHAT_AUTHOR.PERSON,
          authorUserId: owner,
          authorName: "Ada",
          text: "Send the invites Friday.",
          attachments: [],
          inReplyTo: null,
          broadcast: false,
          turnId: null,
          lineId: null,
          now: new Date(yield* Clock.currentTimeMillis),
        });

        const reacted = yield* ask(
          request(chatReactionPath(chosen), owner, {
            method: "POST",
            id: agent.id,
            body: { kind: MANAGER_CHAT_REACTION.THUMBS_UP, reacted: true },
          }),
        );

        const pinned = yield* ask(
          request(chatPinPath(chosen), owner, {
            method: "POST",
            id: agent.id,
            body: { pinned: true },
          }),
        );

        const edited = yield* ask(
          request(chatMessagePath(chosen), owner, {
            method: "PATCH",
            id: agent.id,
            body: { text: "Send the invites Monday.", clientKey: randomUUID() },
          }),
        );

        assert.deepEqual(
          [
            readAnswer(managerChatReactAnswerSchema, HOSTED_HTTP_STATUS.OK, reacted).changed,
            readAnswer(managerChatPinAnswerSchema, HOSTED_HTTP_STATUS.OK, pinned).changed,
            readAnswer(managerChatEditAnswerSchema, HOSTED_HTTP_STATUS.OK, edited).changed,
          ],
          [true, true, true],
        );
        assert.deepEqual(
          (yield* readManagerChatReactions(owner, agent.id, [chosen]))
            .get(chosen)
            ?.map((given) => given.kind),
          ["thumbsup"],
        );
        assert.deepEqual(
          (yield* readManagerChatPins(owner, agent.id)).map((given) => given.messageId),
          [chosen],
        );
        assert.deepEqual(
          (yield* readManagerChatPage(yield* memberDb(owner), agent.id, { limit: 10 })).map(
            (message) => message.text,
          ),
          ["Send the invites Monday."],
        );

        const [stored] = yield* db
          .select({ id: inboxMessage.id })
          .from(inboxMessage)
          .where(eq(inboxMessage.chatId, chosen));

        const rowId = stored?.id ?? assert.fail("the chat message was not written");

        assert.deepEqual(
          yield* ask(
            request(AGENT_CHAT_MESSAGES, owner, {
              method: "POST",
              id: agent.id,
              body: { id: rowId, text: "Tag it.", clientKey: rowId },
            }),
          ),
          refusal(HOSTED_HTTP_STATUS.CONFLICT, HOSTED_API_ERROR.ID_TAKEN),
        );
      }),
  );

  it.effect(
    "a member's edit of their own Manager chat message changes it in place and tells the Manager its words before and after in a turn of their own, dropping nothing; none edits another's message",
    () =>
      Effect.gen(function* () {
        const agentSessions = fakeAgentSessions();
        const opened = yield* openTask({ agentSessions });
        const { owner, other, ask } = opened;
        const { agent } = yield* agentStartedOn(opened, agentSessions, { running: false });
        const db = yield* Database;

        yield* db
          .update(agentTable)
          .set({ kind: AGENT_KIND.MANAGER })
          .where(eq(agentTable.id, agent.id));

        const now = new Date(yield* Clock.currentTimeMillis);

        const write = (id: string, author: ManagerChatAuthor, text: string) =>
          Effect.flatMap(memberDb(owner), (db) =>
            writeManagerChatMessage(db, {
              agentId: agent.id,
              id,
              clientKey: randomUUID(),
              authorKind: author,
              authorUserId: author === MANAGER_CHAT_AUTHOR.PERSON ? owner : null,
              authorName: author === MANAGER_CHAT_AUTHOR.PERSON ? "Ada" : "Manager",
              text,
              attachments: [],
              inReplyTo: null,
              broadcast: false,
              turnId: null,
              lineId: null,
              now,
            }),
          );

        yield* write("m1", MANAGER_CHAT_AUTHOR.PERSON, "Send the invites Friday.");
        yield* write("m2", MANAGER_CHAT_AUTHOR.AGENT, "Will do.");
        const handed = () => agentSessions.sent.length;
        const before = handed();

        const edit = (bearer: string, messageId: string, text: string, clientKey = randomUUID()) =>
          ask(
            request(chatMessagePath(messageId), bearer, {
              method: "PATCH",
              id: agent.id,
              body: { text, clientKey },
            }),
          );

        const changed = (text: string) =>
          Effect.map(
            edit(owner, "m1", text),
            (answered) =>
              readAnswer(managerChatEditAnswerSchema, HOSTED_HTTP_STATUS.OK, answered).changed,
          );

        const edited = yield* changed("Send the invites Monday.");
        const told = handed();
        const again = yield* changed("Send the invites Monday.");

        assert.deepEqual([edited, again], [true, false]);
        assert.equal(told, before + 1, "the edit opens the Manager a turn");
        assert.equal(handed(), told, "words as they stand tell the Manager nothing");

        const words = JSON.stringify(agentSessions.sent.at(-1)?.message);
        assert.ok(words.includes("edited message m1"), words);
        assert.ok(words.includes("Before:\\nSend the invites Friday."), words);
        assert.ok(words.includes("After:\\nSend the invites Monday."), words);

        const chat = yield* readManagerChatPage(yield* memberDb(owner), agent.id, { limit: 10 });

        assert.deepEqual(
          chat.map((message) => [message.id, message.text, message.editedAt !== null]),
          [
            ["m2", "Will do.", false],
            ["m1", "Send the invites Monday.", true],
          ],
        );
        assert.deepEqual(
          yield* edit(owner, "m2", "Won't do."),
          refusal(HOSTED_HTTP_STATUS.FORBIDDEN, HOSTED_API_ERROR.NOT_PERMITTED),
        );
        assert.deepEqual(
          yield* edit(other, "m1", "Never mind."),
          refusal(HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_API_ERROR.NOT_FOUND),
        );
      }),
  );

  it.effect(
    "a member's edit of their own Manager chat message rewrites its post in Slack, and one with no post there changes nothing in Slack",
    () =>
      Effect.gen(function* () {
        const updates: Readonly<Record<string, string>>[] = [];

        const slack: SlackWebApi = (method, args) => {
          if (method === "chat.update") updates.push(args);

          return Effect.succeed({ ok: true, team_id: "T0001", user_id: "U0OWNER" });
        };

        const agentSessions = fakeAgentSessions();
        const opened = yield* openTask({ agentSessions, slack });
        const { owner, ask } = opened;
        const { agent } = yield* agentStartedOn(opened, agentSessions, { running: false });
        const db = yield* Database;

        yield* db
          .update(agentTable)
          .set({ kind: AGENT_KIND.MANAGER })
          .where(eq(agentTable.id, agent.id));

        const manager = Option.getOrThrow(yield* readAgent(owner, agent.id));
        const { organizationId } = manager;
        yield* linkSlackInstallation({
          organizationId,
          teamId: "T0001",
          teamName: "Team",
          userId: owner,
        });

        const slackSignIn = { organizationId, userId: owner };
        yield* beginIntegrationSignIn(
          slackSignIn,
          firstIntegrationAccount(owner, INTEGRATION_PROVIDER.SLACK),
          `s-${owner}`,
        );
        yield* completeIntegrationSignIn(slackSignIn, INTEGRATION_PROVIDER.SLACK, `s-${owner}`);

        const write = (id: string) =>
          Effect.flatMap(Clock.currentTimeMillis, (now) =>
            Effect.flatMap(memberDb(owner), (db) =>
              writeManagerChatMessage(db, {
                agentId: agent.id,
                id,
                clientKey: randomUUID(),
                authorKind: MANAGER_CHAT_AUTHOR.PERSON,
                authorUserId: owner,
                authorName: "Ada",
                text: "[Picture 1] Send the invites Friday.",
                attachments: [{ name: "Picture 1", mediaType: "image/png", url: "" }],
                inReplyTo: null,
                broadcast: false,
                turnId: null,
                lineId: null,
                now: new Date(now),
              }),
            ),
          );

        yield* write("mirrored");
        yield* write("unmirrored");
        yield* recordSlackChatMessage({
          agentId: agent.id,
          chatId: "mirrored",
          organizationId,
          channelId: "C0001",
          ts: "1700000000.000200",
          direct: false,
          asMember: true,
        });

        const edit = (messageId: string) =>
          ask(
            request(chatMessagePath(messageId), owner, {
              method: "PATCH",
              id: agent.id,
              body: { text: "[Picture 1] Send the invites Monday.", clientKey: randomUUID() },
            }),
          );

        for (const messageId of ["unmirrored", "mirrored"]) {
          assert.equal(
            readAnswer(managerChatEditAnswerSchema, HOSTED_HTTP_STATUS.OK, yield* edit(messageId))
              .changed,
            true,
          );
        }

        assert.deepEqual(
          updates.map(({ channel, ts, text, blocks }) => [
            channel,
            ts,
            text,
            blocks?.includes("(edited)"),
          ]),
          [["C0001", "1700000000.000200", "[Picture 1] Send the invites Monday.", false]],
        );
      }),
  );

  it.effect("an agent's message previews under its sender, and is not found by a stranger", () =>
    Effect.gen(function* () {
      const { owner, other, agent, ask } = yield* messagedAgent(fakeAgentSessions(), undefined);
      const stored = Option.getOrThrow(yield* readAgent(owner, agent.id));
      const messageId = randomUUID();

      yield* Database.use((db) =>
        db.insert(messages).values({
          userId: owner,
          conversationId: stored.conversationId,
          seq: 1_000_001,
          clientId: messageId,
          role: MESSAGE_ROLE.USER,
          parts: [{ type: "text", text: "Opened the pull request." }],
          metadata: { channel: MESSAGE_CHANNEL.AGENT_MESSAGE },
          placedAt: new Date(0),
          sender: MESSAGE_SENDER.AGENT,
          senderName: "Worker",
          senderAgentId: agent.id,
        }),
      );

      const previewed = (bearer: string) => {
        const asked = request(`/api/agents/{id}/messages/${messageId}/preview`, bearer, {
          id: agent.id,
        });

        const headers = new Headers(asked.headers);
        headers.set(CLIENT_HEADER.CLIENT, `${CLIENT_PLATFORM.DESKTOP}/0.30.0`);
        headers.set(CLIENT_HEADER.API_VERSION, String(HOSTED_API_VERSION));

        return ask(new Request(asked, { headers }));
      };

      const { preview } = readAnswer(
        messagePreviewAnswerSchema,
        HOSTED_HTTP_STATUS.OK,
        yield* previewed(owner),
      );

      expect(preview).toMatchObject({
        authorAgentId: agent.id,
        authorName: "Worker",
        text: "Opened the pull request.",
      });

      const notFound = refusal(HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_API_ERROR.NOT_FOUND);

      expect(yield* previewed(other)).toEqual(notFound);
    }),
  );
});
