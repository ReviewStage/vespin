import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { posix } from "node:path";
import { expect, it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { type Agent, createAgent } from "@repo/database/models/agent-store";
import { keepConversationPictures } from "@repo/database/models/conversation-pictures";
import { managerChatIdsOf, readManagerChatPage } from "@repo/database/models/manager-chat-messages";
import {
  linkSlackInstallation,
  recordSlackAgentThread,
  slackThreadOfChatRoot,
} from "@repo/database/models/slack-installation-store";
import { agentTable } from "@repo/database/schemas/agent";
import { attachment } from "@repo/database/schemas/attachment";
import { user } from "@repo/database/schemas/auth";
import { inboxMessage } from "@repo/database/schemas/inbox-message";
import { messages } from "@repo/database/schemas/storage";
import { CONVERSATION_RUNTIME, SLACK_THREAD_ORIGIN } from "@repo/database/storage-vocabulary";
import {
  createTask,
  getTestDB,
  joinWorkspace,
  openAccount,
  openChiefOfStaff,
  openPrivateManager,
  openWorkspace,
} from "@repo/database/testing";
import { calledPicturesOf } from "@repo/features/agent-pictures-model";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import { AGENT_KIND, AGENT_PAYER, type AgentKind } from "@repo/features/agent-wire";
import { CONVERSATION_MEDIA_TYPE } from "@repo/features/conversation-picture-wire";
import { SLACK_UNSENT } from "@repo/features/manager-chat-live";
import {
  RECORDING_MARK_KIND,
  type RecordingComparisonWire,
  type RecordingMark,
} from "@repo/features/recording-wire";
import { isWireArray, sha256Hex } from "@repo/wire";
import { mp4Bytes, webmBytes } from "@repo/wire/testing";
import { eq } from "drizzle-orm";
import { DateTime, Effect, Option, Predicate } from "effect";
import { TestClock } from "effect/testing";
import { AGENT_CALLER } from "../agents/agent-tools.js";
import type { InboxSandboxDoor, SandboxSelfUpload } from "../agents/coder-host/inbox-image.js";
import { REPOSITORY_SANDBOX_CONTRACT } from "../agents/repository-sandbox-contract.js";
import { ACTION_RESULT_STATUS, unparsedWire } from "../core.js";
import { connectAgentApiKeys } from "../testing/agent-credentials.js";
import { type MemoryBlobStore, memoryBlobStore } from "../testing/blob-store-fake.js";
import { slackFileTransferFake } from "../testing/slack-file-transfer-fake.js";
import { runListSlackChannels, runReactSlack, runReadSlack } from "./slack-agent-tools.js";
import {
  SlackBot,
  SlackBotFailure,
  type SlackFileBody,
  type SlackFileTransfer,
  type SlackWebApi,
  slackBotOver,
} from "./slack-bot.js";
import { listWorkspaceSlackChannels } from "./slack-bot-operations.js";
import { runSendSlackMessage } from "./slack-message-tool.js";
import { SLACK_REACH_REFUSAL } from "./slack-reach.js";

const TEAM = "T0001";

const CHANNEL = "C0001";

const UPLOAD_URL = "https://files.slack.com/upload/v1/recording";

const RECORDING_PATH = "recordings/flow.mp4";

const POSTED_AT = new Date("2026-12-10T18:00:00Z");

const slackWithChannel: SlackWebApi = (method) => {
  switch (method) {
    case "auth.test":
      return Effect.succeed({ ok: true, team_id: TEAM, team: "Team", user_id: "UBOT" });
    case "conversations.list":
      return Effect.succeed({
        ok: true,
        channels: [{ id: CHANNEL, name: "release", is_member: true }],
      });
    case "chat.postMessage":
      return Effect.succeed({ ok: true, channel: CHANNEL, ts: "1700000000.000001" });
    case "files.getUploadURLExternal":
      return Effect.succeed({ ok: true, upload_url: UPLOAD_URL, file_id: "F0001" });
    case "files.completeUploadExternal":
      return Effect.succeed({ ok: true });
    case "files.info":
      return Effect.succeed({
        ok: true,
        file: { shares: { public: { [CHANNEL]: [{ ts: "1700000000.000002" }] } } },
      });
    default:
      return Effect.fail(new SlackBotFailure({ method }));
  }
};

const recordingSandbox =
  (store: MemoryBlobStore, bytes: Uint8Array): InboxSandboxDoor =>
  () =>
    Promise.resolve({
      checkout: REPOSITORY_SANDBOX_CONTRACT.PATH.CHECKOUT,
      readFile: () => Promise.reject(new Error("the sandbox's file was read whole")),
      selfUpload: {
        probe: (path, headBytes) =>
          Promise.resolve(
            path === posix.resolve(REPOSITORY_SANDBOX_CONTRACT.PATH.CHECKOUT, RECORDING_PATH)
              ? { size: bytes.byteLength, head: bytes.subarray(0, headBytes) }
              : null,
          ),
        upload: (_path, upload) =>
          Promise.resolve(
            store.acceptUpload(upload.url, upload.headers["x-content-type"] ?? "", bytes),
          ),
        uploadPhoneCopy: () => Promise.resolve(false),
      },
    });

const agentIn = (member: string, organizationId: string, kind: AgentKind) =>
  Effect.gen(function* () {
    const { id: taskId } = yield* createTask(member, { organizationId, name: "Release" });

    return Option.getOrThrow(
      yield* createAgent(member, {
        taskId,
        descriptionSnapshot: null,
        repository: null,
        prompt: "Ship the release.",
        idempotencyKey: randomUUID(),
        model: "anthropic/claude-opus-5.5",
        effort: "high",
        runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
        payer: AGENT_PAYER.API_KEY,
        kind,
      }),
    ).agent;
  });

const openAgent = (kind: AgentKind) =>
  Effect.gen(function* () {
    const member = yield* openAccount;
    const organizationId = yield* openWorkspace(member);
    yield* connectAgentApiKeys(member);
    yield* linkSlackInstallation({
      organizationId,
      teamId: TEAM,
      teamName: "Team",
      teamUrl: "https://team.slack.com/",
      userId: member,
    });

    return yield* agentIn(member, organizationId, kind);
  });

const streamed = (body: SlackFileBody) =>
  Effect.promise(async () => new Uint8Array(await new Response(body.stream).arrayBuffer()));

const keptIn = (agent: Agent) =>
  Effect.gen(function* () {
    const kept = yield* Effect.flatMap(Database, (db) =>
      db
        .select({ id: attachment.id, blobKey: attachment.blobKey })
        .from(attachment)
        .where(eq(attachment.conversationId, agent.conversationId)),
    );

    const chat = yield* readManagerChatPage(yield* memberDb(agent.userId), agent.id, { limit: 10 });
    const lines = chat.map((line) => line.id);

    const onChat = chat.flatMap((line) =>
      line.attachments.flatMap((each) => ("id" in each ? [each.id] : [])),
    );

    return {
      blobKeys: kept.map((each) => each.blobKey),
      onChat,
      ids: kept.map((each) => each.id),
      lines,
    };
  });

const recordedSlack = () => {
  const names: string[] = [];
  const sent: Uint8Array[] = [];
  const blocks: unknown[] = [];

  const slack: SlackWebApi = (method, args) => {
    if (method === "files.getUploadURLExternal" && Predicate.isString(args.filename)) {
      names.push(args.filename);
    }

    if (args.blocks !== undefined) blocks.push(args.blocks);

    return slackWithChannel(method, args);
  };

  const transfer: SlackFileTransfer = {
    ...slackFileTransferFake(),
    send: (url, body) =>
      Effect.map(streamed(body), (bytes) => {
        if (url === UPLOAD_URL && bytes.byteLength === body.byteCount) sent.push(bytes);
      }),
    read: () => Effect.die("Slack's files were read"),
  };

  return { bot: slackBotOver(slack, transfer), names, sent, blocks };
};

const sentToSlack = (agent: Agent, recording: Uint8Array) =>
  Effect.gen(function* () {
    const store = memoryBlobStore();
    const { bot, sent, blocks } = recordedSlack();

    const answer = yield* runSendSlackMessage(
      { caller: { kind: AGENT_CALLER.AGENT, agent }, clientKey: randomUUID() },
      unparsedWire({
        text: "Here it is.",
        channel: CHANNEL,
        thread: "new",
        files: [RECORDING_PATH],
      }),
      recordingSandbox(store, recording),
    ).pipe(Effect.provideService(SlackBot, bot), Effect.provide(store.layer));

    assert.equal(answer.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(answer));
    const drawn = calledPicturesOf(AGENT_TOOL.SEND_SLACK_MESSAGE, null, unparsedWire(answer));
    const shown = drawn.flatMap((each) => (each.kept ? [each.picture.id] : []));

    return { sent, blocks, objects: store.objects, shown, kept: yield* keptIn(agent) };
  });

it.layer(getTestDB())("send_slack_message's files", (it) => {
  it.effect.each([AGENT_KIND.MANAGER, AGENT_KIND.CODER])(
    "a %s's file is stored once, kept in Vespin, and streamed to Slack from storage under an Open in Vespin link",
    (kind) =>
      Effect.gen(function* () {
        const agent = yield* openAgent(kind);
        const recording = mp4Bytes(4, 3);
        const { sent, blocks, objects, shown, kept } = yield* sentToSlack(agent, recording);

        assert.deepEqual(sent, [recording]);
        const [line] = kept.lines;

        const opened =
          kind === AGENT_KIND.MANAGER
            ? `/agent/${agent.id}/message/${line}`
            : `/task/${agent.taskId}`;

        assert.match(JSON.stringify(blocks), new RegExp(`${opened}\\|Open in Vespin`));
        const [blobKey, ...others] = objects.keys();
        assert.deepEqual(others, []);
        assert.deepEqual(objects.get(blobKey ?? "")?.bytes, recording);
        assert.deepEqual(kept.blobKeys, [blobKey]);
        assert.deepEqual(shown, kept.ids);
        assert.deepEqual(kept.onChat, kind === AGENT_KIND.MANAGER ? kept.ids : []);
        assert.equal(kept.lines.length, kind === AGENT_KIND.MANAGER ? 1 : 0);
      }),
  );

  it.effect("a Manager with no Slack app keeps its unsent message and file in its chat, once", () =>
    Effect.gen(function* () {
      const agent = yield* openAgent(AGENT_KIND.MANAGER);
      const store = memoryBlobStore();

      const send = runSendSlackMessage(
        { caller: { kind: AGENT_CALLER.AGENT, agent }, clientKey: randomUUID() },
        unparsedWire({
          text: "Here it is.",
          channel: CHANNEL,
          thread: "new",
          files: [RECORDING_PATH],
        }),
        recordingSandbox(store, mp4Bytes(4, 3)),
      ).pipe(Effect.provideService(SlackBot, slackBotOver(undefined)), Effect.provide(store.layer));

      expect(yield* send).toMatchObject({
        status: ACTION_RESULT_STATUS.REJECTED,
        reason: expect.stringContaining("stands in your chat"),
      });
      yield* send;

      const said = yield* (yield* Database)
        .select({ text: inboxMessage.text, slackUnsent: inboxMessage.slackUnsent })
        .from(inboxMessage)
        .where(eq(inboxMessage.agentId, agent.id));

      expect(said).toEqual([{ text: "Here it is.", slackUnsent: SLACK_UNSENT.MANAGER }]);
      expect((yield* keptIn(agent)).onChat).toHaveLength(1);
    }),
  );

  it.effect("a message Slack took is not marked unsent when its call runs again with no app", () =>
    Effect.gen(function* () {
      const agent = yield* openAgent(AGENT_KIND.MANAGER);
      const store = memoryBlobStore();
      const clientKey = randomUUID();

      const sendOver = (slack: SlackWebApi | undefined) =>
        runSendSlackMessage(
          { caller: { kind: AGENT_CALLER.AGENT, agent }, clientKey },
          unparsedWire({ text: "Here it is.", channel: CHANNEL, thread: "new" }),
          recordingSandbox(store, mp4Bytes(4, 3)),
        ).pipe(Effect.provideService(SlackBot, slackBotOver(slack)), Effect.provide(store.layer));

      expect(yield* sendOver(slackWithChannel)).toMatchObject({
        status: ACTION_RESULT_STATUS.ACCEPTED,
      });
      yield* sendOver(undefined);

      const said = yield* (yield* Database)
        .select({ slackUnsent: inboxMessage.slackUnsent })
        .from(inboxMessage)
        .where(eq(inboxMessage.agentId, agent.id));

      expect(said).toEqual([{ slackUnsent: null }]);
    }),
  );

  it.effect("a video Vespin cannot play inline is still shared to Slack, and kept nowhere", () =>
    Effect.gen(function* () {
      const agent = yield* openAgent(AGENT_KIND.MANAGER);
      const recording = mp4Bytes(4, 3, true);
      const { sent, shown, kept } = yield* sentToSlack(agent, recording);

      assert.deepEqual(sent, [recording]);
      assert.deepEqual([shown, kept.ids, kept.onChat], [[], [], []]);
    }),
  );

  it.effect(
    "uploads burned-in MP4 for a marked recording and clean phone MP4 for a zero-mark WebM",
    () =>
      Effect.gen(function* () {
        const agent = yield* openAgent(AGENT_KIND.CODER);
        const rawWebm = webmBytes(16, 12);
        const burnedMp4 = mp4Bytes(20, 14);
        const cleanPhoneMp4 = mp4Bytes(16, 12);
        const webmPath = "recordings/flow.webm";

        const marks: readonly RecordingMark[] = [
          { kind: RECORDING_MARK_KIND.CHAPTER, timeMs: 0, text: "Checkout" },
          { kind: RECORDING_MARK_KIND.STEP, timeMs: 1_000, text: "Submit order" },
        ];

        const store = memoryBlobStore();
        const { bot, names: uploadedNames, sent: sentBytes, blocks } = recordedSlack();

        yield* keepConversationPictures(
          { userId: agent.userId, conversationId: agent.conversationId },
          [
            {
              stored: {
                id: randomUUID(),
                blobKey: "existing/raw.webm",
                byteCount: rawWebm.byteLength,
              },
              sha256: sha256Hex(rawWebm),
              contentType: CONVERSATION_MEDIA_TYPE.WEBM,
              width: 16,
              height: 12,
              marks,
            },
          ],
        );

        let burnedCalledWith: readonly RecordingMark[] = [];

        const sandboxBurning =
          (
            uploadBurnedVideo: NonNullable<SandboxSelfUpload["uploadBurnedVideo"]>,
          ): InboxSandboxDoor =>
          () =>
            Promise.resolve({
              checkout: REPOSITORY_SANDBOX_CONTRACT.PATH.CHECKOUT,
              readFile: () => Promise.reject(new Error("read whole")),
              selfUpload: {
                probe: (path, headBytes) =>
                  Promise.resolve(
                    path === posix.resolve(REPOSITORY_SANDBOX_CONTRACT.PATH.CHECKOUT, webmPath)
                      ? { size: rawWebm.byteLength, head: rawWebm.subarray(0, headBytes) }
                      : null,
                  ),
                upload: (_path, upload) =>
                  Promise.resolve(
                    store.acceptUpload(upload.url, upload.headers["x-content-type"] ?? "", rawWebm),
                  ),
                uploadPhoneCopy: (_path, _kind, upload) => {
                  store.acceptUpload(
                    upload.url,
                    upload.headers["x-content-type"] ?? "",
                    cleanPhoneMp4,
                  );

                  return Promise.resolve(true);
                },
                uploadBurnedVideo,
              },
            });

        const markedSandbox = sandboxBurning((_path, passedMarks, upload) => {
          burnedCalledWith = passedMarks;
          store.acceptUpload(upload.url, upload.headers["x-content-type"] ?? "", burnedMp4);

          return Promise.resolve(true);
        });

        const markedAnswer = yield* runSendSlackMessage(
          { caller: { kind: AGENT_CALLER.AGENT, agent }, clientKey: randomUUID() },
          unparsedWire({
            text: "Checkout demo.",
            channel: CHANNEL,
            thread: "new",
            files: [webmPath],
          }),
          markedSandbox,
        ).pipe(Effect.provideService(SlackBot, bot), Effect.provide(store.layer));

        assert.equal(markedAnswer.status, ACTION_RESULT_STATUS.ACCEPTED);
        assert.deepEqual(burnedCalledWith, marks);
        assert.deepEqual(uploadedNames, ["flow.mp4"]);
        assert.deepEqual(sentBytes, [burnedMp4]);
        assert.ok(!JSON.stringify(blocks).includes("Submit order"));

        const agentNoMarks = yield* openAgent(AGENT_KIND.CODER);
        const unmarked = recordedSlack();
        let burnedCalledUnmarked = false;

        const unmarkedSandbox = sandboxBurning(() => {
          burnedCalledUnmarked = true;

          return Promise.resolve(true);
        });

        const unmarkedAnswer = yield* runSendSlackMessage(
          { caller: { kind: AGENT_CALLER.AGENT, agent: agentNoMarks }, clientKey: randomUUID() },
          unparsedWire({ text: "Plain clip.", channel: CHANNEL, thread: "new", files: [webmPath] }),
          unmarkedSandbox,
        ).pipe(Effect.provideService(SlackBot, unmarked.bot), Effect.provide(store.layer));

        assert.equal(unmarkedAnswer.status, ACTION_RESULT_STATUS.ACCEPTED);
        assert.equal(burnedCalledUnmarked, false);
        assert.deepEqual(unmarked.names, ["flow.mp4"]);
        assert.deepEqual(unmarked.sent, [cleanPhoneMp4]);
      }),
  );

  it.effect("uploads a side-by-side burned MP4 when comparisons are passed", () =>
    Effect.gen(function* () {
      const agent = yield* openAgent(AGENT_KIND.CODER);
      const beforeWebm = webmBytes(16, 12);
      const afterWebm = webmBytes(24, 12);
      const burnedPairMp4 = new Uint8Array([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x70]);
      const store = memoryBlobStore();
      const { bot, names: uploadedNames, sent: uploadedBytes } = recordedSlack();

      const beforePath = "before.webm";
      const afterPath = "after.webm";

      const recordings = new Map([
        [posix.resolve(REPOSITORY_SANDBOX_CONTRACT.PATH.CHECKOUT, beforePath), beforeWebm],
        [posix.resolve(REPOSITORY_SANDBOX_CONTRACT.PATH.CHECKOUT, afterPath), afterWebm],
      ]);

      let receivedBeforeLabel: string | undefined;
      let receivedAfterLabel: string | undefined;

      const sandbox: InboxSandboxDoor = () =>
        Promise.resolve({
          checkout: REPOSITORY_SANDBOX_CONTRACT.PATH.CHECKOUT,
          readFile: () => Promise.reject(new Error("read whole")),
          selfUpload: {
            probe: (path, headBytes) => {
              const bytes = recordings.get(path);

              return Promise.resolve(
                bytes === undefined
                  ? null
                  : { size: bytes.byteLength, head: bytes.subarray(0, headBytes) },
              );
            },
            upload: (path, upload) =>
              Promise.resolve(
                store.acceptUpload(
                  upload.url,
                  upload.headers["x-content-type"] ?? "",
                  recordings.get(path) ?? new Uint8Array(),
                ),
              ),
            uploadPhoneCopy: () => Promise.resolve(false),
            uploadBurnedComparisonVideo: (options, upload) => {
              receivedBeforeLabel = options.beforeLabel;
              receivedAfterLabel = options.afterLabel;
              store.acceptUpload(upload.url, upload.headers["x-content-type"] ?? "", burnedPairMp4);

              return Promise.resolve(true);
            },
          },
        });

      const answer = yield* runSendSlackMessage(
        { caller: { kind: AGENT_CALLER.AGENT, agent }, clientKey: randomUUID() },
        unparsedWire({
          text: "Before vs after on the invite fix.",
          channel: CHANNEL,
          thread: "new",
          comparisons: [
            {
              before: beforePath,
              after: afterPath,
              before_label: "main",
              after_label: "this PR",
            },
          ],
        }),
        sandbox,
      ).pipe(Effect.provideService(SlackBot, bot), Effect.provide(store.layer));

      assert.equal(answer.status, ACTION_RESULT_STATUS.ACCEPTED);
      assert.equal(receivedBeforeLabel, "main");
      assert.equal(receivedAfterLabel, "this PR");
      assert.deepEqual(uploadedNames, ["after.mp4"]);
      assert.deepEqual(uploadedBytes, [burnedPairMp4]);
    }),
  );
});

it.layer(getTestDB())("send_slack_message's thread", (it) => {
  const REQUIRED =
    'Not sent: thread is required with channel or member: pass the ts of a message to reply under, or "new" to post at the top level of that channel or DM.';

  const UNPLACED =
    'Not sent: a Manager names where each message goes: pass channel, or member for a DM, with thread, the ts of a message to reply under or "new" to post at the top level of that channel or DM.';

  it.effect.each<{
    readonly name: string;
    readonly kind?: AgentKind;
    readonly input: Readonly<Record<string, string>>;
    readonly reason: string;
  }>([
    { name: "a channel and no thread", input: { channel: CHANNEL }, reason: REQUIRED },
    { name: "a member and no thread", input: { member: "someone" }, reason: REQUIRED },
    {
      name: "a channel and a blank thread",
      input: { channel: CHANNEL, thread: " " },
      reason: REQUIRED,
    },
    {
      name: '"new" and no place',
      input: { thread: "new" },
      reason:
        'Not sent: thread "new" needs a channel or a member to post in: name one, or leave thread out to reply in your own Slack thread.',
    },
    { name: "no place from a Manager", kind: AGENT_KIND.MANAGER, input: {}, reason: UNPLACED },
    {
      name: "a thread and no channel from a Manager",
      kind: AGENT_KIND.MANAGER,
      input: { thread: "1700000000.000005" },
      reason: UNPLACED,
    },
  ])("a call with $name is refused with what to pass, and never reaches Slack", (each) =>
    Effect.gen(function* () {
      const agent = yield* openAgent(each.kind ?? AGENT_KIND.CODER);
      yield* recordSlackAgentThread({
        organizationId: agent.organizationId,
        channelId: CHANNEL,
        threadTs: "1700000000.000005",
        agentId: agent.id,
        userId: agent.userId,
        origin: SLACK_THREAD_ORIGIN.START,
      });

      const answer = yield* runSendSlackMessage(
        { caller: { kind: AGENT_CALLER.AGENT, agent }, clientKey: randomUUID() },
        unparsedWire({ text: "Shipped.", ...each.input }),
        () => Promise.reject(new Error("the sandbox was opened")),
      ).pipe(
        Effect.provideService(
          SlackBot,
          slackBotOver(() => Effect.die("Slack was called")),
        ),
      );

      expect(answer).toEqual({ status: ACTION_RESULT_STATUS.REJECTED, reason: each.reason });
    }),
  );

  it.effect(
    '"new" posts at the top of the channel, a ts under that message, and no thread or place in the agent\'s own thread',
    () =>
      Effect.gen(function* () {
        const agent = yield* openAgent(AGENT_KIND.CODER);
        const posts: unknown[] = [];
        yield* recordSlackAgentThread({
          organizationId: agent.organizationId,
          channelId: CHANNEL,
          threadTs: "1700000000.000005",
          agentId: agent.id,
          userId: agent.userId,
          origin: SLACK_THREAD_ORIGIN.START,
        });

        const slack: SlackWebApi = (method, args) => {
          if (method === "chat.postMessage") posts.push(args.thread_ts);

          return slackWithChannel(method, args);
        };

        for (const input of [
          { channel: CHANNEL, thread: "new" },
          { channel: CHANNEL, thread: "1700000000.000009" },
          {},
        ]) {
          const answer = yield* runSendSlackMessage(
            { caller: { kind: AGENT_CALLER.AGENT, agent }, clientKey: randomUUID() },
            unparsedWire({ text: "Shipped.", ...input }),
            () => Promise.reject(new Error("the sandbox was opened")),
          ).pipe(Effect.provideService(SlackBot, slackBotOver(slack)));

          expect(answer.status, JSON.stringify(answer)).toBe(ACTION_RESULT_STATUS.ACCEPTED);
        }

        expect(posts).toEqual([undefined, "1700000000.000009", "1700000000.000005"]);
      }),
  );
});

it.layer(getTestDB())("send_slack_message's chat line", (it) => {
  it.effect("a Manager replies in an older DM it names while a newer thread stands elsewhere", () =>
    Effect.gen(function* () {
      const manager = yield* openAgent(AGENT_KIND.MANAGER);
      const place = { channel: "D0001", thread: "1700000000.000005" };

      const held = (channelId: string, threadTs: string) =>
        recordSlackAgentThread({
          organizationId: manager.organizationId,
          channelId,
          threadTs,
          agentId: manager.id,
          userId: manager.userId,
          origin: SLACK_THREAD_ORIGIN.MANAGER_APP,
        });

      yield* held(place.channel, place.thread);
      yield* TestClock.adjust("1 minute");
      yield* held(CHANNEL, "1700000000.000009");
      const posts: unknown[] = [];

      const slack: SlackWebApi = (method, args) => {
        if (method === "chat.postMessage") posts.push([args.channel, args.thread_ts]);

        return slackWithChannel(method, args);
      };

      const send = (agent: Agent) =>
        runSendSlackMessage(
          { caller: { kind: AGENT_CALLER.AGENT, agent }, clientKey: randomUUID() },
          unparsedWire({ text: "Shipped.", ...place }),
          () => Promise.reject(new Error("the sandbox was opened")),
        ).pipe(Effect.provideService(SlackBot, slackBotOver(slack)));

      yield* send(manager);
      const stranger = yield* send(yield* openAgent(AGENT_KIND.MANAGER));

      expect(posts).toEqual([[place.channel, place.thread]]);
      expect(stranger.status, "another member's Manager can't reach that DM").toBe(
        ACTION_RESULT_STATUS.REJECTED,
      );
    }),
  );

  it.effect("DMs a member who once turned Slack notifications off", () =>
    Effect.gen(function* () {
      const manager = yield* openAgent(AGENT_KIND.MANAGER);
      yield* Effect.flatMap(Database, (db) =>
        db
          .update(user)
          .set({ preferences: { slackNotifications: false } })
          .where(eq(user.id, manager.userId)),
      );

      const slack: SlackWebApi = (method, args) => {
        switch (method) {
          case "users.lookupByEmail":
            return Effect.succeed({ ok: true, user: { id: "U0OWNER" } });
          case "conversations.open":
            return Effect.succeed({ ok: true, channel: { id: "D0001" } });
          case "chat.postMessage":
            return Effect.succeed({ ok: true, channel: "D0001", ts: "1700000000.000100" });
          default:
            return slackWithChannel(method, args);
        }
      };

      const answer = yield* runSendSlackMessage(
        { caller: { kind: AGENT_CALLER.AGENT, agent: manager }, clientKey: randomUUID() },
        unparsedWire({ member: manager.userId, thread: "new", text: "Pricing ships Friday." }),
        () => Promise.reject(new Error("the sandbox was opened")),
      ).pipe(Effect.provideService(SlackBot, slackBotOver(slack)));

      expect(answer.status).toBe(ACTION_RESULT_STATUS.ACCEPTED);
    }),
  );

  it.effect(
    "a Chief of Staff DMs its owner alone, and reaches Slack for no teammate or channel; a private Manager sends nothing",
    () =>
      Effect.gen(function* () {
        const { userId: owner, organizationId } = yield* openAgent(AGENT_KIND.MANAGER);
        const teammate = yield* openAccount;
        yield* joinWorkspace(organizationId, teammate);
        const chief = yield* openChiefOfStaff(owner, organizationId);
        const privateManager = yield* openPrivateManager(owner, organizationId);

        const send = (agent: Agent, place: Record<string, string>) =>
          Effect.gen(function* () {
            const called: string[] = [];

            const slack: SlackWebApi = (method, args) => {
              called.push(method);

              switch (method) {
                case "users.lookupByEmail":
                  return Effect.succeed({ ok: true, user: { id: "U0MEMBER" } });
                case "conversations.open":
                  return Effect.succeed({ ok: true, channel: { id: "D0001" } });
                default:
                  return slackWithChannel(method, args);
              }
            };

            const answer = yield* runSendSlackMessage(
              { caller: { kind: AGENT_CALLER.AGENT, agent }, clientKey: randomUUID() },
              unparsedWire({ text: "Pricing ships Friday.", thread: "new", ...place }),
              () => Promise.reject(new Error("the sandbox was opened")),
            ).pipe(Effect.provideService(SlackBot, slackBotOver(slack)));

            return { answer, called };
          });

        const toOwner = yield* send(chief, { member: owner });
        expect(toOwner.answer.status).toBe(ACTION_RESULT_STATUS.ACCEPTED);
        expect(toOwner.called).toContain("chat.postMessage");

        for (const [agent, place, reason] of [
          [chief, { member: teammate }, "private to its owner"],
          [chief, { channel: CHANNEL }, "private to its owner"],
          [privateManager, { member: owner }, "limited access"],
        ] as const) {
          expect(yield* send(agent, place)).toEqual({
            answer: {
              status: ACTION_RESULT_STATUS.REJECTED,
              reason: expect.stringContaining(reason),
            },
            called: [],
          });
        }
      }),
  );

  it.effect("a Manager's post moves its saidAt, so its chat reads as newly said", () =>
    Effect.gen(function* () {
      const manager = yield* openAgent(AGENT_KIND.MANAGER);
      yield* TestClock.setTime(POSTED_AT.getTime());

      const answer = yield* runSendSlackMessage(
        { caller: { kind: AGENT_CALLER.AGENT, agent: manager }, clientKey: randomUUID() },
        unparsedWire({ text: "Shipped.", channel: CHANNEL, thread: "new" }),
        () => Promise.reject(new Error("the sandbox was opened")),
      ).pipe(Effect.provideService(SlackBot, slackBotOver(slackWithChannel)));

      const [row] = yield* Effect.flatMap(Database, (db) =>
        db
          .select({ saidAt: agentTable.saidAt })
          .from(agentTable)
          .where(eq(agentTable.id, manager.id)),
      );

      assert.deepEqual(
        { status: answer.status, saidAt: row?.saidAt },
        { status: ACTION_RESULT_STATUS.ACCEPTED, saidAt: POSTED_AT },
      );
    }),
  );

  it.effect(
    "a Manager's DM opens one thread of its chat bound to that DM, and its reply under it lands in that thread and reaches Slack once",
    () =>
      Effect.gen(function* () {
        const manager = yield* openAgent(AGENT_KIND.MANAGER);
        const posts: (string | undefined)[] = [];

        const slack: SlackWebApi = (method, args) => {
          switch (method) {
            case "users.lookupByEmail":
              return Effect.succeed({ ok: true, user: { id: "U0OWNER" } });
            case "conversations.open":
              return Effect.succeed({ ok: true, channel: { id: "D0001" } });
            case "chat.postMessage":
              posts.push(Predicate.isString(args.thread_ts) ? args.thread_ts : undefined);

              return Effect.succeed({
                ok: true,
                channel: "D0001",
                ts: `1700000000.00010${posts.length}`,
              });
            default:
              return slackWithChannel(method, args);
          }
        };

        const send = (input: Record<string, string>) => {
          const clientKey = randomUUID();

          return runSendSlackMessage(
            { caller: { kind: AGENT_CALLER.AGENT, agent: manager }, clientKey },
            unparsedWire({ member: manager.userId, thread: "new", ...input }),
            () => Promise.reject(new Error("the sandbox was opened")),
          ).pipe(
            Effect.provideService(SlackBot, slackBotOver(slack)),
            Effect.map((answer) => ({ answer, chatId: managerChatIdsOf(clientKey)[0] })),
          );
        };

        const opened = yield* send({ text: "Pricing ships Friday." });
        const replied = yield* send({ text: "Friday it is.", thread: String(opened.answer.ts) });

        const chat = yield* readManagerChatPage(yield* memberDb(manager.userId), manager.id, {
          limit: 10,
        });

        const root = opened.chatId ?? "";

        assert.deepEqual(
          {
            answers: [opened.answer.status, replied.answer.status],
            chat: chat
              .map(({ id, text, threadRoot }) => ({ id, text, threadRoot }))
              .toSorted((a, b) => a.text.localeCompare(b.text)),
            bound: Option.getOrUndefined(yield* slackThreadOfChatRoot(manager.id, root)),
            posts,
          },
          {
            answers: [ACTION_RESULT_STATUS.ACCEPTED, ACTION_RESULT_STATUS.ACCEPTED],
            chat: [
              { id: replied.chatId, text: "Friday it is.", threadRoot: root },
              { id: root, text: "Pricing ships Friday.", threadRoot: null },
            ],
            bound: {
              organizationId: manager.organizationId,
              channelId: "D0001",
              threadTs: "1700000000.000101",
            },
            posts: [undefined, "1700000000.000101"],
          },
        );
      }),
  );
});

const KEPT_MARKS: readonly RecordingMark[] = [
  { kind: RECORDING_MARK_KIND.CHAPTER, timeMs: 0, text: "Invite" },
  { kind: RECORDING_MARK_KIND.STEP, timeMs: 800, text: "Send the invite" },
];

const BEFORE_MARKS: readonly RecordingMark[] = [
  { kind: RECORDING_MARK_KIND.STEP, timeMs: 500, text: "Invite fails" },
];

const keptRecording = (
  store: MemoryBlobStore,
  worker: Agent,
  bytes: Uint8Array,
  marks: readonly RecordingMark[],
) =>
  Effect.gen(function* () {
    const blobKey = `kept/${randomUUID()}.webm`;
    store.objects.set(blobKey, { bytes, contentType: CONVERSATION_MEDIA_TYPE.WEBM, etag: '"1"' });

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

interface ShownPicture {
  readonly id: string;
  readonly comparison?: RecordingComparisonWire;
}

const shownBy = (worker: Agent, pictures: readonly ShownPicture[], seq = 1) =>
  Effect.gen(function* () {
    const db = yield* Database;
    yield* db.insert(messages).values({
      id: randomUUID(),
      userId: worker.userId,
      conversationId: worker.conversationId,
      seq,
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

interface KeptBurn {
  readonly written: Map<string, Uint8Array>;
  readonly single: { path: string; marks: readonly RecordingMark[] }[];
  readonly pairs: {
    beforePath: string;
    afterPath: string;
    beforeMarks: readonly RecordingMark[];
    afterMarks: readonly RecordingMark[];
    beforeLabel?: string | undefined;
    afterLabel?: string | undefined;
  }[];
}

const BURNED = mp4Bytes(20, 14);

const keptBurnSandbox = (store: MemoryBlobStore, seen: KeptBurn): InboxSandboxDoor => {
  const land = (upload: { readonly url: string }) => {
    store.acceptUpload(upload.url, CONVERSATION_MEDIA_TYPE.MP4, BURNED);

    return Promise.resolve(true);
  };

  return () =>
    Promise.resolve({
      checkout: REPOSITORY_SANDBOX_CONTRACT.PATH.CHECKOUT,
      readFile: () => Promise.reject(new Error("a sandbox path was read")),
      writeFile: ({ name, contents }) => {
        const path = `/attachments/${name}`;
        seen.written.set(path, contents);

        return Promise.resolve(path);
      },
      selfUpload: {
        probe: () => Promise.reject(new Error("a sandbox path was read")),
        upload: () => Promise.reject(new Error("a sandbox path was read")),
        uploadPhoneCopy: () => Promise.resolve(false),
        uploadBurnedVideo: (path, marks, upload) => {
          seen.single.push({ path, marks });

          return seen.written.has(path) ? land(upload) : Promise.resolve(false);
        },
        uploadBurnedComparisonVideo: (options, upload) => {
          seen.pairs.push({ ...options });

          return land(upload);
        },
      },
    });
};

interface KeptInput {
  readonly files?: readonly string[];
  readonly comparisons?: readonly { readonly before: string; readonly after: string }[];
}

const sentKept = (caller: Agent, store: MemoryBlobStore, input: KeptInput) =>
  Effect.gen(function* () {
    const seen: KeptBurn = { written: new Map(), single: [], pairs: [] };
    const { bot, names, sent } = recordedSlack();

    const answer = yield* runSendSlackMessage(
      { caller: { kind: AGENT_CALLER.AGENT, agent: caller }, clientKey: randomUUID() },
      unparsedWire({ text: "The invite flow.", channel: CHANNEL, thread: "new", ...input }),
      keptBurnSandbox(store, seen),
    ).pipe(Effect.provideService(SlackBot, bot), Effect.provide(store.layer));

    return { answer, seen, names, sent };
  });

it.layer(getTestDB())("send_slack_message's show_media ids", (it) => {
  it.effect("burns a worker's kept recording with its own marks for its Manager", () =>
    Effect.gen(function* () {
      const store = memoryBlobStore();
      const manager = yield* openAgent(AGENT_KIND.MANAGER);
      const worker = yield* agentIn(manager.userId, manager.organizationId, AGENT_KIND.CODER);
      const recording = webmBytes(16, 12);
      const id = yield* keptRecording(store, worker, recording, KEPT_MARKS);
      yield* shownBy(worker, [{ id }]);

      const { answer, seen, names, sent } = yield* sentKept(manager, store, { files: [id] });

      expect(answer.status).toBe(ACTION_RESULT_STATUS.ACCEPTED);
      expect([...seen.written.values()]).toEqual([recording]);
      expect(seen.single.map((each) => each.marks)).toEqual([KEPT_MARKS]);
      expect(names).toEqual([`${id}.mp4`]);
      expect(sent).toEqual([BURNED]);
    }),
  );

  it.effect("burns a kept recording side by side with the before it was last shown against", () =>
    Effect.gen(function* () {
      const store = memoryBlobStore();
      const manager = yield* openAgent(AGENT_KIND.MANAGER);
      const worker = yield* agentIn(manager.userId, manager.organizationId, AGENT_KIND.CODER);
      const staleMarks = [{ kind: RECORDING_MARK_KIND.STEP, timeMs: 0, text: "Stale" }] as const;
      const staleId = yield* keptRecording(store, worker, webmBytes(8, 12), staleMarks);
      const beforeId = yield* keptRecording(store, worker, webmBytes(16, 12), BEFORE_MARKS);
      const afterId = yield* keptRecording(store, worker, webmBytes(24, 12), KEPT_MARKS);

      yield* shownBy(worker, [
        { id: afterId, comparison: { beforeId: staleId, beforeLabel: "stale" } },
        { id: staleId },
      ]);

      yield* shownBy(
        worker,
        [
          {
            id: afterId,
            comparison: { beforeId, beforeLabel: "main", afterLabel: "this PR" },
          },
          { id: beforeId },
        ],
        2,
      );

      const { answer, seen, sent } = yield* sentKept(manager, store, { files: [afterId] });

      expect(answer.status).toBe(ACTION_RESULT_STATUS.ACCEPTED);

      expect(
        seen.pairs.map(({ beforeMarks, afterMarks, beforeLabel, afterLabel }) => ({
          beforeMarks,
          afterMarks,
          beforeLabel,
          afterLabel,
        })),
      ).toEqual([
        {
          beforeMarks: BEFORE_MARKS,
          afterMarks: KEPT_MARKS,
          beforeLabel: "main",
          afterLabel: "this PR",
        },
      ]);

      expect(sent).toEqual([BURNED]);
    }),
  );

  it.effect("refuses an id another workspace's agent showed, and sends nothing", () =>
    Effect.gen(function* () {
      const store = memoryBlobStore();
      const manager = yield* openAgent(AGENT_KIND.MANAGER);
      const stranger = yield* openAgent(AGENT_KIND.CODER);
      const id = yield* keptRecording(store, stranger, webmBytes(16, 12), KEPT_MARKS);
      yield* shownBy(stranger, [{ id }]);

      const files = yield* sentKept(manager, store, { files: [id] });
      const pair = yield* sentKept(manager, store, { comparisons: [{ before: id, after: id }] });

      for (const { answer, seen, sent } of [files, pair]) {
        expect(answer.status).toBe(ACTION_RESULT_STATUS.REJECTED);
        expect(seen.written.size).toBe(0);
        expect(sent).toEqual([]);
      }
    }),
  );
});

const PRIVATE_CHANNEL = "G0001";

const UNJOINED_CHANNEL = "C0002";

const slackWithPrivateChannel: SlackWebApi = (method, args) => {
  switch (method) {
    case "conversations.list":
      return Effect.succeed(
        args.cursor === undefined
          ? {
              ok: true,
              channels: [
                { id: CHANNEL, name: "release", is_member: true },
                { id: PRIVATE_CHANNEL, name: "founders", is_member: true, is_private: true },
              ],
              response_metadata: { next_cursor: "page-2" },
            }
          : {
              ok: true,
              channels: [{ id: UNJOINED_CHANNEL, name: "feedback", is_member: false }],
              response_metadata: { next_cursor: "" },
            },
      );
    case "conversations.history":
      return Effect.succeed({
        ok: true,
        messages: [{ ts: "1700000000.000003", user: "U0002", text: `Said in ${args.channel}.` }],
      });
    default:
      return slackWithChannel(method, args);
  }
};

it.layer(getTestDB())("the shared Slack bot's private channels", (it) => {
  it.effect(
    "a Manager's own app joins a public channel to post there but not to react, as no other agent does",
    () =>
      Effect.gen(function* () {
        const joined: unknown[] = [];

        const slack: SlackWebApi = (method, args) => {
          if (method !== "conversations.join") return slackWithPrivateChannel(method, args);
          joined.push(args.channel);

          return Effect.succeed({ ok: true });
        };

        const sentBy = (agent: Agent, channel: string) =>
          runSendSlackMessage(
            { caller: { kind: AGENT_CALLER.AGENT, agent }, clientKey: randomUUID() },
            unparsedWire({ text: "0.24 is out.", channel, thread: "new" }),
            recordingSandbox(memoryBlobStore(), mp4Bytes(4, 3)),
          ).pipe(
            Effect.provideService(SlackBot, slackBotOver(slack)),
            Effect.provide(memoryBlobStore().layer),
          );

        const sent = (kind: AgentKind) =>
          Effect.flatMap(openAgent(kind), (agent) => sentBy(agent, "feedback"));

        expect(yield* sent(AGENT_KIND.CODER)).toMatchObject({
          status: ACTION_RESULT_STATUS.REJECTED,
          reason: SLACK_REACH_REFUSAL.NOT_IN_CHANNEL,
        });

        const manager = yield* openAgent(AGENT_KIND.MANAGER);

        const reacted = runReactSlack(
          { caller: { kind: AGENT_CALLER.AGENT, agent: manager } },
          unparsedWire({ channel: "feedback", message: "1700000000.000003", emoji: "eyes" }),
        ).pipe(Effect.provideService(SlackBot, slackBotOver(slack)));

        expect(yield* reacted).toMatchObject({
          status: ACTION_RESULT_STATUS.REJECTED,
          reason: SLACK_REACH_REFUSAL.MANAGER_NOT_IN_CHANNEL,
        });
        expect(joined).toEqual([]);
        expect(yield* sent(AGENT_KIND.MANAGER)).toMatchObject({
          status: ACTION_RESULT_STATUS.ACCEPTED,
        });
        expect(joined).toEqual([UNJOINED_CHANNEL]);

        yield* recordSlackAgentThread({
          organizationId: manager.organizationId,
          channelId: UNJOINED_CHANNEL,
          threadTs: "1700000000.000003",
          agentId: manager.id,
          userId: manager.userId,
          origin: SLACK_THREAD_ORIGIN.MANAGER_APP,
        });
        yield* sentBy(manager, UNJOINED_CHANNEL);
        expect(joined, "it rejoins a channel it left, though it holds a thread there").toEqual([
          UNJOINED_CHANNEL,
          UNJOINED_CHANNEL,
        ]);
      }),
  );

  it.effect(
    "a read names who reacted on each message, looking up only so many, and says nothing where no one did",
    () =>
      Effect.gen(function* () {
        const agent = yield* openAgent(AGENT_KIND.CODER);

        const names = new Map([
          ["U0002", "Ada"],
          ["U0003", "Grace"],
        ]);

        const crowd = Array.from({ length: 60 }, (_each, at) => `U1${at}`);
        const looked: unknown[] = [];

        const slack: SlackWebApi = (method, args) => {
          if (method === "users.info") {
            looked.push(args.user);

            return Effect.succeed({
              ok: true,
              user: { profile: { display_name: names.get(args.user ?? "") ?? "Someone" } },
            });
          }

          if (method !== "conversations.history") return slackWithPrivateChannel(method, args);

          return Effect.succeed({
            ok: true,
            messages: [
              { ts: "1700000000.000004", user: "U0002", text: "No one reacted." },
              {
                ts: "1700000000.000003",
                user: "U0002",
                text: "0.24 is out.",
                reactions: [
                  { name: "tada", count: 3, users: ["U0003", "UBOT"] },
                  { name: "eyes", count: 1, users: ["U0002"] },
                  { name: "rocket", count: 60, users: crowd },
                ],
              },
            ],
          });
        };

        const read = yield* runReadSlack(
          { caller: { kind: AGENT_CALLER.AGENT, agent } },
          unparsedWire({ channel: CHANNEL }),
        ).pipe(Effect.provideService(SlackBot, slackBotOver(slack)));

        const [reacted, plain] = isWireArray(read.messages) ? read.messages : [];

        expect(reacted).toMatchObject({
          author: "Ada",
          reactions: [
            { name: "tada", count: 3, users: ["Grace", "Vespin"] },
            { name: "eyes", count: 1, users: ["Ada"] },
            { name: "rocket", count: 60, users: expect.arrayContaining(["Someone", "U159"]) },
          ],
        });
        expect(looked).not.toContain("UBOT");
        expect(looked).toHaveLength(21);
        expect(plain).toMatchObject({ text: "No one reacted." });
        expect(plain).not.toHaveProperty("reactions");
      }),
  );

  it.effect(
    "a Manager whose own app is gone reads no private thread it holds through the shared bot",
    () =>
      Effect.gen(function* () {
        const manager = yield* openAgent(AGENT_KIND.MANAGER);
        const threadTs = "1700000000.000005";
        yield* recordSlackAgentThread({
          organizationId: manager.organizationId,
          channelId: PRIVATE_CHANNEL,
          threadTs,
          agentId: manager.id,
          userId: manager.userId,
          origin: SLACK_THREAD_ORIGIN.MANAGER_APP,
        });
        const shared = slackBotOver(slackWithPrivateChannel);

        const read = yield* runReadSlack(
          { caller: { kind: AGENT_CALLER.AGENT, agent: manager } },
          unparsedWire({ channel: PRIVATE_CHANNEL, thread: threadTs }),
        ).pipe(
          Effect.provideService(SlackBot, {
            ...shared,
            forAgent: (agent) =>
              Effect.map(shared.forWorkspace(agent.organizationId), (bot) => ({
                ...bot,
                connected: false,
              })),
          }),
        );

        expect(read).toMatchObject({
          status: ACTION_RESULT_STATUS.REJECTED,
          reason: SLACK_REACH_REFUSAL.PRIVATE_CHANNEL,
        });
      }),
  );

  it.effect(
    "an agent lists every public channel, joined or not, and no private one, and a private one is not read",
    () =>
      Effect.gen(function* () {
        const agent = yield* openAgent(AGENT_KIND.CODER);
        const call = { caller: { kind: AGENT_CALLER.AGENT, agent } } as const;
        const bot = Effect.provideService(SlackBot, slackBotOver(slackWithPrivateChannel));

        const listed = yield* runListSlackChannels(call, unparsedWire({})).pipe(bot);

        const read = (channel: string) => runReadSlack(call, unparsedWire({ channel })).pipe(bot);

        expect(listed).toMatchObject({
          status: ACTION_RESULT_STATUS.ACCEPTED,
          channels: [
            { id: CHANNEL, name: "release", private: false, joined: true },
            { id: UNJOINED_CHANNEL, name: "feedback", private: false, joined: false },
          ],
        });
        expect(
          yield* listWorkspaceSlackChannels(
            yield* memberDb(agent.userId),
            agent.organizationId,
          ).pipe(bot),
        ).toEqual({
          channels: [
            { id: CHANNEL, name: "release", private: false, joined: true },
            { id: UNJOINED_CHANNEL, name: "feedback", private: false, joined: false },
          ],
        });
        expect(yield* read(CHANNEL)).toMatchObject({
          status: ACTION_RESULT_STATUS.ACCEPTED,
          channelId: CHANNEL,
        });
        expect(yield* read(PRIVATE_CHANNEL)).toMatchObject({
          status: ACTION_RESULT_STATUS.REJECTED,
          reason: SLACK_REACH_REFUSAL.PRIVATE_CHANNEL,
        });
        expect(yield* read("founders")).toMatchObject({
          status: ACTION_RESULT_STATUS.REJECTED,
          reason: SLACK_REACH_REFUSAL.PRIVATE_CHANNEL,
        });
      }),
  );
});
