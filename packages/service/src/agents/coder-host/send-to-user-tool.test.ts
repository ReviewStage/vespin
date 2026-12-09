import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { posix } from "node:path";
import { it } from "@effect/vitest";
import { type Agent, createAgent } from "@repo/database/models/agent-store";
import { readConversationPicture } from "@repo/database/models/conversation-pictures";
import { readManagerChatPage } from "@repo/database/models/manager-chat-messages";
import { storeWriter } from "@repo/database/models/writer";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import { getTestDB, openWorkspace } from "@repo/database/testing";
import { AGENT_KIND } from "@repo/features/agent-wire";
import {
  CONVERSATION_MEDIA_TYPE,
  CONVERSATION_PICTURE_BOUNDS,
} from "@repo/features/conversation-picture-wire";
import { pngBytes } from "@repo/wire/testing";
import { Effect, Layer, Option } from "effect";
import { ACTION_RESULT_STATUS, unparsedWire } from "../../core.js";
import { SlackBot, slackBotOver } from "../../slack/slack-bot.js";
import { keepStoredPictures } from "../../storage/attachment-keeps.js";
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
  (store: MemoryBlobStore): InboxSandboxDoor =>
  async () => ({
    ...(await sandboxWithScreenshot()),
    selfUpload: {
      probe: (_path, headBytes) => {
        const bytes = pngBytes(4, 3);

        return Promise.resolve({ size: bytes.byteLength, head: bytes.subarray(0, headBytes) });
      },
      upload: (_path, upload) =>
        Promise.resolve(
          store.acceptUpload(upload.url, upload.headers["x-content-type"] ?? "", pngBytes(4, 3)),
        ),
      uploadPhoneCopy: () => Promise.resolve(false),
    },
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
});
