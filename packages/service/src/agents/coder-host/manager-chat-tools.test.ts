import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { markAgentRead } from "@repo/database/models/agent-chat-reads";
import type { Agent } from "@repo/database/models/agent-store";
import {
  MANAGER_CHAT_OUTCOME,
  managerChatIdsOf,
  readManagerChatMessage,
  writeManagerChatMessage,
} from "@repo/database/models/manager-chat-messages";
import {
  claimSlackThreadChatRoot,
  linkSlackInstallation,
  recordSlackAgentThread,
} from "@repo/database/models/slack-installation-store";
import { storeWriter } from "@repo/database/models/writer";
import { agentTable } from "@repo/database/schemas/agent";
import { agentRead } from "@repo/database/schemas/agent-read";
import { inboxItem } from "@repo/database/schemas/inbox";
import { inboxMessage } from "@repo/database/schemas/inbox-message";
import { MESSAGE_SENDER, SLACK_THREAD_ORIGIN } from "@repo/database/storage-vocabulary";
import {
  getTestDB,
  openAccount,
  openInboxItem,
  openManagerAgent,
  openWorkspace,
} from "@repo/database/testing";
import { VOICE_SPEAKER } from "@repo/features/agent-wire";
import { INBOX_APPROVAL_OPTION, INBOX_ASK, INBOX_ASK_STATUS } from "@repo/features/inbox-wire";
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import { and, eq } from "drizzle-orm";
import { Effect, Layer, Option } from "effect";
import { ACTION_RESULT_STATUS, unparsedWire } from "../../core.js";
import { openAsksInThread } from "../../inbox/inbox-store.js";
import { SlackBot, type SlackWebApi, slackBotOver } from "../../slack/slack-bot.js";
import { postChatReplyToSlack, redrawChatAskInSlack } from "../../slack/slack-chat-mirror.js";
import { runSendSlackMessage } from "../../slack/slack-message-tool.js";
import { fakeAgentSessions } from "../../testing/agents-app-support.js";
import { memoryBlobStore } from "../../testing/blob-store-fake.js";
import { slackFileTransferFake } from "../../testing/slack-file-transfer-fake.js";
import { AGENT_CALLER, type AgentCall } from "../agent-tools.js";
import { runEditChat, runReadChatThread } from "./manager-chat-tools.js";
import { CODER_TOOL_SET } from "./tool-set.js";

const SAID_AT = new Date("2026-12-09T12:00:00Z");

const READ_AT = new Date("2026-12-09T12:05:00Z");

const ASK = {
  type: INBOX_ASK.DECIDE,
  options: [{ label: INBOX_APPROVAL_OPTION.APPROVE }, { label: INBOX_APPROVAL_OPTION.DECLINE }],
  status: INBOX_ASK_STATUS.OPEN,
} as const;

const callOf = (caller: Agent): AgentCall => {
  const agentSessions = fakeAgentSessions().agentSessions("deployment");

  return {
    caller: { kind: AGENT_CALLER.AGENT, agent: caller },
    agentSessions,
    agentSessionsAs: () => agentSessions,
    writer: storeWriter({ tools: CODER_TOOL_SET }),
    clientKey: randomUUID(),
  };
};

const openChat = Effect.gen(function* () {
  const owner = yield* openAccount;
  const workspaceId = yield* openWorkspace(owner);
  const manager = yield* openManagerAgent(owner, workspaceId);

  return { owner, workspaceId, manager };
});

const written = (
  manager: Agent,
  id: string,
  from: { readonly person: string } | undefined,
  inReplyTo: string | null = null,
) =>
  Effect.gen(function* () {
    const outcome = yield* writeManagerChatMessage(manager.userId, {
      agentId: manager.id,
      id,
      clientKey: randomUUID(),
      authorKind: from === undefined ? MANAGER_CHAT_AUTHOR.AGENT : MANAGER_CHAT_AUTHOR.PERSON,
      authorUserId: from?.person ?? null,
      authorName: from === undefined ? "Product" : "Ada Lovelace",
      text: "On it",
      attachments: [],
      inReplyTo,
      broadcast: false,
      turnId: null,
      lineId: null,
      now: SAID_AT,
    });

    assert.equal(outcome.status, MANAGER_CHAT_OUTCOME.DONE);
  });

const SLACK_THREAD = { channelId: "C0001", threadTs: "1700000000.000100" } as const;

interface SlackCall {
  readonly method: string;
  readonly args: Readonly<Record<string, string>>;
}

const recordedSlack = (calls: SlackCall[]): SlackWebApi => {
  return (method, args) => {
    calls.push({ method, args });

    const posts = calls.filter((call) => call.method === "chat.postMessage").length;

    switch (method) {
      case "chat.postMessage":
        return Effect.succeed({ ok: true, channel: args.channel, ts: `1700000000.00020${posts}` });
      case "auth.test":
        return Effect.succeed({ ok: true, team_id: "T0001", team: "Team", user_id: "UBOT" });
      case "conversations.list":
        return Effect.succeed({
          ok: true,
          channels: [{ id: SLACK_THREAD.channelId, name: "release", is_member: true }],
        });
      default:
        return Effect.succeed({ ok: true });
    }
  };
};

const edited = (
  manager: Agent,
  messageId: string,
  slack = slackBotOver(undefined),
  text = "On it now",
) =>
  runEditChat(callOf(manager), unparsedWire({ message_id: messageId, text })).pipe(
    Effect.provide(Layer.succeed(SlackBot, slack)),
  );

it.layer(getTestDB())("chat_edit", (it) => {
  it.effect("a Manager edits its own message without marking its chat unread", () =>
    Effect.gen(function* () {
      const db = yield* Database;
      const { owner, manager } = yield* openChat;
      yield* written(manager, "a1b2c3d4", undefined);
      yield* db.update(agentTable).set({ saidAt: SAID_AT }).where(eq(agentTable.id, manager.id));
      yield* markAgentRead(owner, manager.id, READ_AT);

      const answer = yield* edited(manager, "a1b2c3d4");

      const [read] = yield* db
        .select({ saidAt: agentTable.saidAt, readThrough: agentRead.readThrough })
        .from(agentTable)
        .innerJoin(
          agentRead,
          and(eq(agentRead.agentId, agentTable.id), eq(agentRead.userId, owner)),
        )
        .where(eq(agentTable.id, manager.id));

      const message = yield* readManagerChatMessage(owner, manager.id, "a1b2c3d4");

      assert.deepEqual(
        {
          status: answer.status,
          text: Option.map(message, (each) => each.text),
          edited: Option.map(message, (each) => each.editedAt !== null),
          read,
        },
        {
          status: ACTION_RESULT_STATUS.ACCEPTED,
          text: Option.some("On it now"),
          edited: Option.some(true),
          read: { saidAt: SAID_AT, readThrough: READ_AT },
        },
      );
    }),
  );

  it.effect("a Manager cannot edit a member's message", () =>
    Effect.gen(function* () {
      const { owner, manager } = yield* openChat;
      yield* written(manager, "0f0f0f0f", { person: owner });

      const answer = yield* edited(manager, "0f0f0f0f");
      const message = yield* readManagerChatMessage(owner, manager.id, "0f0f0f0f");

      assert.equal(answer.status, ACTION_RESULT_STATUS.REJECTED);
      assert.deepEqual(
        Option.map(message, (each) => each.text),
        Option.some("On it"),
      );
    }),
  );

  it.effect(
    "an edit that embeds a picture its message's words do not hold is refused, naming the embed",
    () =>
      Effect.gen(function* () {
        const { owner, manager } = yield* openChat;
        yield* written(manager, "5e5e5e5e", undefined);
        const shown = "24bbcefb-9098-4727-b35a-5d62f6557742";

        const answer = yield* edited(
          manager,
          "5e5e5e5e",
          slackBotOver(undefined),
          `On it now\n\n![Before: the withdrawn card](${shown} "Before")`,
        );

        const message = yield* readManagerChatMessage(owner, manager.id, "5e5e5e5e");

        expect({
          status: answer.status,
          namesEmbed: String(answer.reason).includes(shown),
          text: Option.map(message, (each) => each.text),
        }).toEqual({
          status: ACTION_RESULT_STATUS.REJECTED,
          namesEmbed: true,
          text: Option.some("On it"),
        });
      }),
  );

  it.effect(
    "a Manager edits the words of its message while its ask is open and once it is answered, leaving the ask as sent",
    () =>
      Effect.gen(function* () {
        const db = yield* Database;
        const { owner, workspaceId, manager } = yield* openChat;
        yield* written(manager, "a1a1a1a1", undefined);
        const itemId = yield* openInboxItem(owner, workspaceId, null, manager.id, true);

        const [asking] = yield* db
          .update(inboxMessage)
          .set({ itemId, itemText: "On it", ask: ASK })
          .where(and(eq(inboxMessage.agentId, manager.id), eq(inboxMessage.chatId, "a1a1a1a1")))
          .returning({ id: inboxMessage.id });

        yield* db
          .update(inboxItem)
          .set({ key: "a1a1a1a1", openAskMessageId: asking?.id ?? null })
          .where(eq(inboxItem.id, itemId));

        const whileOpen = yield* edited(manager, "a1a1a1a1");
        const inInbox = yield* openAsksInThread({ userId: owner, agentId: manager.id }, "a1a1a1a1");

        const settled = { ...ASK, status: INBOX_ASK_STATUS.ANSWERED };
        yield* db
          .update(inboxMessage)
          .set({ ask: settled })
          .where(eq(inboxMessage.id, asking?.id ?? ""));

        const onceAnswered = yield* edited(manager, "a1a1a1a1", undefined, "Shipping it");
        const message = yield* readManagerChatMessage(owner, manager.id, "a1a1a1a1");

        const [stood] = yield* db
          .select({ ask: inboxMessage.ask })
          .from(inboxMessage)
          .where(eq(inboxMessage.id, asking?.id ?? ""));

        assert.deepEqual(
          {
            whileOpen: whileOpen.status,
            inInbox: inInbox.map((each) => each.text),
            onceAnswered: onceAnswered.status,
            words: Option.map(message, (each) => each.text),
            ask: stood?.ask,
          },
          {
            whileOpen: ACTION_RESULT_STATUS.ACCEPTED,
            inInbox: ["On it now"],
            onceAnswered: ACTION_RESULT_STATUS.ACCEPTED,
            words: Option.some("Shipping it"),
            ask: settled,
          },
        );
      }),
  );

  it.effect("a Manager edits its message that has replies, but not a line spoken on a call", () =>
    Effect.gen(function* () {
      const { owner, manager } = yield* openChat;
      yield* written(manager, "b2b2b2b2", undefined);
      yield* written(manager, "c3c3c3c3", { person: owner }, "b2b2b2b2");
      const lineKey = randomUUID();
      const [spokenId = lineKey] = managerChatIdsOf(lineKey);

      const write = yield* storeWriter({ tools: CODER_TOOL_SET });
      yield* write.recordVoiceLine(
        { userId: owner, conversationId: manager.conversationId },
        {
          key: lineKey,
          callId: randomUUID(),
          speaker: VOICE_SPEAKER.VOICE,
          text: "On it",
          sender: { kind: MESSAGE_SENDER.MEMBER, userId: owner },
        },
      );

      const replied = yield* edited(manager, "b2b2b2b2");
      const spoken = yield* edited(manager, spokenId);

      const words = yield* Effect.forEach(["b2b2b2b2", spokenId], (id) =>
        Effect.map(readManagerChatMessage(owner, manager.id, id), (message) =>
          Option.map(message, (each) => each.text),
        ),
      );

      assert.deepEqual(
        { replied: replied.status, spoken: spoken.status, words },
        {
          replied: ACTION_RESULT_STATUS.ACCEPTED,
          spoken: ACTION_RESULT_STATUS.REJECTED,
          words: [Option.some("On it now"), Option.some("On it")],
        },
      );
    }),
  );

  it.effect(
    "a member's reply carrying a video kept by upload is shared in its Slack thread from storage",
    () =>
      Effect.gen(function* () {
        const { owner, workspaceId, manager } = yield* openChat;
        const calls: SlackCall[] = [];
        const completed: unknown[] = [];
        const sent: number[] = [];
        const blobs = memoryBlobStore();
        const video = new Uint8Array(6_000_000);

        const api: SlackWebApi = (method, args) => {
          switch (method) {
            case "files.getUploadURLExternal":
              return Effect.succeed({
                ok: true,
                upload_url: "https://files.slack.test/1",
                file_id: "F1",
              });
            case "files.completeUploadExternal":
              completed.push(JSON.parse(args.files ?? "[]"));

              return Effect.succeed({ ok: true, files: [{ id: "F1" }] });
            case "files.info":
              return Effect.succeed({
                ok: true,
                file: {
                  shares: { public: { [SLACK_THREAD.channelId]: [{ ts: "1700000000.000300" }] } },
                },
              });
            default:
              return recordedSlack(calls)(method, args);
          }
        };

        const transfer = slackFileTransferFake({}, (_url, body) =>
          Effect.sync(() => void sent.push(body.byteCount)),
        );

        yield* linkSlackInstallation({
          organizationId: workspaceId,
          teamId: "T0001",
          teamName: "Team",
          userId: owner,
        });
        yield* recordSlackAgentThread({
          organizationId: workspaceId,
          ...SLACK_THREAD,
          agentId: manager.id,
          userId: owner,
          origin: SLACK_THREAD_ORIGIN.START,
        });
        yield* written(manager, "r0r0r0r0", { person: owner });
        yield* claimSlackThreadChatRoot({
          organizationId: workspaceId,
          ...SLACK_THREAD,
          agentId: manager.id,
          root: "r0r0r0r0",
        });
        blobs.objects.set("attachments/kept-video", {
          bytes: video,
          contentType: "video/mp4",
          etag: '"1"',
        });

        yield* postChatReplyToSlack(manager, "r0r0r0r0", "Watch the recording.", {
          member: "Ada Lovelace",
          attachments: [
            {
              name: "recording.mov",
              mediaType: "video/mp4",
              data: "",
              stored: {
                id: "kept-video",
                blobKey: "attachments/kept-video",
                byteCount: video.byteLength,
              },
            },
          ],
        }).pipe(
          Effect.provide(Layer.succeed(SlackBot, slackBotOver(api, transfer))),
          Effect.provide(blobs.layer),
        );

        assert.deepEqual(sent, [video.byteLength]);
        assert.deepEqual(completed, [[{ id: "F1", title: "recording.mov" }]]);
      }),
  );

  it.effect(
    "an edit of a Manager's reply posted in a Slack thread updates that Slack message, and a refused edit never reaches Slack",
    () =>
      Effect.gen(function* () {
        const { owner, workspaceId, manager } = yield* openChat;
        const calls: SlackCall[] = [];
        const slack = slackBotOver(recordedSlack(calls));
        yield* linkSlackInstallation({
          organizationId: workspaceId,
          teamId: "T0001",
          teamName: "Team",
          userId: owner,
        });
        yield* recordSlackAgentThread({
          organizationId: workspaceId,
          ...SLACK_THREAD,
          agentId: manager.id,
          userId: owner,
          origin: SLACK_THREAD_ORIGIN.START,
        });
        yield* written(manager, "r0r0r0r0", { person: owner });
        yield* claimSlackThreadChatRoot({
          organizationId: workspaceId,
          ...SLACK_THREAD,
          agentId: manager.id,
          root: "r0r0r0r0",
        });

        for (const id of ["a1b2c3d4", "e5f6a7b8"]) {
          yield* written(manager, id, undefined, "r0r0r0r0");
          yield* postChatReplyToSlack(manager, "r0r0r0r0", "On it", {
            manager: true,
            messageId: id,
          }).pipe(Effect.provide(Layer.succeed(SlackBot, slack)));
        }

        const posted = calls.length;
        yield* (yield* Database)
          .update(inboxMessage)
          .set({ growing: true })
          .where(and(eq(inboxMessage.agentId, manager.id), eq(inboxMessage.chatId, "e5f6a7b8")));

        const accepted = yield* edited(manager, "a1b2c3d4", slack);
        const refused = yield* edited(manager, "e5f6a7b8", slack);

        assert.deepEqual(
          {
            accepted: accepted.status,
            refused: refused.status,
            updates: calls
              .slice(posted)
              .flatMap(({ method, args }) =>
                method === "chat.update" ? [[args.channel, args.ts, args.text]] : [],
              ),
          },
          {
            accepted: ACTION_RESULT_STATUS.ACCEPTED,
            refused: ACTION_RESULT_STATUS.REJECTED,
            updates: [["C0001", "1700000000.000201", "On it now"]],
          },
        );
      }),
  );

  it.effect("an edited ask's Slack post keeps its edited mark once the ask settles", () =>
    Effect.gen(function* () {
      const db = yield* Database;
      const { owner, workspaceId, manager } = yield* openChat;
      const calls: SlackCall[] = [];
      const slack = slackBotOver(recordedSlack(calls));
      yield* linkSlackInstallation({
        organizationId: workspaceId,
        teamId: "T0001",
        teamName: "Team",
        userId: owner,
      });
      yield* recordSlackAgentThread({
        organizationId: workspaceId,
        ...SLACK_THREAD,
        agentId: manager.id,
        userId: owner,
        origin: SLACK_THREAD_ORIGIN.START,
      });
      yield* written(manager, "r0r0r0r0", { person: owner });
      yield* claimSlackThreadChatRoot({
        organizationId: workspaceId,
        ...SLACK_THREAD,
        agentId: manager.id,
        root: "r0r0r0r0",
      });
      yield* written(manager, "a1b2c3d4", undefined, "r0r0r0r0");
      yield* postChatReplyToSlack(manager, "r0r0r0r0", "On it", {
        manager: true,
        messageId: "a1b2c3d4",
      }).pipe(Effect.provide(Layer.succeed(SlackBot, slack)));

      const askedRow = and(
        eq(inboxMessage.agentId, manager.id),
        eq(inboxMessage.chatId, "a1b2c3d4"),
      );

      const itemId = yield* openInboxItem(owner, workspaceId, null, manager.id, true);
      yield* db.update(inboxMessage).set({ itemId, itemText: "On it", ask: ASK }).where(askedRow);
      yield* db.update(inboxItem).set({ key: "a1b2c3d4" }).where(eq(inboxItem.id, itemId));

      yield* edited(manager, "a1b2c3d4", slack);
      yield* db
        .update(inboxMessage)
        .set({ ask: { ...ASK, status: INBOX_ASK_STATUS.ANSWERED } })
        .where(askedRow);
      const posted = calls.length;
      yield* redrawChatAskInSlack(itemId).pipe(Effect.provide(Layer.succeed(SlackBot, slack)));

      const redrawn = calls
        .slice(posted)
        .flatMap(({ method, args }) =>
          method === "chat.update" ? [[args.text, args.blocks?.includes("(edited)")]] : [],
        );

      assert.deepEqual(redrawn, [["On it now", true]]);
    }),
  );

  it.effect(
    "an edit of a Manager's top-level send_slack_message post updates that Slack message, keeping its Slack mentions and marking it edited",
    () =>
      Effect.gen(function* () {
        const { owner, workspaceId, manager } = yield* openChat;
        const calls: SlackCall[] = [];
        const slack = slackBotOver(recordedSlack(calls));
        const clientKey = randomUUID();
        const [chatId = clientKey] = managerChatIdsOf(clientKey);
        yield* linkSlackInstallation({
          organizationId: workspaceId,
          teamId: "T0001",
          teamName: "Team",
          userId: owner,
        });

        const sent = yield* runSendSlackMessage(
          { caller: { kind: AGENT_CALLER.AGENT, agent: manager }, clientKey },
          unparsedWire({ text: "On it", channel: SLACK_THREAD.channelId }),
          () => Promise.reject(new Error("the sandbox was opened")),
        ).pipe(Effect.provide(Layer.succeed(SlackBot, slack)));

        const posted = calls.length;
        const answer = yield* edited(manager, chatId, slack, "On it <@U0002>");

        assert.deepEqual(
          {
            sent: sent.status,
            edited: answer.status,
            updates: calls
              .slice(posted)
              .flatMap(({ method, args }) =>
                method === "chat.update"
                  ? [[args.channel, args.ts, args.text, JSON.parse(args.blocks ?? "null")]]
                  : [],
              ),
          },
          {
            sent: ACTION_RESULT_STATUS.ACCEPTED,
            edited: ACTION_RESULT_STATUS.ACCEPTED,
            updates: [
              [
                SLACK_THREAD.channelId,
                "1700000000.000201",
                "On it <@U0002>",
                [
                  { type: "markdown", text: "On it <@U0002>" },
                  { type: "context", elements: [{ type: "mrkdwn", text: "(edited)" }] },
                ],
              ],
            ],
          },
        );
      }),
  );
});

it.layer(getTestDB())("chat_read_thread", (it) => {
  it.effect(
    "names the id of each picture or video a message embeds, which read_comments takes",
    () =>
      Effect.gen(function* () {
        const { manager } = yield* openChat;
        const video = randomUUID();

        const outcome = yield* writeManagerChatMessage(manager.userId, {
          agentId: manager.id,
          id: "c7208bf1",
          clientKey: randomUUID(),
          authorKind: MANAGER_CHAT_AUTHOR.AGENT,
          authorUserId: null,
          authorName: "Product",
          text: "Here is the flow.",
          attachments: [
            { id: video, mediaType: "video/mp4", caption: "Onboarding flow", byteCount: 1_024 },
            { name: "notes.txt", mediaType: "text/plain", url: "" },
          ],
          inReplyTo: null,
          broadcast: false,
          turnId: null,
          lineId: null,
          now: SAID_AT,
        });

        expect(outcome.status).toBe(MANAGER_CHAT_OUTCOME.DONE);

        const read = yield* runReadChatThread(
          callOf(manager),
          unparsedWire({ message_id: "c7208bf1", response_format: "concise" }),
        );

        expect(read).toMatchObject({
          status: ACTION_RESULT_STATUS.ACCEPTED,
          messages: [
            {
              message_id: "c7208bf1",
              media: [{ id: video, type: "video/mp4", caption: "Onboarding flow" }],
            },
          ],
        });
      }),
  );
});
