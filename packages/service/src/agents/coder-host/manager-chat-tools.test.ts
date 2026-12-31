import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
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
import { attachment } from "@repo/database/schemas/attachment";
import { inboxItem } from "@repo/database/schemas/inbox";
import { inboxMessage } from "@repo/database/schemas/inbox-message";
import { MESSAGE_SENDER, SLACK_THREAD_ORIGIN } from "@repo/database/storage-vocabulary";
import {
  getTestDB,
  joinWorkspace,
  openAccount,
  openChiefOfStaff,
  openInboxItem,
  openManagerAgent,
  openPrivateManager,
  openWorkspace,
} from "@repo/database/testing";
import { VOICE_SPEAKER } from "@repo/features/agent-wire";
import { FEATURE_FLAG } from "@repo/features/feature-flags";
import { INBOX_ASK, INBOX_ASK_STATUS } from "@repo/features/inbox-wire";
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import { isRecord, isWireArray, type WireRecord } from "@repo/wire";
import { and, eq } from "drizzle-orm";
import { Effect, Layer, Option, Result } from "effect";
import { ACTION_RESULT_STATUS, unparsedWire } from "../../core.js";
import { openAsksInThread } from "../../inbox/inbox-store.js";
import { SlackBot, type SlackWebApi, slackBotOver } from "../../slack/slack-bot.js";
import { postChatReplyToSlack, redrawChatAskInSlack } from "../../slack/slack-chat-mirror.js";
import { runSendSlackMessage } from "../../slack/slack-message-tool.js";
import { fakeAgentSessions } from "../../testing/agents-app-support.js";
import { posthogConfigured, posthogServing } from "../../testing/posthog-flags.js";
import { AGENT_CALLER, type AgentCall } from "../agent-tools.js";
import { readForwards } from "./forwarded-messages.js";
import { runEditChat, runReadChatThread, runSearchChat } from "./manager-chat-tools.js";
import { CODER_TOOL_SET } from "./tool-set.js";

const SAID_AT = new Date("2026-12-09T12:00:00Z");

const READ_AT = new Date("2026-12-09T12:05:00Z");

const ASK = {
  type: INBOX_ASK.DECIDE,
  options: [{ label: "Approve" }, { label: "Decline" }],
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
    const outcome = yield* writeManagerChatMessage(yield* memberDb(manager.userId), {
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
  runEditChat(callOf(manager), unparsedWire({ message_id: messageId, text }), () =>
    Promise.reject(new Error("the sandbox was read")),
  ).pipe(Effect.provide(Layer.succeed(SlackBot, slack)));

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

      const message = yield* readManagerChatMessage(yield* memberDb(owner), manager.id, "a1b2c3d4");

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
      const message = yield* readManagerChatMessage(yield* memberDb(owner), manager.id, "0f0f0f0f");

      assert.equal(answer.status, ACTION_RESULT_STATUS.REJECTED);
      assert.deepEqual(
        Option.map(message, (each) => each.text),
        Option.some("On it"),
      );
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

        const message = yield* readManagerChatMessage(
          yield* memberDb(owner),
          manager.id,
          "a1a1a1a1",
        );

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
        Effect.map(
          Effect.flatMap(memberDb(owner), (db) => readManagerChatMessage(db, manager.id, id)),
          (message) => Option.map(message, (each) => each.text),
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
          teamUrl: "https://team.slack.com/",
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
        teamUrl: "https://team.slack.com/",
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
          teamUrl: "https://team.slack.com/",
          userId: owner,
        });

        const sent = yield* runSendSlackMessage(
          { caller: { kind: AGENT_CALLER.AGENT, agent: manager }, clientKey },
          unparsedWire({ text: "On it", channel: SLACK_THREAD.channelId, thread: "new" }),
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

        yield* (yield* Database).insert(attachment).values({
          id: video,
          conversationId: manager.conversationId,
          contentType: "video/mp4",
          sha256: "a".repeat(64),
          width: 640,
          height: 480,
          byteCount: 1_024,
          blobKey: "attachments/flow",
          createdAt: SAID_AT,
        });

        const outcome = yield* writeManagerChatMessage(yield* memberDb(manager.userId), {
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
          unparsedWire({ thread: "c7208bf1" }),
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
        expect(read).not.toHaveProperty("messages.0.at");

        const detailed = yield* runReadChatThread(
          callOf(manager),
          unparsedWire({ thread: "c7208bf1", response_format: "detailed" }),
        );

        expect(detailed).toMatchObject({
          messages: [{ at: SAID_AT.toISOString(), reply_count: 0 }],
        });
      }),
  );
});

it.layer(getTestDB())("chat_search across chats", (it) => {
  const turnForwarding = posthogServing(FEATURE_FLAG.MESSAGE_FORWARDING);

  const rowsOf = (answer: WireRecord): readonly WireRecord[] =>
    isWireArray(answer.messages) ? answer.messages.filter(isRecord) : [];

  const searched = (manager: Agent, filters: WireRecord, more: WireRecord = {}) =>
    runSearchChat(callOf(manager), unparsedWire({ keywords: "on it", filters, ...more }));

  const foundBy = (manager: Agent, filters: WireRecord) =>
    Effect.map(searched(manager, filters), (answer) => {
      assert.equal(answer.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(answer));

      return rowsOf(answer)
        .map((row) => String(row.message_id))
        .toSorted();
    });

  const openChats = Effect.gen(function* () {
    const { owner, workspaceId, manager: shared } = yield* openChat;
    const teammate = yield* openAccount;
    yield* joinWorkspace(workspaceId, teammate);
    const other = yield* openManagerAgent(teammate, workspaceId);
    const secret = yield* openPrivateManager(owner, workspaceId);
    const chief = yield* openChiefOfStaff(owner, workspaceId);
    const teammatesSecret = yield* openPrivateManager(teammate, workspaceId);
    const teammatesChief = yield* openChiefOfStaff(teammate, workspaceId);
    const elsewhere = yield* openManagerAgent(owner, yield* openWorkspace(owner));

    yield* written(shared, "shared00", undefined);
    yield* written(other, "other000", { person: teammate });
    yield* written(other, "other001", undefined, "other000");
    yield* written(secret, "secret00", undefined);
    yield* written(chief, "chief000", undefined);
    yield* written(teammatesSecret, "tsecret0", undefined);
    yield* written(teammatesChief, "tchief00", undefined);
    yield* written(elsewhere, "elsewher", undefined);

    return { shared, other, secret, chief, teammatesSecret, teammatesChief, elsewhere };
  });

  it.effect("finds only the messages of chats the calling Manager can open", () =>
    Effect.gen(function* () {
      const chats = yield* openChats;
      const { shared, other, secret, chief, elsewhere } = chats;
      const open = ["other000", "other001", "shared00"];

      expect(yield* foundBy(shared, {})).toEqual(["shared00"]);
      expect(yield* foundBy(shared, { in: "all" })).toEqual(open);
      expect(yield* foundBy(other, { in: "all" })).toEqual(open);
      expect(yield* foundBy(secret, { in: "all" })).toEqual([...open, "secret00"].toSorted());
      expect(yield* foundBy(chief, { in: "all" })).toEqual(
        [...open, "chief000", "secret00"].toSorted(),
      );
      expect(yield* foundBy(elsewhere, { in: "all" })).toEqual(["elsewher"]);

      expect(yield* foundBy(shared, { in: other.id })).toEqual(["other000", "other001"]);
      expect(yield* foundBy(shared, { in: "all", from: "me" })).toEqual(["shared00"]);
      expect(yield* foundBy(shared, { in: other.id, from: "me" })).toEqual([]);
      expect(yield* foundBy(shared, { in: "all", from: "product" })).toEqual([
        "other001",
        "shared00",
      ]);

      for (const closed of [
        secret,
        chief,
        chats.teammatesSecret,
        chats.teammatesChief,
        elsewhere,
        { id: randomUUID() },
        { id: "no-id" },
      ]) {
        const answer = yield* searched(shared, { in: closed.id });
        expect(answer.status).toBe(ACTION_RESULT_STATUS.REJECTED);
        expect(answer.reason).toContain(`${closed.id} is no Manager whose chat you can open`);
      }

      for (const closed of [chats.teammatesSecret, chats.teammatesChief]) {
        const answer = yield* searched(chief, { in: closed.id });
        expect(answer.status).toBe(ACTION_RESULT_STATUS.REJECTED);
      }
    }),
  );

  it.effect("names each result's Manager and a link that forward and chat_read_thread take", () =>
    Effect.gen(function* () {
      const { shared, other, secret } = yield* openChats;

      const [first, ...rest] = rowsOf(
        yield* searched(shared, { in: `https://vespin.dev/acme/agent/${other.id}` }),
      );

      expect(rest).toHaveLength(1);
      expect(first).toMatchObject({
        message_id: "other001",
        from: "Product",
        thread: "other000",
        manager: { id: other.id },
        link: expect.stringMatching(new RegExp(`/agent/${other.id}/message/other001$`, "u")),
      });

      const link = String(first?.link);
      turnForwarding(shared.userId, true);

      const forwarded = yield* readForwards(shared, [link]).pipe(Effect.provide(posthogConfigured));

      expect(Result.isSuccess(forwarded)).toBe(true);

      const thread = yield* runReadChatThread(callOf(shared), unparsedWire({ thread: link }));
      expect(rowsOf(thread).map((row) => [row.message_id, row.from])).toEqual([
        ["other000", "Ada Lovelace"],
        ["other001", "Product"],
      ]);

      const closed = yield* runReadChatThread(
        callOf(shared),
        unparsedWire({
          thread: `https://vespin.dev/acme/agent/${secret.id}/message/secret00`,
        }),
      );

      expect(closed.status).toBe(ACTION_RESULT_STATUS.REJECTED);
    }),
  );

  it.effect("pages by time across chats", () =>
    Effect.gen(function* () {
      const { shared } = yield* openChats;
      const paged = { sort: "timestamp", limit: 2 };
      const first = yield* searched(shared, { in: "all" }, paged);

      const second = yield* searched(
        shared,
        { in: "all" },
        { ...paged, cursor: first.next_cursor ?? "" },
      );

      const seen = [first, second].map((page) => rowsOf(page).map((row) => row.message_id));

      expect(seen).toEqual([["other001", "other000"], ["shared00"]]);
      expect(second.next_cursor).toBeUndefined();
    }),
  );
});
