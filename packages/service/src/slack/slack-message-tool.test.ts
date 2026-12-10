import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { posix } from "node:path";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { type Agent, createAgent } from "@repo/database/models/agent-store";
import { readManagerChatPage } from "@repo/database/models/manager-chat-messages";
import { linkSlackInstallation } from "@repo/database/models/slack-installation-store";
import { createTask } from "@repo/database/models/task-store";
import { agentTable } from "@repo/database/schemas/agent";
import { attachment } from "@repo/database/schemas/attachment";
import { user } from "@repo/database/schemas/auth";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import { getTestDB, openWorkspace } from "@repo/database/testing";
import { calledPicturesOf } from "@repo/features/agent-pictures-model";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import { AGENT_KIND, AGENT_PAYER, type AgentKind } from "@repo/features/agent-wire";
import { mp4Bytes } from "@repo/wire/testing";
import { eq } from "drizzle-orm";
import { Effect, Option } from "effect";
import { TestClock } from "effect/testing";
import { AGENT_CALLER } from "../agents/agent-tools.js";
import { CODER } from "../agents/coder-host/bounds.js";
import type { InboxSandboxDoor } from "../agents/coder-host/inbox-image.js";
import { ACTION_RESULT_STATUS, unparsedWire } from "../core.js";
import { connectAgentApiKeys } from "../testing/agent-credentials.js";
import { type MemoryBlobStore, memoryBlobStore } from "../testing/blob-store-fake.js";
import { slackFileTransferFake } from "../testing/slack-file-transfer-fake.js";
import {
  SlackBot,
  SlackBotFailure,
  type SlackFileBody,
  type SlackFileTransfer,
  type SlackWebApi,
  slackBotOver,
} from "./slack-bot.js";
import { runSendSlackMessage } from "./slack-message-tool.js";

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
      checkout: CODER.CHECKOUT_PATH,
      readFile: () => Promise.reject(new Error("the sandbox's file was read whole")),
      selfUpload: {
        probe: (path, headBytes) =>
          Promise.resolve(
            path === posix.resolve(CODER.CHECKOUT_PATH, RECORDING_PATH)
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

const openAgent = (kind: AgentKind) =>
  Effect.gen(function* () {
    const db = yield* Database;
    const member = `user-${randomUUID()}`;
    yield* db.insert(user).values({ id: member, name: "Test User", email: `${member}@app.test` });
    yield* connectAgentApiKeys(member);
    const organizationId = yield* openWorkspace(member);
    yield* linkSlackInstallation({
      organizationId,
      teamId: TEAM,
      teamName: "Team",
      userId: member,
    });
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

    const chat = yield* readManagerChatPage(agent.userId, agent.id, { limit: 10 });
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

const sentToSlack = (agent: Agent, recording: Uint8Array) =>
  Effect.gen(function* () {
    const store = memoryBlobStore();
    const sent: Uint8Array[] = [];
    const blocks: unknown[] = [];

    const slack: SlackWebApi = (method, args) => {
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

    const answer = yield* runSendSlackMessage(
      { caller: { kind: AGENT_CALLER.AGENT, agent }, clientKey: randomUUID() },
      unparsedWire({ text: "Here it is.", channel: CHANNEL, files: [RECORDING_PATH] }),
      recordingSandbox(store, recording),
    ).pipe(
      Effect.provideService(SlackBot, slackBotOver(slack, transfer)),
      Effect.provide(store.layer),
    );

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
          kind === AGENT_KIND.MANAGER ? `/agent/${agent.id}/message/${line}` : `/agent/${agent.id}`;

        assert.match(JSON.stringify(blocks), new RegExp(`${opened}\\|Open in Vespin`));
        const [blobKey, ...others] = objects.keys();
        assert.deepEqual(others, []);
        assert.deepEqual(objects.get(blobKey ?? "")?.bytes, recording);
        assert.deepEqual(kept.blobKeys, [blobKey]);
        assert.deepEqual(shown, kept.ids);
        assert.deepEqual(kept.onChat, kind === AGENT_KIND.MANAGER ? kept.ids : []);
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
});

it.layer(getTestDB())("send_slack_message's chat line", (it) => {
  it.effect("a Manager's post moves its saidAt, so its chat reads as newly said", () =>
    Effect.gen(function* () {
      const manager = yield* openAgent(AGENT_KIND.MANAGER);
      yield* TestClock.setTime(POSTED_AT.getTime());

      const answer = yield* runSendSlackMessage(
        { caller: { kind: AGENT_CALLER.AGENT, agent: manager }, clientKey: randomUUID() },
        unparsedWire({ text: "Shipped.", channel: CHANNEL }),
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
});
