import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { posix } from "node:path";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { type Agent, createAgent } from "@repo/database/models/agent-store";
import { readConversationPicture } from "@repo/database/models/conversation-pictures";
import {
  MANAGER_CHAT_OUTCOME,
  readManagerChatPage,
  writeManagerChatMessage,
} from "@repo/database/models/manager-chat-messages";
import {
  claimSlackThreadChatRoot,
  linkSlackInstallation,
  recordSlackAgentThread,
} from "@repo/database/models/slack-installation-store";
import { storeWriter } from "@repo/database/models/writer";
import { attachmentBlobTombstone } from "@repo/database/schemas/attachment-blob-tombstone";
import { CONVERSATION_RUNTIME, SLACK_THREAD_ORIGIN } from "@repo/database/storage-vocabulary";
import { getTestDB, openWorkspace } from "@repo/database/testing";
import { AGENT_KIND } from "@repo/features/agent-wire";
import {
  CONVERSATION_MEDIA_TYPE,
  CONVERSATION_PICTURE_BOUNDS,
} from "@repo/features/conversation-picture-wire";
import { INBOX_ASK, INBOX_STATUS } from "@repo/features/inbox-wire";
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import type { WireBoundaryInput } from "@repo/wire";
import { m4aBytes, pngBytes } from "@repo/wire/testing";
import { Effect, Layer, Option } from "effect";
import { ACTION_RESULT_STATUS, unparsedWire } from "../../core.js";
import { agentInboxItemOfKey } from "../../inbox/inbox-store.js";
import { SlackBot, type SlackWebApi, slackBotOver } from "../../slack/slack-bot.js";
import { keepStoredPictures } from "../../storage/attachment-keeps.js";
import {
  BLOB_STORE_FAILURE,
  BLOB_STORE_OPERATION,
  BlobStore,
  BlobStoreFailure,
} from "../../storage/blob-store.js";
import { fakeAgentSessions } from "../../testing/agents-app-support.js";
import { type MemoryBlobStore, memoryBlobStore } from "../../testing/blob-store-fake.js";
import { openGithubUser } from "../../testing/github-app-fake.js";
import { AGENT_CALLER, type AgentCall } from "../agent-tools.js";
import { CODER } from "./bounds.js";
import type { InboxSandboxDoor } from "./inbox-image.js";
import { runSendToUser } from "./send-to-user-tool.js";
import { CODER_TOOL_SET } from "./tool-set.js";

const SCREENSHOT_PATH = "shots/form.png";

const NO_SLACK = slackBotOver(() => Effect.die("Slack was called"));

const sandboxWithScreenshot: InboxSandboxDoor = () =>
  Promise.resolve({
    checkout: CODER.CHECKOUT_PATH,
    readFile: ({ path }: { path: string }) => {
      if (path !== posix.resolve(CODER.CHECKOUT_PATH, SCREENSHOT_PATH)) {
        return Promise.resolve(null);
      }

      return Promise.resolve(
        new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(pngBytes(4, 3));
            controller.close();
          },
        }),
      );
    },
  });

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

const openManager = Effect.gen(function* () {
  const userId = yield* openGithubUser();

  const started = yield* createAgent(userId, {
    taskId: null,
    workspaceId: yield* openWorkspace(userId),
    idempotencyKey: randomUUID(),
    model: "anthropic/claude-opus-5.5",
    effort: "high",
    descriptionSnapshot: null,
    prompt: null,
    repository: null,
    runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
    kind: AGENT_KIND.MANAGER,
  });

  const agent: Agent = Option.getOrThrow(started).agent;

  return agent;
});

const transcriptFilled = (manager: Agent) =>
  keepStoredPictures(
    { userId: manager.userId, conversationId: manager.conversationId },
    Array.from(
      {
        length:
          CONVERSATION_PICTURE_BOUNDS.MAX_BYTES_PER_CONVERSATION /
          CONVERSATION_PICTURE_BOUNDS.MAX_BYTES,
      },
      () => ({
        stored: {
          id: randomUUID(),
          blobKey: randomUUID(),
          byteCount: CONVERSATION_PICTURE_BOUNDS.MAX_BYTES,
        },
        sha256: randomUUID(),
        contentType: CONVERSATION_MEDIA_TYPE.PNG,
        width: 4,
        height: 3,
      }),
    ),
  );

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

const sent = (manager: Agent, text: string, clientKey = randomUUID()) =>
  runSendToUser(callOf(manager, clientKey), unparsedWire({ text }), sandboxWithScreenshot).pipe(
    Effect.provideService(SlackBot, NO_SLACK),
  );

const WITH_SCREENSHOT = `The form now reads well.\n\n![The form](${SCREENSHOT_PATH})`;

const blobs = memoryBlobStore();

it.layer(Layer.merge(getTestDB(), blobs.layer))("chat_send's pictures", (it) => {
  it.effect("a picture sent once the transcript is full is posted with the message", () =>
    Effect.gen(function* () {
      const manager = yield* openManager;
      assert.ok(Option.isSome(yield* transcriptFilled(manager)));

      const posted = yield* sent(manager, WITH_SCREENSHOT);

      assert.equal(posted.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(posted));
      const chat = yield* readManagerChatPage(manager.userId, manager.id, { limit: 10 });
      assert.deepEqual(
        chat.map((line) => line.attachments.length),
        [1],
      );
    }),
  );

  it.effect("a picture keeps the place in the words it was written at", () =>
    Effect.gen(function* () {
      const manager = yield* openManager;

      const posted = yield* sent(
        manager,
        `Before.\n\n![The form](${SCREENSHOT_PATH} "The form")\n\nAfter.`,
      );

      assert.equal(posted.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(posted));
      const [line] = yield* readManagerChatPage(manager.userId, manager.id, { limit: 10 });
      assert.equal(line?.text, "Before.\n\n\n\nAfter.");

      assert.deepEqual(
        line?.attachments.map((file) => ("at" in file ? file.at : undefined)),
        [9],
      );
    }),
  );

  it.effect("a picture in a reply on a Slack-mirrored thread is shared in that Slack thread", () =>
    Effect.gen(function* () {
      const manager = yield* openManager;
      const thread = { channelId: "C0001", threadTs: "1700000000.000100" } as const;
      const completed: Readonly<Record<string, string>>[] = [];

      const api: SlackWebApi = (method, args) => {
        switch (method) {
          case "auth.test":
            return Effect.succeed({ ok: true, team_id: "T0001", team: "Team", user_id: "UBOT" });
          case "files.getUploadURLExternal":
            return Effect.succeed({
              ok: true,
              upload_url: "https://files.slack.test/upload",
              file_id: "F0001",
            });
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

      const transfer = { send: () => Effect.void, read: () => Effect.succeed(new Uint8Array()) };
      yield* linkSlackInstallation({
        organizationId: manager.organizationId,
        teamId: "T0001",
        teamName: "Team",
        userId: manager.userId,
      });
      yield* recordSlackAgentThread({
        organizationId: manager.organizationId,
        ...thread,
        agentId: manager.id,
        userId: manager.userId,
        origin: SLACK_THREAD_ORIGIN.START,
      });

      const root = yield* writeManagerChatMessage(manager.userId, {
        agentId: manager.id,
        id: "r0r0r0r0",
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
        root: "r0r0r0r0",
      });

      const posted = yield* runSendToUser(
        callOf(manager, randomUUID()),
        unparsedWire({ text: WITH_SCREENSHOT, thread_ts: "r0r0r0r0" }),
        sandboxWithScreenshot,
      ).pipe(Effect.provideService(SlackBot, slackBotOver(api, transfer)));

      assert.equal(posted.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(posted));
      assert.deepEqual(
        completed.map((args) => JSON.parse(args.files ?? "[]")),
        [[{ id: "F0001", title: "The form" }]],
      );
    }),
  );

  it.effect(
    "a retry of a message already sent, under the same call key, answers that message and rolls no picture off",
    () =>
      Effect.gen(function* () {
        const manager = yield* openManager;
        const clientKey = randomUUID();
        const first = yield* sent(manager, "The form now reads well.", clientKey);
        assert.equal(first.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(first));
        const filled = yield* transcriptFilled(manager);
        assert.ok(Option.isSome(filled));

        const again = yield* sent(manager, WITH_SCREENSHOT, clientKey);

        assert.equal(again.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(again));
        assert.equal(again.message_id, first.message_id);

        const kept = yield* Effect.forEach(filled.value, (picture) =>
          Effect.map(readConversationPicture(manager.conversationId, picture.id), Option.isSome),
        );

        assert.ok(kept.every(Boolean), "every picture the transcript kept is still kept");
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
          unparsedWire({ text: WITH_SCREENSHOT }),
          selfUploadingSandbox(store),
        ).pipe(Effect.provideService(SlackBot, NO_SLACK), Effect.provide(store.layer));

        assert.equal(posted.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(posted));
        assert.equal(store.objects.size, 1);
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
          unparsedWire({ text: WITH_SCREENSHOT }),
          selfUploadingSandbox(store, m4aBytes()),
        ).pipe(Effect.provideService(SlackBot, NO_SLACK), copyRefused, Effect.provide(store.layer));

        assert.equal(posted.status, ACTION_RESULT_STATUS.REJECTED, JSON.stringify(posted));
        const chat = yield* readManagerChatPage(manager.userId, manager.id, { limit: 10 });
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

const asked = (manager: Agent, fields: Record<string, WireBoundaryInput>) =>
  runSendToUser(callOf(manager, randomUUID()), unparsedWire(fields), sandboxWithScreenshot).pipe(
    Effect.provideService(SlackBot, NO_SLACK),
  );

const QUEUE_ASK = {
  type: INBOX_ASK.DECIDE,
  options: [{ label: "Postgres outbox" }, { label: "Redis" }],
} as const;

const REGION_ASK = {
  type: INBOX_ASK.DECIDE,
  options: [{ label: "us-east" }, { label: "eu-west" }],
} as const;

it.layer(Layer.merge(getTestDB(), blobs.layer))("chat_send's asks", (it) => {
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
          thread_ts: queueKey,
          ask: REGION_ASK,
        });

        assert.equal(beside.status, ACTION_RESULT_STATUS.REJECTED, JSON.stringify(beside));
        assert.match(String(beside.reason), /Which queue sends the invitation emails\?/u);
        assert.match(String(beside.reason), new RegExp(queueKey, "u"));
        const chat = yield* readManagerChatPage(manager.userId, manager.id, { limit: 10 });
        assert.equal(chat.length, 1, "the refused ask wrote no chat line");
        const standing = yield* agentInboxItemOfKey(poster, queueKey);
        assert.equal(Option.getOrThrow(standing).status, INBOX_STATUS.OPEN);

        const folded = yield* asked(manager, {
          text: "Which queue sends the invitation emails, and which region hosts it?",
          thread_ts: queueKey,
          ask: { type: INBOX_ASK.ANSWER },
          replaces: queueKey,
        });

        assert.equal(folded.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(folded));
        const replaced = yield* agentInboxItemOfKey(poster, queueKey);
        assert.equal(Option.getOrThrow(replaced).status, INBOX_STATUS.CLOSED);
      }),
  );
});
