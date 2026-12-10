import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { posix } from "node:path";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { createAgent } from "@repo/database/models/agent-store";
import { linkSlackInstallation } from "@repo/database/models/slack-installation-store";
import { createTask } from "@repo/database/models/task-store";
import { user } from "@repo/database/schemas/auth";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import { getTestDB, openWorkspace } from "@repo/database/testing";
import { AGENT_PAYER } from "@repo/features/agent-wire";
import { pngBytes } from "@repo/wire/testing";
import { Effect, Option } from "effect";
import { AGENT_CALLER } from "../agents/agent-tools.js";
import { CODER } from "../agents/coder-host/bounds.js";
import type { InboxSandboxDoor } from "../agents/coder-host/inbox-image.js";
import { ACTION_RESULT_STATUS, unparsedWire } from "../core.js";
import { connectAgentApiKeys } from "../testing/agent-credentials.js";
import { slackFileTransferFake } from "../testing/slack-file-transfer-fake.js";
import {
  SlackBot,
  SlackBotFailure,
  type SlackFileTransfer,
  type SlackWebApi,
  slackBotOver,
} from "./slack-bot.js";
import { runSendSlackMessage } from "./slack-message-tool.js";

const TEAM = "T0001";

const CHANNEL = "C0001";

const UPLOAD_URL = "https://files.slack.com/upload/v1/recording";

const RECORDING_PATH = "recordings/flow.png";

const SIX_MB = 6_000_000;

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

function paddedPng(byteCount: number): Uint8Array {
  const bytes = new Uint8Array(byteCount);
  bytes.set(pngBytes(4, 3));

  return bytes;
}

const sandboxHolding =
  (bytes: Uint8Array): InboxSandboxDoor =>
  () =>
    Promise.resolve({
      checkout: CODER.CHECKOUT_PATH,
      readFile: ({ path }: { path: string }) =>
        Promise.resolve(
          path === posix.resolve(CODER.CHECKOUT_PATH, RECORDING_PATH)
            ? new ReadableStream<Uint8Array>({
                start(controller) {
                  controller.enqueue(bytes);
                  controller.close();
                },
              })
            : null,
        ),
    });

const openAgent = Effect.gen(function* () {
  const db = yield* Database;
  const member = `user-${randomUUID()}`;
  yield* db.insert(user).values({ id: member, name: "Test User", email: `${member}@app.test` });
  yield* connectAgentApiKeys(member);
  const organizationId = yield* openWorkspace(member);
  yield* linkSlackInstallation({ organizationId, teamId: TEAM, teamName: "Team", userId: member });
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
    }),
  ).agent;
});

it.layer(getTestDB())("send_slack_message's files", (it) => {
  it.effect("a recording past the chat's 4 MB is shared to Slack whole", () =>
    Effect.gen(function* () {
      const agent = yield* openAgent;
      const recording = paddedPng(SIX_MB);
      const sent: Uint8Array[] = [];

      const transfer: SlackFileTransfer = {
        ...slackFileTransferFake(),
        send: (url, bytes) => Effect.sync(() => void (url === UPLOAD_URL && sent.push(bytes))),
        read: () => Effect.die("Slack's files were read"),
      };

      const answer = yield* runSendSlackMessage(
        {
          caller: { kind: AGENT_CALLER.AGENT, agent },
          clientKey: randomUUID(),
        },
        unparsedWire({ text: "Here it is.", channel: CHANNEL, files: [RECORDING_PATH] }),
        sandboxHolding(recording),
      ).pipe(Effect.provideService(SlackBot, slackBotOver(slackWithChannel, transfer)));

      assert.equal(answer.status, ACTION_RESULT_STATUS.ACCEPTED);
      assert.deepEqual(
        sent.map((bytes) => bytes.byteLength),
        [SIX_MB],
      );
    }),
  );
});
