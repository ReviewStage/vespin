import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { actingAgentOf, forkUnder } from "@repo/database/models/agent-forks";
import { type Agent, createAgent, readVisibleAgent } from "@repo/database/models/agent-store";
import { createAutomation, recordAutomationRun } from "@repo/database/models/automation-store";
import { keepConversationPictures } from "@repo/database/models/conversation-pictures";
import {
  MANAGER_CHAT_OUTCOME,
  readManagerChatMessage,
  readManagerChatMessageByKey,
  readManagerChatPage,
  readRunningTurnCallThread,
  writeManagerChatMessage,
} from "@repo/database/models/manager-chat-messages";
import { readMessageQuote } from "@repo/database/models/message-quotes";
import { recordOrigin } from "@repo/database/models/origins";
import { registerPushDevice } from "@repo/database/models/push-device-store";
import {
  claimSlackThreadChatRoot,
  linkSlackInstallation,
  recordSlackAgentThread,
} from "@repo/database/models/slack-installation-store";
import { storeWriter } from "@repo/database/models/writer";
import { ORIGIN_KIND, ORIGIN_SUBJECT } from "@repo/database/origin-vocabulary";
import { agentTable } from "@repo/database/schemas/agent";
import { attachmentBlobTombstone } from "@repo/database/schemas/attachment-blob-tombstone";
import { inboxMessage } from "@repo/database/schemas/inbox-message";
import { origin, originLink } from "@repo/database/schemas/origin";
import { messages } from "@repo/database/schemas/storage";
import {
  CONVERSATION_RUNTIME,
  MESSAGE_SENDER,
  SLACK_THREAD_ORIGIN,
} from "@repo/database/storage-vocabulary";
import {
  createTask,
  getTestDB,
  joinWorkspace,
  openAgentOnOwnTask,
  openChiefOfStaff,
  openInboxItem,
  openManagerAgent,
  openPrivateManager,
  openPrivateTask,
  openRunningTurn,
  openTaskAgent,
  takeAutomationLine,
  takeChatLine,
  takeRelayedLine,
} from "@repo/database/testing";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import {
  AGENT_ATTACHMENT_TYPE,
  AGENT_BOUNDS,
  AGENT_KIND,
  VOICE_SPEAKER,
} from "@repo/features/agent-wire";
import {
  AUTOMATION_ACTION,
  AUTOMATION_DEFAULT_GUARDS,
  AUTOMATION_FIRING,
  AUTOMATION_TRIGGER,
} from "@repo/features/automation-wire";
import { HOSTED_API_VERSION } from "@repo/features/client-identity";
import { CONVERSATION_MEDIA_TYPE } from "@repo/features/conversation-picture-wire";
import { FEATURE_FLAG } from "@repo/features/feature-flags";
import { inboxAttachmentOf } from "@repo/features/inbox-attachment-link";
import { PUSH_KIND } from "@repo/features/inbox-push-wire";
import { INBOX_ASK, INBOX_OPTION_MEDIA, INBOX_STATUS, openAskOf } from "@repo/features/inbox-wire";
import { MANAGER_CHAT_AUTHOR, MANAGER_CHAT_INTENT } from "@repo/features/manager-chat-live";
import { linkedMessageOf } from "@repo/features/message-preview-wire";
import { PUSH_ENVIRONMENT } from "@repo/features/push-device-wire";
import { RECORDING_MARK_KIND, type RecordingMark } from "@repo/features/recording-wire";
import {
  MESSAGE_AUTHOR,
  MESSAGE_CHANNEL,
  MESSAGE_ROLE,
  sha256Hex,
  type WireBoundaryInput,
  type WireRecord,
} from "@repo/wire";
import { sentLineId } from "@repo/wire/host-ids";
import { m4aBytes, mp4Bytes, mp4Padded, pngBytes, webmBytes } from "@repo/wire/testing";
import { and, eq, sql } from "drizzle-orm";
import { DateTime, Effect, Layer, Option } from "effect";
import { expect } from "vitest";
import { ACTION_RESULT_STATUS, unparsedWire } from "../../core.js";
import { agentInboxItemOfKey, memberAgentInboxItems } from "../../inbox/inbox-store.js";
import { AGENT_WAIT_OUTCOME, runWaitForAgent } from "../../member-mcp/wait.js";
import { modelCatalogOf } from "../../providers/model-catalog.js";
import { SlackBot, type SlackWebApi, slackBotOver } from "../../slack/slack-bot.js";
import {
  BLOB_STORE_FAILURE,
  BLOB_STORE_OPERATION,
  BlobStore,
  BlobStoreFailure,
} from "../../storage/blob-store.js";
import { fakeAgentSessions } from "../../testing/agents-app-support.js";
import { recordingApnsSender } from "../../testing/apns-fake.js";
import { type MemoryBlobStore, memoryBlobStore } from "../../testing/blob-store-fake.js";
import { openGithubUser } from "../../testing/github-app-fake.js";
import { posthogConfigured, posthogServing } from "../../testing/posthog-flags.js";
import { sandboxWith } from "../../testing/sandbox-files.js";
import { slackFileTransferFake } from "../../testing/slack-file-transfer-fake.js";
import { AGENT_CALLER, type AgentCall } from "../agent-tools.js";
import { keptHandedImages } from "../attached-files.js";
import { REPOSITORY_SANDBOX_CONTRACT } from "../repository-sandbox-contract.js";
import { FORWARD_REFUSAL } from "./forwarded-messages.js";
import type { InboxSandboxDoor } from "./inbox-image.js";
import { spokenLineChat } from "./manager-chat-line.js";
import { runEditChat } from "./manager-chat-tools.js";
import { runSendToUser, sentToUser } from "./send-to-user-tool.js";
import { CODER_TOOL_SET } from "./tool-set.js";

const SCREENSHOT_PATH = "shots/form.png";

const NEW_QUIET = { thread: "new", intent: MANAGER_CHAT_INTENT.QUIET } as const;

const NO_SLACK = slackBotOver(() => Effect.die("Slack was called"));

const sandboxWithScreenshot = sandboxWith({ [SCREENSHOT_PATH]: pngBytes(4, 3) });

const selfUploadingSandbox =
  (store: MemoryBlobStore, bytes = pngBytes(4, 3)): InboxSandboxDoor =>
  async () => ({
    ...(await sandboxWithScreenshot()),
    selfUpload: {
      probe: (_path, headBytes) =>
        Promise.resolve({ size: bytes.byteLength, head: bytes.subarray(0, headBytes) }),
      upload: (_path, upload) =>
        Promise.resolve(
          store.acceptUpload(upload.url, upload.headers["x-content-type"] ?? "", bytes),
        ),
      uploadPhoneCopy: () => Promise.resolve(false),
    },
  });

const burningSandbox =
  (
    store: MemoryBlobStore,
    burned: Uint8Array,
    onMarks: (marks: readonly RecordingMark[]) => void = () => undefined,
  ): InboxSandboxDoor =>
  () => {
    const land = (upload: { readonly url: string }) => {
      store.acceptUpload(upload.url, CONVERSATION_MEDIA_TYPE.MP4, burned);

      return Promise.resolve(true);
    };

    return Promise.resolve({
      checkout: REPOSITORY_SANDBOX_CONTRACT.PATH.CHECKOUT,
      readFile: () => Promise.resolve(null),
      writeFile: ({ name }) => Promise.resolve(`/attachments/${name}`),
      selfUpload: {
        probe: () => Promise.resolve(null),
        upload: () => Promise.resolve(),
        uploadPhoneCopy: () => Promise.resolve(false),
        uploadBurnedVideo: (_path, marks, upload) => {
          onMarks(marks);

          return land(upload);
        },
        uploadBurnedComparisonVideo: (_options, upload) => land(upload),
      },
    });
  };

const sandboxHolding =
  (bytes: Uint8Array): InboxSandboxDoor =>
  async () => ({
    ...(await sandboxWithScreenshot()),
    readFile: () =>
      Promise.resolve(
        new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(bytes);
            controller.close();
          },
        }),
      ),
  });

const unlandedSandbox =
  (whole: Uint8Array, read: Uint8Array): InboxSandboxDoor =>
  async () => ({
    ...(await sandboxHolding(read)()),
    selfUpload: {
      probe: (_path, headBytes) =>
        Promise.resolve({ size: whole.byteLength, head: whole.subarray(0, headBytes) }),
      upload: () => Promise.resolve(),
      uploadPhoneCopy: () => Promise.resolve(false),
    },
  });

const copyRefused = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const store = yield* BlobStore;

    return yield* Effect.provideService(effect, BlobStore, {
      ...store,
      copy: (from, to) =>
        Effect.fail(
          new BlobStoreFailure({
            operation: BLOB_STORE_OPERATION.COPY,
            reason: BLOB_STORE_FAILURE.REQUEST,
            pathnames: [from, to],
          }),
        ),
    });
  });

const openManager = Effect.flatMap(openGithubUser(), (userId) => openManagerAgent(userId));

const callOf = (caller: Agent, clientKey: string): AgentCall => {
  const agentSessions = fakeAgentSessions().agentSessions("deployment");

  return {
    caller: { kind: AGENT_CALLER.AGENT, agent: caller },
    agentSessions,
    agentSessionsAs: () => agentSessions,
    writer: storeWriter({ tools: CODER_TOOL_SET }),
    clientKey,
  };
};

const WITH_SCREENSHOT = `The form now reads well.\n\n![The form](${SCREENSHOT_PATH})`;

const MIRRORED_ROOT = "r0r0r0r0";

const SLACK_UPLOAD_URL = "https://files.slack.test/upload";

const mirroredSlackThread = (manager: Agent) =>
  Effect.gen(function* () {
    const thread = { channelId: "C0001", threadTs: "1700000000.000100" } as const;
    const completed: Readonly<Record<string, string>>[] = [];
    const names: string[] = [];
    const sent: Uint8Array[] = [];

    const api: SlackWebApi = (method, args) => {
      switch (method) {
        case "auth.test":
          return Effect.succeed({ ok: true, team_id: "T0001", team: "Team", user_id: "UBOT" });
        case "files.getUploadURLExternal":
          if (args.filename !== undefined) names.push(args.filename);

          return Effect.succeed({ ok: true, upload_url: SLACK_UPLOAD_URL, file_id: "F0001" });
        case "files.completeUploadExternal":
          completed.push(args);

          return Effect.succeed({ ok: true, files: [{ id: "F0001" }] });
        case "files.info":
          return Effect.succeed({
            ok: true,
            file: { shares: { public: { C0001: [{ ts: "1700000000.000200" }] } } },
          });
        default:
          return Effect.succeed({ ok: true, channel: "C0001", ts: "1700000000.000201" });
      }
    };

    const transfer = slackFileTransferFake({}, (url, body) =>
      Effect.promise(async () => {
        const bytes = new Uint8Array(await new Response(body.stream).arrayBuffer());

        if (url === SLACK_UPLOAD_URL) sent.push(bytes);
      }),
    );

    yield* linkSlackInstallation({
      organizationId: manager.organizationId,
      teamId: "T0001",
      teamName: "Team",
      teamUrl: "https://team.slack.com/",
      userId: manager.userId,
    });
    yield* recordSlackAgentThread({
      organizationId: manager.organizationId,
      ...thread,
      agentId: manager.id,
      userId: manager.userId,
      origin: SLACK_THREAD_ORIGIN.START,
    });

    const root = yield* writeManagerChatMessage(yield* memberDb(manager.userId), {
      agentId: manager.id,
      id: MIRRORED_ROOT,
      clientKey: randomUUID(),
      authorKind: MANAGER_CHAT_AUTHOR.PERSON,
      authorUserId: manager.userId,
      authorName: "Ada Lovelace",
      text: "How does the form look?",
      attachments: [],
      inReplyTo: null,
      broadcast: false,
      turnId: null,
      lineId: null,
      now: new Date("2026-12-10T12:00:00Z"),
    });

    assert.equal(root.status, MANAGER_CHAT_OUTCOME.DONE);
    yield* claimSlackThreadChatRoot({
      organizationId: manager.organizationId,
      ...thread,
      agentId: manager.id,
      root: MIRRORED_ROOT,
    });

    return { bot: slackBotOver(api, transfer), completed, names, sent };
  });

const workerOf = (manager: Agent) =>
  Effect.gen(function* () {
    const { id: taskId } = yield* createTask(manager.userId, {
      organizationId: manager.organizationId,
      name: "Invite flow",
    });

    return yield* startedOn(manager.userId, taskId);
  });

const startedOn = (userId: string, taskId: string) =>
  Effect.gen(function* () {
    const started = yield* createAgent(userId, {
      taskId,
      idempotencyKey: randomUUID(),
      model: "anthropic/claude-opus-5.5",
      effort: "high",
      descriptionSnapshot: null,
      prompt: "Fix the invite flow.",
      repository: null,
      runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
      kind: AGENT_KIND.CODER,
    });

    return Option.getOrThrow(started).agent;
  });

const KEPT_MARKS: readonly RecordingMark[] = [
  { kind: RECORDING_MARK_KIND.CHAPTER, timeMs: 0, text: "Invite" },
  { kind: RECORDING_MARK_KIND.STEP, timeMs: 800, text: "Send the invite" },
];

const BURNED = mp4Bytes(20, 14);

const keptRecording = (worker: Agent, bytes: Uint8Array, marks: readonly RecordingMark[]) =>
  Effect.gen(function* () {
    const blobKey = `kept/${randomUUID()}.webm`;
    blobs.objects.set(blobKey, { bytes, contentType: CONVERSATION_MEDIA_TYPE.WEBM, etag: '"1"' });

    const kept = yield* keepConversationPictures(
      { userId: worker.userId, conversationId: worker.conversationId },
      [
        {
          stored: { id: randomUUID(), blobKey, byteCount: bytes.byteLength },
          sha256: sha256Hex(bytes),
          contentType: CONVERSATION_MEDIA_TYPE.WEBM,
          width: 16,
          height: 12,
          marks,
        },
      ],
    );

    return Option.getOrThrow(kept)[0]?.id ?? "";
  });

const shownBy = (worker: Agent, pictures: readonly WireRecord[]) =>
  Effect.gen(function* () {
    const db = yield* Database;
    yield* db.insert(messages).values({
      id: randomUUID(),
      userId: worker.userId,
      conversationId: worker.conversationId,
      seq: 1,
      clientId: randomUUID(),
      placedAt: yield* DateTime.nowAsDate,
      role: "assistant",
      parts: [
        {
          type: `tool-${AGENT_TOOL.SHOW_MEDIA}`,
          toolCallId: `call-${randomUUID()}`,
          state: "output-available",
          input: { images: [] },
          output: { status: ACTION_RESULT_STATUS.ACCEPTED, pictures },
        },
      ],
    });
  });

const blobs = memoryBlobStore();

const pictureShownBy = (worker: Agent) =>
  Effect.gen(function* () {
    const bytes = pngBytes(4, 3);
    const blobKey = `kept/${randomUUID()}.png`;
    blobs.objects.set(blobKey, { bytes, contentType: CONVERSATION_MEDIA_TYPE.PNG, etag: '"1"' });

    const kept = yield* keepConversationPictures(
      { userId: worker.userId, conversationId: worker.conversationId },
      [
        {
          stored: { id: randomUUID(), blobKey, byteCount: bytes.byteLength },
          sha256: sha256Hex(bytes),
          contentType: CONVERSATION_MEDIA_TYPE.PNG,
          width: 4,
          height: 3,
        },
      ],
    );

    const id = Option.getOrThrow(kept)[0]?.id ?? "";
    yield* shownBy(worker, [{ id }]);

    return id;
  });

it.layer(Layer.merge(getTestDB(), blobs.layer))("chat_send's pictures", (it) => {
  it.effect("a picture keeps its caption and the place in the words it was written at", () =>
    Effect.gen(function* () {
      const manager = yield* openManager;

      const posted = yield* runSendToUser(
        callOf(manager, randomUUID()),
        unparsedWire({
          ...NEW_QUIET,
          text: `Before.\n\n![The form](${SCREENSHOT_PATH} "After: \\"merge\\" filters")\n\nAfter.`,
        }),
        sandboxWithScreenshot,
      ).pipe(Effect.provideService(SlackBot, NO_SLACK));

      assert.equal(posted.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(posted));

      const [line] = yield* readManagerChatPage(yield* memberDb(manager.userId), manager.id, {
        limit: 10,
      });

      assert.equal(line?.text, "Before.\n\n\n\nAfter.");

      assert.deepEqual(
        line?.attachments.map((file) => ("id" in file ? [file.caption, file.at] : undefined)),
        [['After: "merge" filters', 9]],
      );
    }),
  );

  it.effect("a picture in a reply on a Slack-mirrored thread is shared in that Slack thread", () =>
    Effect.gen(function* () {
      const manager = yield* openManager;
      const slack = yield* mirroredSlackThread(manager);

      const posted = yield* runSendToUser(
        callOf(manager, randomUUID()),
        unparsedWire({ ...NEW_QUIET, text: WITH_SCREENSHOT, thread: MIRRORED_ROOT }),
        sandboxWithScreenshot,
      ).pipe(Effect.provideService(SlackBot, slack.bot));

      assert.equal(posted.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(posted));
      assert.deepEqual(
        slack.completed.map((args) => JSON.parse(args.files ?? "[]")),
        [[{ id: "F0001", title: "The form" }]],
      );
    }),
  );

  it.effect(
    "a worker's kept recording in a reply on a Slack-mirrored thread is shared as its burned MP4",
    () =>
      Effect.gen(function* () {
        const manager = yield* openManager;
        const worker = yield* workerOf(manager);
        const id = yield* keptRecording(worker, webmBytes(16, 12), KEPT_MARKS);
        yield* shownBy(worker, [{ id }]);
        const slack = yield* mirroredSlackThread(manager);
        const burns: (readonly RecordingMark[])[] = [];

        const sandbox = burningSandbox(blobs, BURNED, (marks) => burns.push(marks));

        const posted = yield* runSendToUser(
          callOf(manager, randomUUID()),
          unparsedWire({
            ...NEW_QUIET,
            text: `The invite flow.\n\n![The flow](${id})`,
            thread: MIRRORED_ROOT,
          }),
          sandbox,
        ).pipe(Effect.provideService(SlackBot, slack.bot));

        expect(posted.status).toBe(ACTION_RESULT_STATUS.ACCEPTED);
        expect(burns).toEqual([KEPT_MARKS]);
        expect(slack.names).toEqual(["picture-1.mp4"]);
        expect(slack.sent).toEqual([BURNED]);
      }),
  );

  it.effect(
    "a Chief of Staff's Slack-mirrored reply shares no picture or recording a private Manager's side showed",
    () =>
      Effect.gen(function* () {
        const { userId, organizationId } = yield* openManager;
        const chief = yield* openChiefOfStaff(userId, organizationId);
        const manager = yield* openPrivateManager(userId, organizationId);
        const task = yield* openPrivateTask(userId, organizationId, manager.id, "Raise");
        const worker = yield* startedOn(userId, task.id);
        const flow = yield* keptRecording(worker, webmBytes(16, 12), KEPT_MARKS);
        yield* shownBy(worker, [{ id: flow }]);
        const own = yield* pictureShownBy(manager);
        const open = yield* pictureShownBy(yield* workerOf(chief));
        const slack = yield* mirroredSlackThread(chief);

        const posted = yield* runSendToUser(
          callOf(chief, randomUUID()),
          unparsedWire({
            ...NEW_QUIET,
            text: `All three.\n\n![Flow](${flow})\n\n![Own](${own})\n\n![Open](${open})`,
            thread: MIRRORED_ROOT,
          }),
          sandboxWithScreenshot,
        ).pipe(Effect.provideService(SlackBot, slack.bot));

        expect(posted.status, JSON.stringify(posted)).toBe(ACTION_RESULT_STATUS.ACCEPTED);
        expect(slack.names).toEqual(["picture-1.png"]);
        expect(slack.sent).toEqual([pngBytes(4, 3)]);
      }),
  );

  it.effect(
    "two kept recordings each shown as the other's comparison are both shared side by side",
    () =>
      Effect.gen(function* () {
        const manager = yield* openManager;
        const worker = yield* workerOf(manager);
        const one = yield* keptRecording(worker, webmBytes(16, 12), KEPT_MARKS);
        const other = yield* keptRecording(worker, webmBytes(24, 12), KEPT_MARKS);
        yield* shownBy(worker, [
          { id: one, comparison: { beforeId: other } },
          { id: other, comparison: { beforeId: one } },
        ]);
        const slack = yield* mirroredSlackThread(manager);

        const sandbox = burningSandbox(blobs, BURNED);

        const posted = yield* runSendToUser(
          callOf(manager, randomUUID()),
          unparsedWire({
            ...NEW_QUIET,
            text: `Both flows.\n\n![One](${one})\n\n![Other](${other})`,
            thread: MIRRORED_ROOT,
          }),
          sandbox,
        ).pipe(Effect.provideService(SlackBot, slack.bot));

        expect(posted.status).toBe(ACTION_RESULT_STATUS.ACCEPTED);
        expect(slack.names).toEqual(["picture-1.mp4", "picture-2.mp4"]);
        expect(slack.sent).toEqual([BURNED, BURNED]);
      }),
  );

  it.effect(
    "a picture the sandbox uploaded is kept in the chat as the one object it uploaded",
    () =>
      Effect.gen(function* () {
        const store = memoryBlobStore();
        const manager = yield* openManager;

        const posted = yield* runSendToUser(
          callOf(manager, randomUUID()),
          unparsedWire({ ...NEW_QUIET, text: WITH_SCREENSHOT }),
          selfUploadingSandbox(store),
        ).pipe(Effect.provideService(SlackBot, NO_SLACK), Effect.provide(store.layer));

        assert.equal(posted.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(posted));
        assert.equal(store.objects.size, 1);
      }),
  );

  it.effect("a sound clip of tens of MB is kept in the chat", () =>
    Effect.gen(function* () {
      const store = memoryBlobStore();
      const manager = yield* openManager;

      const posted = yield* runSendToUser(
        callOf(manager, randomUUID()),
        unparsedWire({ ...NEW_QUIET, text: WITH_SCREENSHOT }),
        selfUploadingSandbox(store, mp4Padded(m4aBytes(), 10_000_000)),
      ).pipe(Effect.provideService(SlackBot, NO_SLACK), Effect.provide(store.layer));

      assert.equal(posted.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(posted));

      const chat = yield* readManagerChatPage(yield* memberDb(manager.userId), manager.id, {
        limit: 10,
      });

      assert.deepEqual(
        chat.map((line) => line.attachments.length),
        [1],
      );
    }),
  );

  it.effect(
    "a clip whose own upload never lands is refused, never kept from the sandbox's cut-short read",
    () =>
      Effect.gen(function* () {
        const manager = yield* openManager;
        const clip = mp4Padded(m4aBytes(), 10_000_000);

        const posted = yield* runSendToUser(
          callOf(manager, randomUUID()),
          unparsedWire({ ...NEW_QUIET, text: WITH_SCREENSHOT }),
          unlandedSandbox(clip, clip.subarray(0, 1_000_000)),
        ).pipe(Effect.provideService(SlackBot, NO_SLACK));

        expect(posted).toEqual({
          status: ACTION_RESULT_STATUS.REJECTED,
          reason: `Not sent: a picture names a file that could not be read from your sandbox: ${SCREENSHOT_PATH}`,
        });
        expect(
          yield* readManagerChatPage(yield* memberDb(manager.userId), manager.id, { limit: 10 }),
        ).toEqual([]);
      }),
  );

  it.effect(
    "a retry of a sent message answers that message, though its picture has since left the sandbox",
    () =>
      Effect.gen(function* () {
        const manager = yield* openManager;
        const call = callOf(manager, randomUUID());

        const emptied: InboxSandboxDoor = () =>
          Promise.resolve({
            checkout: REPOSITORY_SANDBOX_CONTRACT.PATH.CHECKOUT,
            readFile: () => Promise.resolve(null),
            writeFile: ({ name }) => Promise.resolve(`/attachments/${name}`),
          });

        const first = yield* runSendToUser(
          call,
          unparsedWire({ ...NEW_QUIET, text: WITH_SCREENSHOT }),
          sandboxWithScreenshot,
        ).pipe(Effect.provideService(SlackBot, NO_SLACK));

        const retry = yield* runSendToUser(
          call,
          unparsedWire({ ...NEW_QUIET, text: WITH_SCREENSHOT }),
          emptied,
        ).pipe(Effect.provideService(SlackBot, NO_SLACK));

        expect(retry, JSON.stringify(retry)).toMatchObject({
          status: ACTION_RESULT_STATUS.ACCEPTED,
          message_id: first.message_id,
        });
      }),
  );

  it.effect(
    "pictures that name nothing it may read are refused, each named, and write no chat line",
    () =>
      Effect.gen(function* () {
        const manager = yield* openManager;

        const posted = yield* runSendToUser(
          callOf(manager, randomUUID()),
          unparsedWire({
            ...NEW_QUIET,
            text: `The form.\n\n![Before](1a2b3c4d)\n\n![After](5e6f7a8b)`,
          }),
          sandboxWithScreenshot,
        ).pipe(Effect.provideService(SlackBot, NO_SLACK));

        expect(posted.status, JSON.stringify(posted)).toBe(ACTION_RESULT_STATUS.REJECTED);
        expect(String(posted.reason)).toContain("1a2b3c4d");
        expect(String(posted.reason)).toContain("5e6f7a8b");
        expect(
          yield* readManagerChatPage(yield* memberDb(manager.userId), manager.id, { limit: 10 }),
        ).toEqual([]);
      }),
  );

  it.effect(
    "a picture on a server without file storage is refused with no retry offered, and the words alone still send",
    () =>
      Effect.gen(function* () {
        const manager = yield* openManager;

        const send = (text: string) =>
          sentWith(manager, text).pipe(Effect.provideService(BlobStore, BlobStore.defaultValue()));

        expect(yield* send(WITH_SCREENSHOT)).toEqual({
          status: ACTION_RESULT_STATUS.REJECTED,
          reason:
            "Not sent: file storage is not configured on this server, so no message can carry a picture, a recording, or a sound clip. Do not retry with one; send the words as plain text.",
        });
        expect(yield* send("The form now reads well.")).toMatchObject({
          status: ACTION_RESULT_STATUS.ACCEPTED,
        });
      }),
  );

  it.effect(
    "a sound clip whose retyping copy fails is refused for a retry, writes no chat line, and leaves its upload to be purged",
    () =>
      Effect.gen(function* () {
        const store = memoryBlobStore();
        const manager = yield* openManager;

        const posted = yield* runSendToUser(
          callOf(manager, randomUUID()),
          unparsedWire({ ...NEW_QUIET, text: WITH_SCREENSHOT }),
          selfUploadingSandbox(store, m4aBytes()),
        ).pipe(Effect.provideService(SlackBot, NO_SLACK), copyRefused, Effect.provide(store.layer));

        expect(posted).toEqual({
          status: ACTION_RESULT_STATUS.REJECTED,
          reason: "Not sent: the message could not be kept just now. The call may be made again.",
        });

        const chat = yield* readManagerChatPage(yield* memberDb(manager.userId), manager.id, {
          limit: 10,
        });

        assert.deepEqual(chat, []);
        const uploaded = store.presigned.map((each) => each.pathname);

        const tombstones = yield* Effect.flatMap(Database, (db) =>
          db.select({ key: attachmentBlobTombstone.key }).from(attachmentBlobTombstone),
        );

        assert.ok(uploaded.length > 0);
        assert.ok(
          uploaded.every((key) => tombstones.some((each) => each.key === key)),
          "every key the sandbox uploaded to is tombstoned",
        );
      }),
  );
});

const person = (userId: string) => `[@Someone](https://vespin.dev/acme/person/${userId})`;

const addressed = (manager: Agent, fields: Record<string, WireBoundaryInput>) =>
  fields.ask === undefined && (fields.intent ?? NEW_QUIET.intent) === MANAGER_CHAT_INTENT.QUIET
    ? fields
    : { to: person(manager.userId), ...fields };

const asked = (manager: Agent, fields: Record<string, WireBoundaryInput>) =>
  runSendToUser(
    callOf(manager, randomUUID()),
    unparsedWire({ ...NEW_QUIET, ...addressed(manager, fields) }),
    sandboxWithScreenshot,
  ).pipe(Effect.provideService(SlackBot, NO_SLACK));

const QUEUE_ASK = {
  type: INBOX_ASK.DECIDE,
  options: [{ label: "Postgres outbox" }, { label: "Redis" }],
} as const;

const REGION_ASK = {
  type: INBOX_ASK.DECIDE,
  options: [{ label: "us-east" }, { label: "eu-west" }],
} as const;

const handedPicture = (manager: Agent, name: string, bytes = pngBytes(4, 3)) =>
  Effect.gen(function* () {
    const [handed] = yield* keptHandedImages(
      { userId: manager.userId, conversationId: manager.conversationId },
      [
        {
          name,
          mediaType: AGENT_ATTACHMENT_TYPE.PNG,
          data: Buffer.from(bytes).toString("base64"),
        },
      ],
    );

    const kept = handed?.kept;

    if (kept === undefined || !("id" in kept)) return yield* Effect.die("the picture was not kept");

    return kept.id;
  });

const sentWith = (
  manager: Agent,
  text: string,
  sandbox: InboxSandboxDoor = sandboxWithScreenshot,
) =>
  runSendToUser(callOf(manager, randomUUID()), unparsedWire({ ...NEW_QUIET, text }), sandbox).pipe(
    Effect.provideService(SlackBot, NO_SLACK),
  );

const shownPicture = (manager: Agent) => Effect.flatMap(workerOf(manager), pictureShownBy);

it.layer(Layer.merge(getTestDB(), blobs.layer))("chat_send's embeds that do not resolve", (it) => {
  it.effect(
    "a picture named by a cut-short id is refused with the full id's form, and the full id embeds it",
    () =>
      Effect.gen(function* () {
        const manager = yield* openManager;
        const id = yield* shownPicture(manager);
        const prefix = id.slice(0, 8);

        const short = yield* sentWith(manager, `Home.\n\n![Home, dark](${prefix} "Home, dark")`);

        expect(short.status).toBe(ACTION_RESULT_STATUS.REJECTED);
        expect(short.reason).toBe(
          `Not sent: a picture names an id cut short; write a picture's whole id, 36 characters such as 0b9f6c1e-3d2a-4c5b-8e7f-a1b2c3d4e5f6, as ${AGENT_TOOL.SHOW_MEDIA} answered it, never a prefix of it: ${prefix}`,
        );
        expect(
          yield* readManagerChatPage(yield* memberDb(manager.userId), manager.id, { limit: 10 }),
        ).toEqual([]);

        const whole = yield* sentWith(manager, `Home.\n\n![Home, dark](${id} "Home, dark")`);

        expect(whole.status).toBe(ACTION_RESULT_STATUS.ACCEPTED);

        const [line] = yield* readManagerChatPage(yield* memberDb(manager.userId), manager.id, {
          limit: 10,
        });

        expect(line?.text).toBe("Home.");
        expect(line?.attachments.map((file) => file.mediaType)).toEqual([
          CONVERSATION_MEDIA_TYPE.PNG,
        ]);
      }),
  );

  it.effect("a sandbox picture whose name looks like a cut-short id is still drawn", () =>
    Effect.gen(function* () {
      const manager = yield* openManager;

      const sent = yield* sentWith(
        manager,
        "Home.\n\n![Home](deadbeef12)",
        sandboxHolding(pngBytes(4, 3)),
      );

      expect(sent.status).toBe(ACTION_RESULT_STATUS.ACCEPTED);

      const [line] = yield* readManagerChatPage(yield* memberDb(manager.userId), manager.id, {
        limit: 10,
      });

      expect(line?.attachments.length).toBe(1);
    }),
  );

  it.effect("a picture named by an id no one showed is refused and writes no chat line", () =>
    Effect.gen(function* () {
      const manager = yield* openManager;
      const unknown = randomUUID();

      const sent = yield* sentWith(manager, `Home.\n\n![Home](${unknown})`);

      expect(sent.status).toBe(ACTION_RESULT_STATUS.REJECTED);
      expect(String(sent.reason)).toMatch(/^Not sent: a picture names no picture you may read: /u);
      expect(String(sent.reason)).toContain(unknown);
      expect(
        yield* readManagerChatPage(yield* memberDb(manager.userId), manager.id, { limit: 10 }),
      ).toEqual([]);
    }),
  );

  it.effect("a picture too large for a message is refused and writes no chat line", () =>
    Effect.gen(function* () {
      const manager = yield* openManager;
      const screenshot = new Uint8Array(3_500_000);
      screenshot.set(pngBytes(4, 3));
      const large = yield* handedPicture(manager, "screen.png", screenshot);

      const sent = yield* sentWith(manager, `Home.\n\n![Home](${large})`);

      expect(sent.status).toBe(ACTION_RESULT_STATUS.REJECTED);
      expect(String(sent.reason)).toMatch(
        /^Not sent: a picture names a picture by id larger than /u,
      );
      expect(String(sent.reason)).toContain(large);
      expect(
        yield* readManagerChatPage(yield* memberDb(manager.userId), manager.id, { limit: 10 }),
      ).toEqual([]);
    }),
  );

  it.effect(
    "a sandbox file that is no picture, or a PDF a chat message does not draw, is refused",
    () =>
      Effect.gen(function* () {
        const manager = yield* openManager;

        const notes = yield* sentWith(
          manager,
          WITH_SCREENSHOT,
          sandboxHolding(new TextEncoder().encode("plain notes")),
        );

        expect(notes.status).toBe(ACTION_RESULT_STATUS.REJECTED);
        expect(String(notes.reason)).toMatch(
          /^Not sent: a picture names a file that is not a PNG, JPEG, or WebP image.*: shots\/form\.png$/u,
        );

        const pdf = yield* sentWith(
          manager,
          WITH_SCREENSHOT,
          sandboxHolding(new TextEncoder().encode("%PDF-1.7\n%plan")),
        );

        expect(pdf.status).toBe(ACTION_RESULT_STATUS.REJECTED);
        expect(pdf.reason).toBe(
          `Not sent: a picture names a PDF, which a chat message does not draw; draw a picture of it instead: ${SCREENSHOT_PATH}`,
        );
        expect(
          yield* readManagerChatPage(yield* memberDb(manager.userId), manager.id, { limit: 10 }),
        ).toEqual([]);
      }),
  );

  it.effect(
    "a picture at an address of Vespin's own that names no stored file is refused, and one on another site is left as written",
    () =>
      Effect.gen(function* () {
        const manager = yield* openManager;
        const ours = `https://vespin.dev/acme/agent/${manager.id}`;

        const sent = yield* sentWith(manager, `Home.\n\n![Home](${ours})`);

        expect(sent.status).toBe(ACTION_RESULT_STATUS.REJECTED);
        expect(String(sent.reason)).toMatch(
          /^Not sent: a picture names a Vespin address that is no picture you may embed; /u,
        );
        expect(String(sent.reason)).toContain(ours);

        const theirs = yield* sentWith(manager, "Home.\n\n![Home](https://example.com/home.png)");

        expect(theirs.status).toBe(ACTION_RESULT_STATUS.ACCEPTED);

        const [line] = yield* readManagerChatPage(yield* memberDb(manager.userId), manager.id, {
          limit: 10,
        });

        expect(line?.text).toBe("Home.\n\n![Home](https://example.com/home.png)");
      }),
  );

  it.effect("each embed that does not resolve is named with why, and none is posted", () =>
    Effect.gen(function* () {
      const manager = yield* openManager;
      const id = yield* shownPicture(manager);
      const unknown = randomUUID();

      const sent = yield* sentWith(
        manager,
        [
          `![Home](${id})`,
          `![Home, dark](${id.slice(0, 8)} "Home, dark")`,
          `![Shot](${SCREENSHOT_PATH})`,
          "![Missing](shots/missing.png)",
          `![Gone](${unknown})`,
        ].join("\n\n"),
      );

      expect(sent.status).toBe(ACTION_RESULT_STATUS.REJECTED);
      expect(String(sent.reason).split("\n")).toEqual([
        "Not sent: 3 of the message's pictures do not resolve; fix each and call again:",
        `- a picture names an id cut short; write a picture's whole id, 36 characters such as 0b9f6c1e-3d2a-4c5b-8e7f-a1b2c3d4e5f6, as ${AGENT_TOOL.SHOW_MEDIA} answered it, never a prefix of it: ${id.slice(0, 8)}`,
        "- a picture names no file in your sandbox: shots/missing.png",
        expect.stringMatching(
          new RegExp(`^- a picture names no picture you may read: .*: ${unknown}$`, "u"),
        ),
      ]);
      expect(
        yield* readManagerChatPage(yield* memberDb(manager.userId), manager.id, { limit: 10 }),
      ).toEqual([]);
    }),
  );

  it.effect(
    "an embed whose caption holds an unescaped double quote is refused, naming it, and none is posted",
    () =>
      Effect.gen(function* () {
        const manager = yield* openManager;
        const id = yield* shownPicture(manager);
        const broken = `![](${id} "Before (main): typing "merge", the list stays")`;

        const sent = yield* sentWith(
          manager,
          [`![](${id} "After: typing \\"merge\\" filters")`, broken].join("\n\n"),
        );

        expect(sent.status).toBe(ACTION_RESULT_STATUS.REJECTED);
        expect(String(sent.reason)).toMatch(/^Not sent: a picture embed does not close, /u);
        expect(String(sent.reason)).toContain(String.raw`as \" or use single quotes`);
        expect(String(sent.reason).endsWith(`: ${broken}`)).toBe(true);
        expect(
          yield* readManagerChatPage(yield* memberDb(manager.userId), manager.id, { limit: 10 }),
        ).toEqual([]);
      }),
  );
});

const editedWith = (
  manager: Agent,
  messageId: string,
  text: string,
  sandbox: InboxSandboxDoor = sandboxWithScreenshot,
) =>
  runEditChat(
    callOf(manager, randomUUID()),
    unparsedWire({ message_id: messageId, text }),
    sandbox,
  ).pipe(Effect.provideService(SlackBot, NO_SLACK));

it.layer(Layer.merge(getTestDB(), blobs.layer))("chat_edit's embeds", (it) => {
  it.effect(
    "an edit that embeds a picture its message already shows keeps that picture and leaves the embed out of its words",
    () =>
      Effect.gen(function* () {
        const manager = yield* openManager;
        const id = yield* shownPicture(manager);
        const sent = yield* sentWith(manager, `Home.\n\n![Home, dark](${id} "Home, dark")`);

        const edited = yield* editedWith(
          manager,
          String(sent.message_id),
          `Home, fixed.\n\n![Home, dark](${id} "Home, dark")`,
        );

        const [line] = yield* readManagerChatPage(yield* memberDb(manager.userId), manager.id, {
          limit: 10,
        });

        expect({
          status: edited.status,
          text: line?.text,
          pictures: line?.attachments.length,
        }).toEqual({ status: ACTION_RESULT_STATUS.ACCEPTED, text: "Home, fixed.", pictures: 1 });
      }),
  );

  it.effect(
    "an edit that embeds a picture its message does not show is refused, naming the embed",
    () =>
      Effect.gen(function* () {
        const manager = yield* openManager;
        const id = yield* shownPicture(manager);
        const sent = yield* sentWith(manager, `Home.\n\n![Home, dark](${id} "Home, dark")`);

        const edited = yield* editedWith(
          manager,
          String(sent.message_id),
          "Home, fixed.\n\n![Settings](shots/settings.png)",
          sandboxHolding(pngBytes(5, 3)),
        );

        const [line] = yield* readManagerChatPage(yield* memberDb(manager.userId), manager.id, {
          limit: 10,
        });

        expect({
          status: edited.status,
          namesEmbed: String(edited.reason).includes("shots/settings.png"),
          text: line?.text,
        }).toEqual({ status: ACTION_RESULT_STATUS.REJECTED, namesEmbed: true, text: "Home." });
      }),
  );

  it.effect(
    "an edit whose embed caption holds an unescaped double quote is refused, naming it, and its words stay",
    () =>
      Effect.gen(function* () {
        const manager = yield* openManager;
        const id = yield* shownPicture(manager);
        const sent = yield* sentWith(manager, `Home.\n\n![Home, dark](${id} "Home, dark")`);
        const broken = `![Home, dark](${id} "Typing "merge", the list stays")`;

        const edited = yield* editedWith(
          manager,
          String(sent.message_id),
          `Home, fixed.\n\n${broken}`,
        );

        const [line] = yield* readManagerChatPage(yield* memberDb(manager.userId), manager.id, {
          limit: 10,
        });

        expect({
          status: edited.status,
          reason: String(edited.reason),
          text: line?.text,
        }).toEqual({
          status: ACTION_RESULT_STATUS.REJECTED,
          reason: expect.stringMatching(/^Not edited: a picture embed does not close, /u),
          text: "Home.",
        });
        expect(String(edited.reason).endsWith(`: ${broken}`)).toBe(true);
      }),
  );
});

it.layer(Layer.merge(getTestDB(), blobs.layer))("chat_send's notices", (it) => {
  it.effect(
    "an ask and a result reach the member to names, not the Manager's starter, and the ask keeps the origin the turn carried",
    () =>
      Effect.gen(function* () {
        const manager = yield* openManager;
        const requester = yield* openGithubUser();
        yield* joinWorkspace(manager.organizationId, requester);
        const worker = yield* openAgentOnOwnTask(manager.userId, manager.organizationId);
        const chatId = "a1a1a1a1";
        yield* takeChatLine(manager, { member: requester, chatId, turnId: null });

        const originId = yield* recordOrigin({
          source: { kind: ORIGIN_KIND.MEMBER_MESSAGE, managerId: manager.id, chatId },
          requesterUserId: requester,
        });

        const target = { userId: manager.userId, conversationId: manager.conversationId };
        const turnId = yield* openRunningTurn(target, []);
        yield* takeRelayedLine(target, { sender: worker, turnId, origins: [originId] });

        const question = yield* asked(manager, {
          text: "Which queue?",
          to: person(requester),
          ask: QUEUE_ASK,
        });

        const item = Option.getOrThrow(
          yield* agentInboxItemOfKey(
            { userId: manager.userId, agentId: manager.id },
            String(question.message_id),
          ),
        );

        const result = yield* asked(manager, {
          text: "The queue drains again.",
          to: person(requester),
          intent: MANAGER_CHAT_INTENT.RESULT,
        });

        const [row] = yield* Database.use((db) =>
          db
            .select({ notice: agentTable.notice })
            .from(agentTable)
            .where(eq(agentTable.id, manager.id)),
        );

        expect(item.fromMessage?.chatId).toBe(chatId);
        expect([item.waitsOn?.userId, row?.notice?.to]).toEqual([requester, requester]);
        expect(row?.notice?.messageId).toBe(result.message_id);
      }),
  );

  it.effect.each([
    {
      intent: MANAGER_CHAT_INTENT.ANSWER,
      notice: { needsYou: false },
      pushed: PUSH_KIND.RUN_FAILED,
    },
    {
      intent: MANAGER_CHAT_INTENT.RESULT,
      notice: { needsYou: false },
      pushed: PUSH_KIND.RUN_FAILED,
    },
    { intent: MANAGER_CHAT_INTENT.ALERT, notice: { needsYou: true }, pushed: PUSH_KIND.RUN_FAILED },
    { intent: MANAGER_CHAT_INTENT.ASK, ask: QUEUE_ASK, notice: null, pushed: PUSH_KIND.ASK },
    { intent: MANAGER_CHAT_INTENT.QUIET, notice: null, pushed: undefined },
  ])("$intent reaches the member it is for, and only quiet leaves the chat read", (each) => {
    const sender = recordingApnsSender();

    return Effect.gen(function* () {
      const manager = yield* openManager;
      yield* registerPushDevice(yield* memberDb(manager.userId), {
        token: randomUUID().replaceAll("-", "").repeat(2),
        environment: PUSH_ENVIRONMENT.SANDBOX,
        bundleId: "dev.vespin.ios",
        apiVersion: HOSTED_API_VERSION,
      });

      const sent = yield* asked(manager, {
        text: "The **queue** drains again.",
        intent: each.intent,
        ...(each.ask === undefined ? undefined : { ask: each.ask }),
      });

      expect(sent.status, JSON.stringify(sent)).toBe(ACTION_RESULT_STATUS.ACCEPTED);

      const [row] = yield* Database.use((db) =>
        db
          .select({ saidAt: agentTable.saidAt, notice: agentTable.notice })
          .from(agentTable)
          .where(eq(agentTable.id, manager.id)),
      );

      expect(row?.saidAt === null).toBe(each.intent === MANAGER_CHAT_INTENT.QUIET);
      expect(row?.notice ?? null).toEqual(
        each.notice === null
          ? null
          : {
              ...each.notice,
              messageId: sent.message_id,
              to: manager.userId,
              text: "The queue drains again.",
              at: expect.any(Number),
            },
      );
      expect(
        sender.sent.map(({ payload }) => ({ kind: payload.kind, body: payload.aps.alert?.body })),
      ).toEqual(
        each.pushed === undefined ? [] : [{ kind: each.pushed, body: "The queue drains again." }],
      );
    }).pipe(Effect.provide(sender.layer));
  });
});

it.layer(Layer.merge(getTestDB(), blobs.layer))("chat_send's asks", (it) => {
  it.effect(
    "a message keeps the intent it names, and one with an ask is an ask whatever it names",
    () =>
      Effect.gen(function* () {
        const manager = yield* openManager;

        const result = yield* asked(manager, {
          text: "The queue drains again.",
          intent: MANAGER_CHAT_INTENT.RESULT,
        });

        const question = yield* asked(manager, {
          text: "Which queue should we keep?",
          intent: MANAGER_CHAT_INTENT.QUIET,
          ask: QUEUE_ASK,
        });

        const intents = new Map(
          (yield* readManagerChatPage(yield* memberDb(manager.userId), manager.id, {
            limit: 10,
          })).map((line) => [line.id, line.intent]),
        );

        expect([result, question].map((sent) => intents.get(String(sent.message_id)))).toEqual([
          MANAGER_CHAT_INTENT.RESULT,
          MANAGER_CHAT_INTENT.ASK,
        ]);
      }),
  );

  it.effect(
    "an ask draws, in its words and as an option's media, pictures a teammate handed the Manager with message_agent images",
    () =>
      Effect.gen(function* () {
        const manager = yield* openManager;
        const before = yield* handedPicture(manager, "before.png");
        const after = yield* handedPicture(manager, "after.png");

        const posted = yield* asked(manager, {
          text: `Ship the new form?\n\n![The form](${before} "Before")`,
          ask: {
            type: INBOX_ASK.DECIDE,
            options: [
              { label: "Approve", media: [{ path: after, caption: "After" }] },
              { label: "Request changes" },
            ],
          },
        });

        expect(posted.status, JSON.stringify(posted)).toBe(ACTION_RESULT_STATUS.ACCEPTED);

        const [line] = yield* readManagerChatPage(yield* memberDb(manager.userId), manager.id, {
          limit: 10,
        });

        expect(line?.attachments.length).toBe(1);

        const item = Option.getOrThrow(
          yield* agentInboxItemOfKey(
            { userId: manager.userId, agentId: manager.id },
            String(posted.message_id),
          ),
        );

        const ask = openAskOf(item.thread ?? [])?.message.ask;
        const options = ask !== undefined && "options" in ask ? ask.options : [];
        expect(options.map((option) => option.media?.map((media) => media.type))).toEqual([
          [INBOX_OPTION_MEDIA.FILE],
          undefined,
        ]);
      }),
  );

  it.effect(
    "an ask drawing a picture of the Manager's conversation too large for the inbox is refused and writes no chat line",
    () =>
      Effect.gen(function* () {
        const manager = yield* openManager;
        const screenshot = new Uint8Array(3_500_000);
        screenshot.set(pngBytes(4, 3));
        const large = yield* handedPicture(manager, "screen.png", screenshot);

        const posted = yield* asked(manager, {
          text: `Ship the new form?\n\n![The form](${large} "Before")`,
          ask: QUEUE_ASK,
        });

        expect(posted.status, JSON.stringify(posted)).toBe(ACTION_RESULT_STATUS.REJECTED);
        expect(String(posted.reason)).toContain(large);
        expect(String(posted.reason)).not.toContain(
          `${(AGENT_BOUNDS.MAX_IMAGE_BYTES / 1_000_000).toFixed(1)} MB`,
        );
        expect(
          yield* readManagerChatPage(yield* memberDb(manager.userId), manager.id, { limit: 10 }),
        ).toEqual([]);
      }),
  );

  it.effect(
    "an ask naming an earlier ask's picture by its Inbox address, in its words or as an option's media, is refused and writes no chat line",
    () =>
      Effect.gen(function* () {
        const manager = yield* openManager;
        const first = yield* asked(manager, { text: WITH_SCREENSHOT, ask: QUEUE_ASK });
        expect(first.status, JSON.stringify(first)).toBe(ACTION_RESULT_STATUS.ACCEPTED);

        const earlier = Option.getOrThrow(
          yield* agentInboxItemOfKey(
            { userId: manager.userId, agentId: manager.id },
            String(first.message_id),
          ),
        );

        const [, address = ""] =
          /!\[[^\]]*\]\(<?([^\s)>]+)/u.exec(earlier.thread?.[0]?.text ?? "") ?? [];

        expect(inboxAttachmentOf(address)?.itemId).toBe(earlier.id);

        const inWords = yield* asked(manager, {
          text: `Ship the new form?\n\n![The form](${address} "Before")`,
          ask: REGION_ASK,
        });

        expect(inWords.status).toBe(ACTION_RESULT_STATUS.REJECTED);
        expect(inWords.reason).toBe(
          `Not sent: a picture names a Vespin address that is no picture you may embed; embed the picture by its sandbox path or its ${AGENT_TOOL.SHOW_MEDIA} id instead: ${address}`,
        );

        const asMedia = yield* asked(manager, {
          text: "Ship the new form?",
          ask: {
            type: INBOX_ASK.DECIDE,
            options: [
              { label: "Approve", media: [{ url: address, label: "After" }] },
              { label: "Request changes" },
            ],
          },
        });

        expect(asMedia.status).toBe(ACTION_RESULT_STATUS.REJECTED);
        expect(String(asMedia.reason)).toContain(
          `Not posted: an option's media names a Vespin address that is no picture you may embed; embed the picture by its sandbox path or its ${AGENT_TOOL.SHOW_MEDIA} id instead: ${address}`,
        );

        const lines = yield* readManagerChatPage(yield* memberDb(manager.userId), manager.id, {
          limit: 10,
        });

        expect(lines.map((line) => line.id)).toEqual([first.message_id]);
      }),
  );

  it.effect(
    "an ask its inbox would refuse is refused before its sandbox pictures are uploaded",
    () =>
      Effect.gen(function* () {
        const store = memoryBlobStore();
        const manager = yield* openManager;

        const posted = yield* runSendToUser(
          callOf(manager, randomUUID()),
          unparsedWire({
            ...NEW_QUIET,
            to: person(manager.userId),
            text: WITH_SCREENSHOT,
            ask: {
              type: INBOX_ASK.DECIDE,
              options: [{ label: "Ship" }, { label: "Ship" }],
            },
          }),
          selfUploadingSandbox(store),
        ).pipe(Effect.provideService(SlackBot, NO_SLACK), Effect.provide(store.layer));

        expect(posted.status).toBe(ACTION_RESULT_STATUS.REJECTED);
        expect(store.presigned).toEqual([]);
        expect(store.objects.size).toBe(0);
      }),
  );

  it.effect("an option's media named by a cut-short id is refused and writes no chat line", () =>
    Effect.gen(function* () {
      const manager = yield* openManager;
      const prefix = (yield* handedPicture(manager, "after.png")).slice(0, 8);

      const posted = yield* asked(manager, {
        text: "Ship the new form?",
        ask: {
          type: INBOX_ASK.DECIDE,
          options: [
            { label: "Approve", media: [{ path: prefix, caption: "After" }] },
            { label: "Request changes" },
          ],
        },
      });

      expect(posted.status).toBe(ACTION_RESULT_STATUS.REJECTED);
      expect(String(posted.reason)).toMatch(
        new RegExp(`Not posted: an option's media names an id cut short; .*: ${prefix}$`, "u"),
      );
      expect(
        yield* readManagerChatPage(yield* memberDb(manager.userId), manager.id, { limit: 10 }),
      ).toEqual([]);
    }),
  );

  it.effect(
    "an option's media whose sandbox file is named like a picture id is read from the sandbox, and refused for what that file is",
    () =>
      Effect.gen(function* () {
        const manager = yield* openManager;
        const named = randomUUID();

        const postedWith = (door: InboxSandboxDoor) =>
          runSendToUser(
            callOf(manager, randomUUID()),
            unparsedWire({
              ...NEW_QUIET,
              to: person(manager.userId),
              text: "Ship the new form?",
              ask: {
                type: INBOX_ASK.DECIDE,
                options: [
                  { label: "Approve", media: [{ path: named }] },
                  { label: "Request changes" },
                ],
              },
            }),
            door,
          ).pipe(Effect.provideService(SlackBot, NO_SLACK));

        const posted = yield* postedWith(sandboxHolding(pngBytes(4, 3)));
        expect(posted.status, JSON.stringify(posted)).toBe(ACTION_RESULT_STATUS.ACCEPTED);

        const notes = yield* postedWith(sandboxHolding(new TextEncoder().encode("plain notes")));
        expect(notes.status, JSON.stringify(notes)).toBe(ACTION_RESULT_STATUS.REJECTED);
        expect(String(notes.reason)).toContain("is not a PNG, JPEG, or WebP image");
      }),
  );

  it.effect(
    "an ask beside an open one in its thread is refused with that ask's words, and taken once it names that ask as the one it replaces",
    () =>
      Effect.gen(function* () {
        const manager = yield* openManager;
        const poster = { userId: manager.userId, agentId: manager.id };

        const first = yield* asked(manager, {
          text: "Which queue sends the invitation emails?",
          ask: QUEUE_ASK,
        });

        assert.equal(first.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(first));
        const queueKey = String(first.message_id);

        const beside = yield* asked(manager, {
          text: "Which region hosts it?",
          thread: queueKey,
          ask: REGION_ASK,
        });

        assert.equal(beside.status, ACTION_RESULT_STATUS.REJECTED, JSON.stringify(beside));
        assert.match(String(beside.reason), /Which queue sends the invitation emails\?/u);
        assert.match(String(beside.reason), new RegExp(queueKey, "u"));

        const chat = yield* readManagerChatPage(yield* memberDb(manager.userId), manager.id, {
          limit: 10,
        });

        assert.equal(chat.length, 1, "the refused ask wrote no chat line");
        const standing = yield* agentInboxItemOfKey(poster, queueKey);
        assert.equal(Option.getOrThrow(standing).status, INBOX_STATUS.OPEN);

        const waited = yield* runWaitForAgent(
          {
            caller: {
              kind: AGENT_CALLER.MEMBER,
              userId: manager.userId,
              workspaceId: manager.organizationId,
              clientId: randomUUID(),
            },
          },
          { agentId: manager.id },
        ).pipe(Effect.provide(modelCatalogOf([])));

        expect(waited).toMatchObject({
          outcome: AGENT_WAIT_OUTCOME.ASKED,
          asks: [
            {
              threadId: Option.getOrThrow(standing).id,
              askId: openAskOf(Option.getOrThrow(standing).thread ?? [])?.message.id,
            },
          ],
        });

        const folded = yield* asked(manager, {
          text: "Which queue sends the invitation emails, and which region hosts it?",
          thread: queueKey,
          ask: { type: INBOX_ASK.ANSWER },
          replaces: queueKey,
        });

        assert.equal(folded.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(folded));
        const replaced = Option.getOrThrow(yield* agentInboxItemOfKey(poster, queueKey));
        assert.equal(replaced.status, INBOX_STATUS.CLOSED);
        const foldedKey = String(folded.message_id);

        const again = yield* asked(manager, {
          text: "Which queue, which region, and who owns the sender domain?",
          thread: queueKey,
          ask: { type: INBOX_ASK.ANSWER },
          replaces: foldedKey,
        });

        assert.equal(again.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(again));
        const againKey = String(again.message_id);

        const itemOf = (key: string) =>
          Effect.map(agentInboxItemOfKey(poster, key), Option.getOrThrow);

        const replacing = yield* itemOf(foldedKey);
        const last = yield* itemOf(againKey);
        const byFolded = { id: replacing.id, key: foldedKey, title: replacing.title };
        const byAgain = { id: last.id, key: againKey, title: last.title };
        expect(replaced.replacedBy).toEqual(byFolded);
        expect(replacing.replacedBy).toEqual(byAgain);
        expect(last.replacedBy).toBeUndefined();

        const listedFor = (readerId: string) =>
          Effect.flatMap(memberDb(readerId), (db) => memberAgentInboxItems(db, manager.id));

        const listed = yield* listedFor(manager.userId);
        expect(listed.find((item) => item.id === replaced.id)?.replacedBy).toEqual(byFolded);
        expect(listed.find((item) => item.id === replacing.id)?.replacedBy).toEqual(byAgain);

        const outsider = yield* openManager;
        const theirs = yield* listedFor(outsider.userId);
        expect(
          theirs.flatMap((item) => (item.replacedBy === undefined ? [] : [item.replacedBy])),
        ).toEqual([]);
      }),
  );

  it.effect(
    "on a mixed member + automation turn, a top-level chat_send ask is refused without fromMessage, links to AUTOMATION_RUN with no member fromMessage when naming the run, and auto-links on an automation-only turn",
    () =>
      Effect.gen(function* () {
        const manager = yield* openManager;
        const poster = { userId: manager.userId, agentId: manager.id };
        const target = { userId: manager.userId, conversationId: manager.conversationId };

        const auto = Option.getOrThrow(
          yield* createAutomation(yield* memberDb(manager.userId), {
            organizationId: manager.organizationId,
            name: "Nightly check",
            trigger: { kind: AUTOMATION_TRIGGER.SCHEDULE, cron: "0 9 * * *", timezone: "UTC" },
            action: { kind: AUTOMATION_ACTION.AGENT, prompt: "Check status." },
            guards: AUTOMATION_DEFAULT_GUARDS,
            nextRunAt: null,
            webhookSecretHash: null,
          }),
        );

        const run = Option.getOrThrow(
          yield* recordAutomationRun(auto, {
            dedupeKey: randomUUID(),
            firing: { kind: AUTOMATION_FIRING.SCHEDULE, dueAt: 1_000 },
            firedAt: new Date(1_000),
          }),
        );

        const runOriginId = yield* recordOrigin({
          source: { kind: ORIGIN_KIND.AUTOMATION_RUN, runId: run.id },
          requesterUserId: null,
        });

        const autoTurn = yield* openRunningTurn(target, []);
        yield* takeAutomationLine(target, {
          automation: auto.name,
          automationId: auto.id,
          turnId: autoTurn,
          origins: [runOriginId],
        });

        const autoPosted = yield* asked(manager, {
          text: "Ship the nightly fix?",
          ask: QUEUE_ASK,
        });

        expect(autoPosted.status).toBe(ACTION_RESULT_STATUS.ACCEPTED);

        const autoItem = Option.getOrThrow(
          yield* agentInboxItemOfKey(poster, String(autoPosted.message_id)),
        );

        expect(autoItem.fromMessage).toBeUndefined();

        const autoMessageId = autoItem.thread?.[0]?.id ?? "";

        const autoOrigins = yield* Database.use((db) =>
          db
            .select({ kind: origin.kind, runId: origin.automationRunId })
            .from(originLink)
            .innerJoin(origin, eq(origin.id, originLink.originId))
            .where(
              and(
                eq(originLink.subjectKind, ORIGIN_SUBJECT.MESSAGE),
                eq(originLink.inboxMessageId, autoMessageId),
              ),
            ),
        );

        expect(autoOrigins).toEqual([{ kind: ORIGIN_KIND.AUTOMATION_RUN, runId: run.id }]);

        const mixedTurn = yield* openRunningTurn(target, []);
        yield* takeChatLine(manager, {
          member: manager.userId,
          chatId: "a1a1a1a1",
          turnId: mixedTurn,
        });
        yield* takeAutomationLine(target, {
          automation: auto.name,
          automationId: auto.id,
          turnId: mixedTurn,
          origins: [runOriginId],
        });

        const refused = yield* asked(manager, {
          text: "Which region hosts it?",
          ask: REGION_ASK,
        });

        expect(refused.status).toBe(ACTION_RESULT_STATUS.REJECTED);
        expect(String(refused.reason)).toContain("Name fromMessage");
        expect(String(refused.reason)).toContain("a1a1a1a1");
        expect(String(refused.reason)).toContain(run.id);

        const namedRun = yield* asked(manager, {
          text: "Which region hosts it?",
          ask: REGION_ASK,
          fromMessage: run.id,
        });

        expect(namedRun.status).toBe(ACTION_RESULT_STATUS.ACCEPTED);

        const namedItem = Option.getOrThrow(
          yield* agentInboxItemOfKey(poster, String(namedRun.message_id)),
        );

        expect(namedItem.fromMessage).toBeUndefined();

        const namedMessageId = namedItem.thread?.[0]?.id ?? "";

        const namedOrigins = yield* Database.use((db) =>
          db
            .select({ kind: origin.kind, runId: origin.automationRunId })
            .from(originLink)
            .innerJoin(origin, eq(origin.id, originLink.originId))
            .where(
              and(
                eq(originLink.subjectKind, ORIGIN_SUBJECT.MESSAGE),
                eq(originLink.inboxMessageId, namedMessageId),
              ),
            ),
        );

        expect(namedOrigins).toEqual([{ kind: ORIGIN_KIND.AUTOMATION_RUN, runId: run.id }]);
      }),
  );

  it.effect(
    "on a multi-message turn from the same person, an ask is refused until fromMessage names one, in a thread or not",
    () =>
      Effect.gen(function* () {
        const manager = yield* openManager;
        const poster = { userId: manager.userId, agentId: manager.id };
        const target = { userId: manager.userId, conversationId: manager.conversationId };

        const turnId = yield* openRunningTurn(target, []);
        yield* takeChatLine(manager, { member: manager.userId, chatId: "a1a1a1a1", turnId });
        yield* takeChatLine(manager, { member: manager.userId, chatId: "b2b2b2b2", turnId });

        for (const threadTs of ["new", "a1a1a1a1"]) {
          const refused = yield* asked(manager, {
            text: "Which queue sends the invitation emails?",
            thread: threadTs,
            ask: QUEUE_ASK,
          });

          expect(refused.status).toBe(ACTION_RESULT_STATUS.REJECTED);
          expect(String(refused.reason)).toContain("Name fromMessage");
          expect(String(refused.reason)).toContain("a1a1a1a1");
          expect(String(refused.reason)).toContain("b2b2b2b2");
        }

        const inThread = yield* asked(manager, {
          text: "Which queue sends the invitation emails?",
          thread: "a1a1a1a1",
          fromMessage: "a1a1a1a1",
          ask: QUEUE_ASK,
        });

        expect(inThread.status).toBe(ACTION_RESULT_STATUS.ACCEPTED);

        const item = Option.getOrThrow(
          yield* agentInboxItemOfKey(poster, String(inThread.message_id)),
        );

        expect(item.fromMessage?.chatId).toBe("a1a1a1a1");
      }),
  );

  it.effect.each([{ via: "directly" }, { via: "through a worker's relay" }])(
    "an ask in a thread one member started keeps the reply that is the turn's only cause as its origin, $via",
    ({ via }) =>
      Effect.gen(function* () {
        const manager = yield* openManager;
        const replier = yield* openGithubUser();
        yield* joinWorkspace(manager.organizationId, replier);
        const target = { userId: manager.userId, conversationId: manager.conversationId };
        const rootId = "a1a1a1a1";
        const replyId = "b2b2b2b2";
        const relayed = via !== "directly";
        yield* takeChatLine(manager, { member: manager.userId, chatId: rootId, turnId: null });
        const turnId = yield* openRunningTurn(target, []);
        yield* takeChatLine(manager, {
          member: replier,
          chatId: replyId,
          turnId: relayed ? null : turnId,
        });

        if (relayed) {
          const worker = yield* openAgentOnOwnTask(manager.userId, manager.organizationId);

          const originId = yield* recordOrigin({
            source: { kind: ORIGIN_KIND.MEMBER_MESSAGE, managerId: manager.id, chatId: replyId },
            requesterUserId: replier,
          });

          yield* takeRelayedLine(target, { sender: worker, turnId, origins: [originId] });
        }

        yield* Database.use((db) =>
          db
            .update(inboxMessage)
            .set({ threadRoot: rootId })
            .where(and(eq(inboxMessage.agentId, manager.id), eq(inboxMessage.chatId, replyId))),
        );

        const sent = yield* asked(manager, {
          text: "Which queue?",
          to: person(replier),
          thread: rootId,
          ask: QUEUE_ASK,
        });

        const item = Option.getOrThrow(
          yield* agentInboxItemOfKey(
            { userId: manager.userId, agentId: manager.id },
            String(sent.message_id),
          ),
        );

        expect([item.waitsOn?.userId, item.fromMessage?.chatId]).toEqual([replier, replyId]);
      }),
  );
});

it.layer(Layer.merge(getTestDB(), blobs.layer))("chat_send's thread, intent, and to", (it) => {
  const PLACE =
    'thread is required: pass "<parent_message_id>" to reply in that message\'s thread, or "new" to start a new topic at the top of your chat.';

  const INTENT =
    'intent is required without an ask: pass one of "answer", "result", "alert", "quiet".';

  const TO =
    'to is required unless intent is "quiet": pass the member the message is for by their mention link, [@Name](link), as the line they sent you, your instructions, or list_workspace_members writes it.';

  const to = person("someone");

  it.effect.each([
    { name: "none of them", fields: {}, reason: `Not sent: ${PLACE} ${INTENT} ${TO}` },
    { name: "no to on an ask", fields: { thread: "new", ask: QUEUE_ASK } },
    { name: "a blank to", fields: { thread: "new", intent: "answer", to: " " } },
    ...["answer", "result", "alert"].map((intent) => ({
      name: `no to on ${intent}`,
      fields: { thread: "new", intent },
    })),
    {
      name: "no thread or to on a result",
      fields: { intent: "result" },
      reason: `Not sent: ${PLACE} ${TO}`,
    },
    {
      name: "a to on quiet",
      fields: { ...NEW_QUIET, to },
      reason:
        'Not sent: a "quiet" message takes no to, since it reaches no one\'s Inbox: leave to out, or pass the intent the message has for them.',
    },
    {
      name: "a title without an ask",
      fields: { ...NEW_QUIET, title: "Queue" },
      reason: "Not sent: title names an ask's thread: add the ask, or leave title out.",
    },
    { name: "no thread", fields: { intent: "answer", to }, reason: `Not sent: ${PLACE}` },
    {
      name: "a blank thread",
      fields: { thread: " ", intent: "answer", to },
      reason: `Not sent: ${PLACE}`,
    },
    {
      name: "no thread on an ask",
      fields: { ask: QUEUE_ASK, to },
      reason: `Not sent: ${PLACE}`,
    },
    {
      name: "thread_ts beside thread",
      fields: { thread_ts: "new", thread: "new", intent: "answer", to },
      reason:
        'Not sent: thread_ts is the old name of thread: pass thread alone, a parent message\'s id or "new", and leave thread_ts out.',
    },
    { name: "no intent", fields: { thread: "new", to }, reason: `Not sent: ${INTENT}` },
    {
      name: "the ask intent without an ask",
      fields: { thread: "new", intent: "ask", to },
      reason: `Not sent: ${INTENT}`,
    },
  ])("a call with $name is refused with the values to pass, and writes no chat line", (each) =>
    Effect.gen(function* () {
      const manager = yield* openManager;

      const sent = yield* runSendToUser(
        callOf(manager, randomUUID()),
        unparsedWire({ text: "Which queue?", ...each.fields }),
        sandboxWithScreenshot,
      ).pipe(Effect.provideService(SlackBot, NO_SLACK));

      expect(sent).toMatchObject({
        status: ACTION_RESULT_STATUS.REJECTED,
        reason: "reason" in each ? each.reason : `Not sent: ${TO}`,
      });
      expect(
        yield* readManagerChatPage(yield* memberDb(manager.userId), manager.id, { limit: 10 }),
      ).toEqual([]);
    }),
  );

  it.effect(
    "an ask or a result to no member, or to one who cannot see the Manager, is refused and writes no chat line",
    () =>
      Effect.gen(function* () {
        const manager = yield* openManager;
        const stranger = yield* openGithubUser();
        const chief = yield* openChiefOfStaff(manager.userId, manager.organizationId);
        const teammate = yield* openGithubUser();
        yield* joinWorkspace(manager.organizationId, teammate);

        const refusedOf = (from: Agent, named: string) =>
          Effect.gen(function* () {
            const result = yield* asked(from, {
              text: "The queue drains again.",
              intent: MANAGER_CHAT_INTENT.RESULT,
              to: named,
            });

            const question = yield* asked(from, {
              text: "Which queue?",
              ask: QUEUE_ASK,
              to: named,
            });

            const lines = yield* readManagerChatPage(yield* memberDb(from.userId), from.id, {
              limit: 10,
            });

            expect([result.status, question.status]).toEqual([
              ACTION_RESULT_STATUS.REJECTED,
              ACTION_RESULT_STATUS.REJECTED,
            ]);
            expect(lines).toEqual([]);

            return [String(result.reason), String(question.reason)];
          });

        const bothSay = (words: string) => [
          expect.stringContaining(words),
          expect.stringContaining(words),
        ];

        expect(yield* refusedOf(manager, "Dean")).toEqual(bothSay("to names no member"));
        expect(yield* refusedOf(manager, person(stranger))).toEqual(
          bothSay("cannot see your chat"),
        );
        expect(yield* refusedOf(chief, person(teammate))).toEqual(bothSay("name them in to"));
      }),
  );

  it.effect(
    '"new" starts a topic at the top even where the turn and fromMessage name a member message, whose id replies in its thread',
    () =>
      Effect.gen(function* () {
        const manager = yield* openManager;
        const target = { userId: manager.userId, conversationId: manager.conversationId };
        const chatId = "a1a1a1a1";
        const turnId = yield* openRunningTurn(target, []);
        yield* takeChatLine(manager, { member: manager.userId, chatId, turnId });

        const said = (fields: Record<string, WireBoundaryInput>) =>
          runSendToUser(
            callOf(manager, randomUUID()),
            unparsedWire({
              text: "Which queue?",
              fromMessage: chatId,
              to: person(manager.userId),
              ...fields,
            }),
            sandboxWithScreenshot,
          ).pipe(Effect.provideService(SlackBot, NO_SLACK));

        const topic = yield* said({ thread: "new", intent: "answer" });
        const reply = yield* said({ thread: chatId, intent: "answer" });
        const bareAsk = yield* said({ thread: "new", ask: QUEUE_ASK });
        const namedAsk = yield* said({ thread: "new", intent: "ask", ask: REGION_ASK });

        expect([topic, reply, bareAsk, namedAsk].map((sent) => [sent.status, sent.thread])).toEqual(
          [
            [ACTION_RESULT_STATUS.ACCEPTED, null],
            [ACTION_RESULT_STATUS.ACCEPTED, chatId],
            [ACTION_RESULT_STATUS.ACCEPTED, null],
            [ACTION_RESULT_STATUS.ACCEPTED, null],
          ],
        );

        const lines = yield* readManagerChatPage(yield* memberDb(manager.userId), manager.id, {
          limit: 10,
        });

        const intents = new Map(lines.map((line) => [line.id, line.intent]));
        expect([bareAsk, namedAsk].map((sent) => intents.get(String(sent.message_id)))).toEqual([
          MANAGER_CHAT_INTENT.ASK,
          MANAGER_CHAT_INTENT.ASK,
        ]);
      }),
  );
});

it.layer(Layer.merge(getTestDB(), blobs.layer))("a voice call's chat thread", (it) => {
  it.effect(
    "a call's lines share one thread rooted at the voice's opening line, with its request and the Manager's reply in it, while one passing new starts a topic at the top",
    () =>
      Effect.gen(function* () {
        const manager = yield* openManager;
        const target = { userId: manager.userId, conversationId: manager.conversationId };
        const write = yield* storeWriter({ tools: CODER_TOOL_SET });
        const callId = randomUUID();

        const spoken = [
          {
            key: randomUUID(),
            speaker: VOICE_SPEAKER.VOICE,
            text: "Hey Dean, what can I help you with?",
          },
          { key: randomUUID(), speaker: VOICE_SPEAKER.CALLER, text: "Is the build green?" },
          { key: randomUUID(), speaker: VOICE_SPEAKER.CALLER, text: "Ship it once it's green." },
        ];

        yield* Effect.forEach(spoken, (line) =>
          write.recordVoiceLine(target, {
            ...line,
            callId,
            sender: { kind: MESSAGE_SENDER.MEMBER, userId: manager.userId },
          }),
        );

        const lines = yield* Effect.forEach(spoken, (line) =>
          Effect.map(
            Effect.flatMap(memberDb(manager.userId), (db) =>
              readManagerChatMessageByKey(db, manager.id, line.key),
            ),
            (read) => Option.getOrThrow(read),
          ),
        );

        const root = lines[0]?.id;
        const asking = spoken[2]?.key ?? "";
        const request = yield* spokenLineChat(manager.userId, manager, asking);

        const callTurn = yield* openRunningTurn(target, []);
        yield* Database.use((db) =>
          db
            .update(messages)
            .set({ turnId: callTurn })
            .where(
              and(
                eq(messages.conversationId, manager.conversationId),
                eq(messages.clientId, sentLineId(asking)),
              ),
            ),
        );

        const reply = yield* asked(manager, {
          text: "It ships once CI is green.",
          thread: String(root),
        });

        const firstAsk = yield* asked(manager, {
          text: "Which queue?",
          thread: String(root),
          ask: QUEUE_ASK,
        });

        const secondAsk = yield* asked(manager, { text: "Which region?", ask: REGION_ASK });
        const fork = Option.getOrThrow(yield* forkUnder(manager, "thread:a"));

        const untold = { text: "The invitations are out.", intent: NEW_QUIET.intent };

        const besides = yield* sentToUser(
          callOf(Option.getOrThrow(yield* actingAgentOf(fork)), randomUUID()),
          untold,
          unparsedWire(untold),
          sandboxWithScreenshot,
        ).pipe(Effect.provideService(SlackBot, NO_SLACK));

        const stranger = yield* openGithubUser();

        const strangerReads = yield* readRunningTurnCallThread(yield* memberDb(stranger), manager);

        const typedTurn = yield* openRunningTurn(target, []);
        yield* Database.use((db) =>
          db.insert(messages).values({
            ...target,
            seq: sql<number>`(select coalesce(max(${messages.seq}), 0) + 1 from ${messages} where ${messages.conversationId} = ${manager.conversationId})`,
            turnId: typedTurn,
            clientId: randomUUID(),
            role: "user",
            parts: [{ type: "text", text: "Post the release notes." }],
            metadata: { channel: MESSAGE_CHANNEL.TYPED },
            placedAt: new Date(),
            finishedAt: new Date(),
            sender: MESSAGE_SENDER.MEMBER,
            senderUserId: manager.userId,
          }),
        );
        const joining = randomUUID();
        yield* write.recordVoiceLine(target, {
          key: joining,
          callId,
          speaker: VOICE_SPEAKER.CALLER,
          text: "And tag the release.",
          sender: { kind: MESSAGE_SENDER.MEMBER, userId: manager.userId },
        });
        yield* Database.use((db) =>
          db
            .update(messages)
            .set({ awaitsTurnId: typedTurn })
            .where(
              and(
                eq(messages.conversationId, manager.conversationId),
                eq(messages.clientId, sentLineId(joining)),
              ),
            ),
        );

        const elsewhere = yield* sentWith(manager, "The release notes are up.");

        expect({
          lines: lines.map((line) => line.threadRoot),
          request: request?.threadRoot,
          reply: reply.thread,
          asks: [firstAsk, secondAsk].map((each) => [each.status, each.thread]),
          besides: besides.thread,
          strangerReads: Option.isNone(strangerReads),
          elsewhere: elsewhere.thread,
        }).toEqual({
          lines: [null, root, root],
          request: root,
          reply: root,
          asks: [
            [ACTION_RESULT_STATUS.ACCEPTED, root],
            [ACTION_RESULT_STATUS.ACCEPTED, null],
          ],
          besides: null,
          strangerReads: true,
          elsewhere: null,
        });
      }),
  );
});

it.layer(Layer.merge(getTestDB(), blobs.layer))("a message chat_send forwards", (it) => {
  const LINKED = "a1a1a1a1";
  const turnForwarding = posthogServing(FEATURE_FLAG.MESSAGE_FORWARDING);

  const forwardedFrom = (manager: Agent, source: Agent, input: WireRecord = NEW_QUIET) =>
    Effect.gen(function* () {
      const forward =
        source.id === manager.id
          ? LINKED
          : `https://vespin.dev/acme/agent/${source.id}/message/${LINKED}`;

      const answer = yield* runSendToUser(
        callOf(manager, randomUUID()),
        unparsedWire({ ...input, text: "See this.", forward: [forward] }),
        sandboxWithScreenshot,
      ).pipe(Effect.provideService(SlackBot, NO_SLACK), Effect.provide(posthogConfigured));

      const messageId = String(answer.message_id);

      const said = Option.getOrUndefined(
        yield* readManagerChatMessage(yield* memberDb(manager.userId), manager.id, messageId),
      );

      const quoteFor = (holderMessageId: string) =>
        readMessageQuote(manager.userId, {
          holder: { agentId: manager.id, messageId: holderMessageId },
          linked: { agentId: source.id, messageId: LINKED },
        });

      return { answer, messageId, said, quoteFor };
    });

  it.effect("is kept as a copy from a public Manager's chat or its own, and from no other", () =>
    Effect.gen(function* () {
      const owner = yield* openGithubUser();
      const shared = yield* openManagerAgent(owner);
      const workspace = shared.organizationId;
      const other = yield* openManagerAgent(owner, workspace);
      const secret = yield* openPrivateManager(owner, workspace);
      const chief = yield* openChiefOfStaff(owner, workspace);

      for (const manager of [shared, other, secret, chief]) {
        yield* takeChatLine(manager, { member: owner, chatId: LINKED, turnId: null });
      }

      expect((yield* forwardedFrom(shared, other)).answer).toEqual({
        status: ACTION_RESULT_STATUS.REJECTED,
        reason: FORWARD_REFUSAL.OFF,
      });
      turnForwarding(owner, true);

      const kept = yield* Effect.forEach(
        [
          [shared, other],
          [shared, shared],
          [secret, shared],
          [secret, secret],
          [chief, chief],
          [chief, secret],
        ] as const,
        ([holder, source]) =>
          Effect.gen(function* () {
            const { answer, messageId, said, quoteFor } = yield* forwardedFrom(holder, source);
            assert.equal(answer.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(answer));
            assert.match(
              said?.text ?? "",
              new RegExp(`^See this\\.\\n\\n\\[@Forwarded message\\]\\(\\S+/${LINKED}\\)$`, "u"),
            );

            return Option.isSome(yield* quoteFor(messageId));
          }),
      );

      expect(kept).toEqual([true, true, true, true, true, false]);

      for (const source of [secret, chief]) {
        const { answer } = yield* forwardedFrom(shared, source);
        expect(answer.status).toBe(ACTION_RESULT_STATUS.REJECTED);
      }

      const four = yield* runSendToUser(
        callOf(shared, randomUUID()),
        unparsedWire({
          ...NEW_QUIET,
          text: "See this.",
          forward: Array.from({ length: 4 }, () => LINKED),
        }),
        sandboxWithScreenshot,
      ).pipe(Effect.provideService(SlackBot, NO_SLACK), Effect.provide(posthogConfigured));

      expect(four).toEqual({
        status: ACTION_RESULT_STATUS.REJECTED,
        reason: FORWARD_REFUSAL.MALFORMED,
      });
    }),
  );

  it.effect("goes in a thread, and is read from an ask's Inbox message too", () =>
    Effect.gen(function* () {
      const owner = yield* openGithubUser();
      const shared = yield* openManagerAgent(owner);
      const other = yield* openManagerAgent(owner, shared.organizationId);
      turnForwarding(owner, true);
      yield* takeChatLine(other, { member: owner, chatId: LINKED, turnId: null });
      yield* takeChatLine(shared, { member: owner, chatId: "b2b2b2b2", turnId: null });

      const { answer, messageId, quoteFor } = yield* forwardedFrom(shared, other, {
        thread: "b2b2b2b2",
        intent: MANAGER_CHAT_INTENT.ASK,
        to: `[@Ada](https://vespin.dev/acme/person/${owner})`,
        ask: { type: INBOX_ASK.DECIDE, options: [{ label: "Yes" }, { label: "No" }] },
      });

      expect(answer, JSON.stringify(answer)).toMatchObject({
        status: ACTION_RESULT_STATUS.ACCEPTED,
        thread: "b2b2b2b2",
      });

      const [row] = yield* Database.use((db) =>
        db
          .select({ id: inboxMessage.id })
          .from(inboxMessage)
          .where(and(eq(inboxMessage.agentId, shared.id), eq(inboxMessage.chatId, messageId))),
      );

      expect(Option.isSome(yield* quoteFor(row?.id ?? ""))).toBe(true);
    }),
  );
});

it.layer(Layer.merge(getTestDB(), blobs.layer))("a message link in chat_send's words", (it) => {
  const LINKED = "a1a1a1a1";
  const turnForwarding = posthogServing(FEATURE_FLAG.MESSAGE_FORWARDING);

  const linkTo = (agentId: string, messageId: string = LINKED) =>
    `https://vespin.dev/acme/agent/${agentId}/message/${messageId}`;

  const quotedBy = (
    manager: Agent,
    links: readonly string[],
    input: WireRecord,
    key = randomUUID(),
  ) =>
    Effect.gen(function* () {
      const answer = yield* runSendToUser(
        callOf(manager, key),
        unparsedWire({ ...NEW_QUIET, ...input }),
        sandboxWithScreenshot,
      ).pipe(Effect.provideService(SlackBot, NO_SLACK), Effect.provide(posthogConfigured));

      assert.equal(answer.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(answer));

      return yield* Effect.filter(links, (link) =>
        Effect.map(
          readMessageQuote(manager.userId, {
            holder: { agentId: manager.id, messageId: String(answer.message_id) },
            linked: linkedMessageOf(link) ?? assert.fail(`${link} links no message`),
          }),
          Option.isSome,
        ),
      );
    });

  const openPlaces = Effect.gen(function* () {
    const owner = yield* openGithubUser();
    const teammate = yield* openGithubUser();
    const shared = yield* openManagerAgent(owner);
    const workspace = shared.organizationId;
    yield* joinWorkspace(workspace, teammate);
    const other = yield* openManagerAgent(owner, workspace);
    const secret = yield* openPrivateManager(owner, workspace);
    const chief = yield* openChiefOfStaff(owner, workspace);
    const theirSecret = yield* openPrivateManager(teammate, workspace);
    const theirChief = yield* openChiefOfStaff(teammate, workspace);
    const abroad = yield* openManagerAgent(owner);

    for (const manager of [shared, other, secret, chief, theirSecret, theirChief, abroad]) {
      yield* takeChatLine(manager, { member: manager.userId, chatId: LINKED, turnId: null });
    }

    return { owner, workspace, shared, other, secret, chief, theirSecret, theirChief, abroad };
  });

  const coderLine = (userId: string, agentId: string) =>
    Effect.gen(function* () {
      const coder = Option.getOrThrow(yield* readVisibleAgent(userId, agentId));
      const messageId = randomUUID();

      yield* Database.use((db) =>
        db.insert(messages).values({
          id: messageId,
          userId: coder.userId,
          conversationId: coder.conversationId,
          seq: 1,
          clientId: randomUUID(),
          role: MESSAGE_ROLE.ASSISTANT,
          parts: [{ type: "text", text: "I replaced the timer." }],
          metadata: { author: MESSAGE_AUTHOR.MODEL },
          placedAt: new Date("2026-12-20T10:00:00Z"),
          finishedAt: new Date("2026-12-20T10:00:00Z"),
        }),
      );

      return linkTo(agentId, messageId);
    });

  it.effect("keeps a copy from its own chat, a public Manager's, or an open coding agent's", () =>
    Effect.gen(function* () {
      const { owner, workspace, shared, other, secret, chief } = yield* openPlaces;
      const coder = yield* coderLine(owner, yield* openAgentOnOwnTask(owner, workspace));

      for (const [holder, link] of [
        [shared, linkTo(shared.id)],
        [secret, linkTo(secret.id)],
        [chief, linkTo(chief.id)],
        [shared, linkTo(other.id)],
        [chief, linkTo(other.id)],
        [shared, coder],
      ] as const) {
        expect(yield* quotedBy(holder, [link], { text: `See ${link}.` })).toEqual([link]);
      }
    }),
  );

  it.effect("keeps no copy of a private, thread-only, or other workspace's message", () =>
    Effect.gen(function* () {
      const places = yield* openPlaces;
      const { owner, workspace, shared, other, secret, chief, theirSecret, theirChief } = places;
      const task = yield* openPrivateTask(owner, workspace, secret.id, "Hiring");
      const closed = yield* coderLine(owner, yield* openTaskAgent(owner, workspace, task.id));

      const threadOnly = (manager: Agent) =>
        Effect.gen(function* () {
          const itemId = yield* openInboxItem(owner, workspace, null, manager.id, false);

          const [row] = yield* Database.use((db) =>
            db
              .select({ id: inboxMessage.id })
              .from(inboxMessage)
              .where(eq(inboxMessage.itemId, itemId)),
          );

          return linkTo(manager.id, row?.id ?? assert.fail("the thread holds no message"));
        });

      const ofOthers = [linkTo(theirSecret.id), linkTo(theirChief.id), linkTo(places.abroad.id)];
      const threads = [yield* threadOnly(shared), yield* threadOnly(other)];

      for (const [holder, links] of [
        [shared, [linkTo(secret.id), linkTo(chief.id), closed, ...ofOthers, ...threads]],
        [secret, [linkTo(chief.id), closed, ...ofOthers]],
        [chief, [linkTo(secret.id), closed, yield* threadOnly(chief), ...ofOthers]],
      ] as const) {
        for (const link of links) {
          expect(yield* quotedBy(holder, [link], { text: `See ${link}` }), link).toEqual([]);
        }
      }
    }),
  );

  it.effect("keeps no copy of a link that only a repeated call names", () =>
    Effect.gen(function* () {
      const { shared, other } = yield* openPlaces;
      const own = linkTo(shared.id);
      const others = linkTo(other.id);
      const links = [own, others];
      const key = randomUUID();

      expect(yield* quotedBy(shared, links, { text: `See ${own}` }, key)).toEqual([own]);
      expect(yield* quotedBy(shared, links, { text: `See ${others}` }, key)).toEqual([own]);
    }),
  );

  it.effect("keeps one copy each beside the messages it forwards", () =>
    Effect.gen(function* () {
      const { owner, shared, other } = yield* openPlaces;
      turnForwarding(owner, true);
      const own = linkTo(shared.id);
      const others = linkTo(other.id);
      const links = [own, others];

      expect(yield* quotedBy(shared, links, { text: `See ${own}`, forward: [others] })).toEqual(
        links,
      );
      expect(yield* quotedBy(shared, links, { text: `See ${others}`, forward: [others] })).toEqual([
        others,
      ]);
    }),
  );
});
