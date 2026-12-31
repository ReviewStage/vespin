import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import type { LiveStatement } from "@repo/database/core/live-statement";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { LATER_SUBJECT } from "@repo/database/later-vocabulary";
import { createAgent } from "@repo/database/models/agent-store";
import { putLaterItem } from "@repo/database/models/later-items";
import {
  MANAGER_CHAT_OUTCOME,
  writeManagerChatMessage,
} from "@repo/database/models/manager-chat-messages";
import { pinManagerChat } from "@repo/database/models/manager-chat-pins";
import {
  MANAGER_CHAT_REACTION_OUTCOME,
  reactManagerChat,
} from "@repo/database/models/manager-chat-reactions";
import { closeToEveryone } from "@repo/database/models/manager-everyone-store";
import {
  markTargetRead,
  markTargetUnread,
  readReadState,
  readReadStates,
} from "@repo/database/models/read-state";
import {
  claimSlackThreadChatRoot,
  linkSlackInstallation,
  recordSlackAgentThread,
} from "@repo/database/models/slack-installation-store";
import type { SyncWindowRow } from "@repo/database/models/sync-log";
import { READ_STATE_TARGET, type ReadStateTargetKind } from "@repo/database/read-state-vocabulary";
import { agentTable } from "@repo/database/schemas/agent";
import { attachment } from "@repo/database/schemas/attachment";
import { user } from "@repo/database/schemas/auth";
import { inboxItem } from "@repo/database/schemas/inbox";
import { inboxItemRead } from "@repo/database/schemas/inbox-item-read";
import { inboxMessage } from "@repo/database/schemas/inbox-message";
import { laterItem } from "@repo/database/schemas/later-item";
import { managerChatPin } from "@repo/database/schemas/manager-chat-pin";
import { managerChatReaction } from "@repo/database/schemas/manager-chat-reaction";
import { readState } from "@repo/database/schemas/read-state";
import { slackAgentThread } from "@repo/database/schemas/slack-installation";
import {
  CONVERSATION_RUNTIME,
  INBOX_ATTACHMENT_KIND,
  SLACK_THREAD_ORIGIN,
} from "@repo/database/storage-vocabulary";
import { SyncListener } from "@repo/database/sync/listener";
import { TOPIC } from "@repo/database/sync/notification";
import type { SyncTable } from "@repo/database/sync/sync-table";
import {
  agentSync,
  attachmentSync,
  inboxItemSync,
  inboxMessageSync,
  laterItemSync,
  managerChatPinSync,
  managerChatReactionSync,
  readStateSync,
  slackAgentThreadSync,
  userSync,
} from "@repo/database/sync/tables";
import { getTestDB, joinManager, joinWorkspace, openWorkspace } from "@repo/database/testing";
import { AGENT_KIND } from "@repo/features/agent-wire";
import {
  INBOX_ASK,
  INBOX_REPLY,
  INBOX_STATUS,
  INBOX_WIRE_VERSION,
} from "@repo/features/inbox-wire";
import {
  MANAGER_CHAT_AUTHOR,
  MANAGER_CHAT_INTENT,
  type ManagerChatIntent,
} from "@repo/features/manager-chat-live";
import {
  MANAGER_CHAT_PINS_READ,
  MANAGER_THREADS_CLAIMS,
  MANAGER_THREADS_PAGE,
  MANAGER_THREADS_READ,
  managerChatPinsOf,
  managerThreadsPageOf,
  threadClaimsReader,
} from "@repo/features/manager-threads-live";
import { MANAGER_CHAT_PIN_ROWS_READ, MANAGER_THREAD_ROWS_READ } from "@repo/features/messages-live";
import { unreadThroughOf } from "@repo/features/read-mark";
import { and, eq } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";
import { Effect, Option, Result, Schema } from "effect";
import { SqlClient } from "effect/sql";
import {
  answerInboxAsk,
  closeInboxItemAsMember,
  INBOX_ASK_ANSWER,
  markedThreadIds,
  markInboxItemRead,
  markInboxItemSeen,
  markInboxItemUnread,
  markInboxItemUnreadFrom,
  memberAgentInboxItems,
  postInboxThread,
} from "../../inbox/inbox-store.js";
import { markInboxAndThreadsRead } from "../../inbox/manager-threads.js";
import { type SyncMoved, syncMovedOf } from "../../sync/live-query.js";
import { memoryBlobStore } from "../../testing/blob-store-fake.js";
import { mostLoopsOf, runLive } from "../../testing/live-statement.js";
import { changesSent, wakes } from "../../testing/sync-wakes.js";
import {
  managerChatPinRowsRead,
  managerChatPinsRead,
  managerThreadRowsRead,
  managerThreadsRead,
} from "./manager-threads.js";

const at = (minutes: number) => new Date(Date.UTC(2026, 10, 24, 12, minutes));

const openAccount = (name: string) =>
  Effect.gen(function* () {
    const db = yield* Database;
    const id = `user-${randomUUID()}`;
    yield* db.insert(user).values({ id, name, email: `${id}@app.test` });

    return id;
  });

const openManager = (userId: string, workspaceId: string) =>
  Effect.gen(function* () {
    const started = yield* createAgent(userId, {
      taskId: null,
      workspaceId,
      idempotencyKey: randomUUID(),
      model: "anthropic/claude-opus-5.5",
      effort: "high",
      repository: null,
      descriptionSnapshot: null,
      prompt: null,
      runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
      kind: AGENT_KIND.MANAGER,
    });

    return Option.getOrThrow(started).agent.id;
  });

const say = (
  userId: string,
  agentId: string,
  text: string,
  minutes: number,
  inReplyTo: string | null = null,
  intent: ManagerChatIntent | null = null,
) =>
  Effect.gen(function* () {
    const outcome = yield* writeManagerChatMessage(yield* memberDb(userId), {
      agentId,
      id: randomUUID().slice(0, 8),
      clientKey: randomUUID(),
      authorKind: MANAGER_CHAT_AUTHOR.PERSON,
      authorUserId: userId,
      authorName: "Someone",
      text,
      attachments: [],
      inReplyTo,
      broadcast: false,
      intent,
      turnId: null,
      lineId: null,
      now: at(minutes),
    });

    assert.equal(outcome.status, MANAGER_CHAT_OUTCOME.DONE);

    return outcome.message.id;
  });

const messageRowOf = (agentId: string, chatId: string) =>
  Effect.gen(function* () {
    const db = yield* Database;

    const [row] = yield* db
      .select({ id: inboxMessage.id })
      .from(inboxMessage)
      .where(and(eq(inboxMessage.agentId, agentId), eq(inboxMessage.chatId, chatId)));

    return row?.id ?? null;
  });

const askKeyedBy = (
  starterId: string,
  workspaceId: string,
  agentId: string,
  messageId: string,
  addresseeId: string,
  answered?: { readonly by: string },
) =>
  Effect.gen(function* () {
    const db = yield* Database;

    const [item] = yield* db
      .insert(inboxItem)
      .values({
        userId: starterId,
        organizationId: workspaceId,
        agentId,
        addresseeId,
        key: messageId,
        revision: 1,
        version: INBOX_WIRE_VERSION,
        title: "Ship it?",
        needsReply: false,
        status: answered === undefined ? INBOX_STATUS.OPEN : INBOX_STATUS.ANSWERED,
        answeredBy: answered?.by ?? null,
        openAskMessageId: answered === undefined ? yield* messageRowOf(agentId, messageId) : null,
        postedAt: at(30),
        updatedAt: at(30),
      })
      .returning({ id: inboxItem.id });

    return item?.id ?? "";
  });

const threadsAsked = (reader: string, claims: string) =>
  Effect.gen(function* () {
    const statements = Option.getOrThrow(
      managerThreadsRead.statements({ userId: reader, before: "", claims }),
    );

    const rows = yield* Schema.decodeUnknownEffect(MANAGER_THREADS_READ.rows)({
      threads: yield* runLive(statements.threads),
      messages: yield* runLive(statements.messages),
    });

    return managerThreadsPageOf(rows);
  });

const threadsOf = (reader: string) =>
  Effect.gen(function* () {
    const statements = Option.getOrThrow(
      managerThreadsRead.statements({
        userId: reader,
        before: "",
        claims: MANAGER_THREADS_CLAIMS.PINS,
      }),
    );

    const rows = yield* Schema.decodeUnknownEffect(MANAGER_THREADS_READ.rows)({
      threads: yield* runLive(statements.threads),
      messages: yield* runLive(statements.messages),
    });

    return managerThreadsPageOf(rows).threads;
  });

const pinnedOf = (reader: string, agentId: string) =>
  Effect.gen(function* () {
    const statements = Option.getOrThrow(
      managerChatPinsRead.statements({ userId: reader, id: agentId }),
    );

    const rows = yield* Schema.decodeUnknownEffect(MANAGER_CHAT_PINS_READ.rows)({
      threads: yield* runLive(statements.threads),
      messages: yield* runLive(statements.messages),
    });

    return managerChatPinsOf(rows).threads;
  });

const topicsOf = (reader: string) =>
  Effect.gen(function* () {
    const looked = managerThreadsRead.topics({
      userId: reader,
      before: "",
      claims: MANAGER_THREADS_CLAIMS.PINS,
    });

    return Effect.isEffect(looked) ? yield* looked : looked;
  });

it("a moved read mark names a thread only where it is a thread's", () => {
  const markOf = (targetKind: ReadStateTargetKind, scopeId: string): SyncWindowRow => ({
    table: readStateSync.name,
    key: [{ target_kind: targetKind, target_id: "a", scope_id: scopeId }],
    topics: [],
    reached: true,
  });

  const { MANAGER_CHAT_THREAD, ...unscoped } = READ_STATE_TARGET;
  const others = Object.values(unscoped).map((kind) => markOf(kind, ""));

  assert.deepEqual(markedThreadIds(syncMovedOf(others)), []);
  assert.deepEqual(
    markedThreadIds(syncMovedOf([...others, markOf(MANAGER_CHAT_THREAD, "release")])),
    ["release"],
  );
});

it.layer(getTestDB())("the Manager chat threads a member is in", (it) => {
  it.effect(
    "lists a Manager's pinned threads whole, newest pinned first, with an older pinned reply among the latest, and none to an outsider",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount("Dean Stratakos");
        const teammate = yield* openAccount("Charles Pan");
        const outsider = yield* openAccount("Someone Else");
        const workspace = yield* openWorkspace(owner);
        yield* joinWorkspace(workspace, teammate);
        const agentId = yield* openManager(owner, workspace);
        const thread = yield* say(owner, agentId, "Cut the release?", 0);
        const early = yield* say(owner, agentId, "Reply 1", 1, thread);

        for (const minutes of [2, 3, 4, 5])
          yield* say(owner, agentId, `Reply ${minutes}`, minutes, thread);

        const alone = yield* say(owner, agentId, "Standalone", 6);
        yield* say(owner, agentId, "Never pinned", 7);

        const pin = (userId: string, messageId: string, minutes: number) =>
          pinManagerChat(userId, {
            agentId,
            messageId,
            by: MANAGER_CHAT_AUTHOR.PERSON,
            pinned: true,
            now: at(minutes),
          });

        yield* pin(owner, alone, 20);
        yield* pin(teammate, early, 30);

        const pinned = yield* pinnedOf(teammate, agentId);

        assert.deepEqual(
          pinned.map((each) => [each.root.text, each.replyCount]),
          [
            ["Cut the release?", 5],
            ["Standalone", 0],
          ],
        );
        assert.deepEqual(
          pinned[0]?.replies.map((reply) => [reply.text, reply.pinnedByName ?? null]),
          [
            ["Reply 1", "Charles Pan"],
            ["Reply 3", null],
            ["Reply 4", null],
            ["Reply 5", null],
          ],
        );
        assert.deepEqual(yield* pinnedOf(outsider, agentId), []);
      }),
  );

  it.effect(
    "lists every reply since an open ask in a pinned thread, looking at none of the Manager's unpinned messages one by one",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount("Someone");
        const workspace = yield* openWorkspace(owner);
        const agentId = yield* openManager(owner, workspace);
        const sql = yield* SqlClient.SqlClient;
        const thread = yield* say(owner, agentId, "Cut the release?", 0);
        yield* say(owner, agentId, "Before the ask", 1, thread);
        const asked = yield* say(owner, agentId, "Ship it?", 2, thread);

        for (const minutes of [3, 4, 5, 6, 7])
          yield* say(owner, agentId, `Reply ${minutes}`, minutes, thread);

        yield* askKeyedBy(owner, workspace, agentId, asked, owner);

        yield* pinManagerChat(owner, {
          agentId,
          messageId: thread,
          by: MANAGER_CHAT_AUTHOR.PERSON,
          pinned: true,
          now: at(20),
        });

        const unpinned = 2000;

        yield* sql.unsafe(
          `insert into inbox_message (author, user_id, author_name, text, agent_id, chat_id, thread_root, client_key, created_at)
           select 'member', $1, 'Someone', 'Unpinned', $2::uuid, 'unpinned-' || n, case when n >= 20 then 'unpinned-' || (n % 20) end, 'unpinned-' || n, now()
           from generate_series(0, $3::int - 1) as n order by n`,
          [owner, agentId, unpinned],
        );
        yield* sql.unsafe("analyze inbox_message, inbox_item, manager_chat_pin");

        const [pinned] = yield* pinnedOf(owner, agentId);

        assert.deepEqual(
          [...(pinned?.askedEarlier ?? []), ...(pinned?.replies ?? [])].map((reply) => reply.text),
          ["Ship it?", "Reply 3", "Reply 4", "Reply 5", "Reply 6", "Reply 7"],
        );

        const { messages } = Option.getOrThrow(
          managerChatPinsRead.statements({ userId: owner, id: agentId }),
        );

        const loops = yield* mostLoopsOf(messages);

        assert.ok(
          loops < 100,
          `one step of the read ran ${loops} times for a thread of 8 messages`,
        );
      }),
  );

  it.effect(
    "lists the threads they wrote in, are mentioned in, or are asked in, across their Managers, the latest active first, and none of a Manager they can't open",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount("Dean Stratakos");
        const reader = yield* openAccount("Charles Pan");
        const outsider = yield* openAccount("Someone Else");
        const workspace = yield* openWorkspace(owner);
        yield* joinWorkspace(workspace, reader);
        const first = yield* openManager(owner, workspace);
        const second = yield* openManager(owner, workspace);
        const elsewhere = yield* openManager(outsider, yield* openWorkspace(outsider));
        const mention = `[@Charles Pan](https://vespin.dev/stage/person/${reader})`;

        const wrote = yield* say(owner, first, "Wrote in", 0);
        yield* say(reader, first, "Reply 1", 1, wrote);

        for (const minutes of [2, 3, 4])
          yield* say(owner, first, `Reply ${minutes}`, minutes, wrote);

        const answer = yield* say(owner, first, "Approved", 14, wrote);
        const wroteAsk = yield* askKeyedBy(owner, workspace, first, wrote, owner, { by: owner });

        yield* (yield* Database)
          .update(inboxMessage)
          .set({
            itemId: wroteAsk,
            answers: { ask: randomUUID(), reply: INBOX_REPLY.ANSWERED },
          })
          .where(and(eq(inboxMessage.agentId, first), eq(inboxMessage.chatId, answer)));

        const mentioned = yield* say(owner, second, `Mentioned ${mention}`, 5);
        yield* say(owner, second, "Noted", 6, mentioned);
        const asked = yield* say(owner, second, "Asked", 7);
        const askedReply = yield* say(owner, second, "Can you approve?", 9, asked);
        yield* askKeyedBy(owner, workspace, second, askedReply, reader);
        const notIn = yield* say(owner, first, "Not in", 8);
        yield* say(owner, first, "Still not", 10, notIn);
        yield* say(reader, first, "No replies", 11);
        const hidden = yield* say(outsider, elsewhere, `Elsewhere ${mention}`, 12);
        yield* say(outsider, elsewhere, "Hidden", 13, hidden);

        const threads = yield* threadsOf(reader);

        assert.deepEqual(
          threads.map((thread) => [thread.agentId, thread.root.text, thread.replyCount]),
          [
            [second, "Asked", 1],
            [second, `Mentioned ${mention}`, 1],
            [first, "Wrote in", 4],
          ],
        );
        assert.deepEqual(
          threads.at(-1)?.replies.map((reply) => reply.text),
          ["Reply 2", "Reply 3", "Reply 4"],
        );
      }),
  );

  it.effect("a Slack thread claiming a root wakes the read of a member in its thread", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount("Dean Stratakos");
      const workspace = yield* openWorkspace(owner);
      const manager = yield* openManager(owner, workspace);
      const root = yield* say(owner, manager, "Ship the fix?", 0);
      yield* say(owner, manager, "Yes", 1, root);
      const slackThread = { organizationId: workspace, channelId: "C0001", threadTs: "1.1" };
      yield* linkSlackInstallation({
        organizationId: workspace,
        teamId: "T0001",
        teamName: "Team",
        teamUrl: "https://team.slack.com/",
        userId: owner,
      });
      yield* recordSlackAgentThread({
        ...slackThread,
        agentId: manager,
        userId: owner,
        origin: SLACK_THREAD_ORIGIN.START,
      });
      const watched = yield* topicsOf(owner);
      const listening = yield* (yield* SyncListener).listen;

      yield* claimSlackThreadChatRoot({ ...slackThread, agentId: manager, root });

      assert.ok(wakes(yield* changesSent(listening), watched), "the claim wakes the read");
      const [thread] = yield* threadsOf(owner);
      assert.equal(thread?.root.slackMirrored, true);
    }),
  );

  it.effect("a member's new name wakes a teammate's read of the pins they made, and is in it", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount("Dean Stratakos");
      const pinner = yield* openAccount("Charles Pan");
      const workspace = yield* openWorkspace(owner);
      yield* joinWorkspace(workspace, pinner);
      const agentId = yield* openManager(owner, workspace);
      const messageId = yield* say(owner, agentId, "Cut the release?", 0);

      yield* pinManagerChat(pinner, {
        agentId,
        messageId,
        by: MANAGER_CHAT_AUTHOR.PERSON,
        pinned: true,
        now: at(1),
      });

      const topics = managerChatPinsRead.topics({ userId: owner, id: agentId });
      const watched = Effect.isEffect(topics) ? yield* topics : topics;
      const listening = yield* (yield* SyncListener).listen;

      yield* (yield* Database).update(user).set({ name: "Charlie Pan" }).where(eq(user.id, pinner));

      assert.ok(wakes(yield* changesSent(listening), watched), "the new name wakes the read");
      const [thread] = yield* pinnedOf(owner, agentId);
      assert.equal(thread?.root.pinnedByName, "Charlie Pan");
    }),
  );

  it.effect("a reaction wakes the read of a member in its thread and is answered in it", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount("Dean Stratakos");
      const reader = yield* openAccount("Charles Pan");
      const workspace = yield* openWorkspace(owner);
      yield* joinWorkspace(workspace, reader);
      const manager = yield* openManager(owner, workspace);
      const root = yield* say(reader, manager, "Ship the fix?", 0);
      yield* say(owner, manager, "Yes", 1, root);
      const watched = yield* topicsOf(reader);
      const listening = yield* (yield* SyncListener).listen;

      const reacted = yield* reactManagerChat(owner, {
        agentId: manager,
        messageId: root,
        by: MANAGER_CHAT_AUTHOR.PERSON,
        kind: "thumbsup",
        emoji: "👍",
        reacted: true,
        now: at(2),
      });

      assert.equal(reacted.status, MANAGER_CHAT_REACTION_OUTCOME.DONE);
      assert.ok(wakes(yield* changesSent(listening), watched), "the reaction wakes the read");
      const [thread] = yield* threadsOf(reader);
      assert.deepEqual(
        thread?.root.reactions?.map((reaction) => [reaction.kind, reaction.count]),
        [["thumbsup", 1]],
      );
    }),
  );

  it.effect(
    "answers a renamed Manager's threads and pins to a member, and none to an outsider",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount("Dean Stratakos");
        const reader = yield* openAccount("Charles Pan");
        const outsider = yield* openAccount("Someone Else");
        const workspace = yield* openWorkspace(owner);
        yield* joinWorkspace(workspace, reader);
        const manager = yield* openManager(owner, workspace);
        const root = yield* say(reader, manager, "Ship the fix?", 0);
        yield* say(owner, manager, "Yes", 1, root);

        yield* pinManagerChat(owner, {
          agentId: manager,
          messageId: root,
          by: MANAGER_CHAT_AUTHOR.PERSON,
          pinned: true,
          now: at(2),
        });

        const db = yield* Database;
        yield* db.update(agentTable).set({ title: "Releases" }).where(eq(agentTable.id, manager));

        const renamed: SyncMoved = {
          keys: (table) => (table === agentSync ? [manager] : []),
          topics: () => [],
          named: () => [],
        };

        const answeredTo = (userId: string) =>
          Effect.gen(function* () {
            const rows = Option.getOrThrow(
              managerThreadRowsRead.delta?.statements(
                { userId, before: "", claims: MANAGER_THREADS_CLAIMS.PINS },
                renamed,
              ) ?? Option.none(),
            );

            const pins = Option.getOrThrow(
              managerChatPinRowsRead.delta?.statements({ userId, id: manager }, renamed) ??
                Option.none(),
            );

            const threads = yield* Schema.decodeUnknownEffect(MANAGER_THREAD_ROWS_READ.rows)({
              threads: yield* runLive(rows.threads),
              messages: yield* runLive(rows.messages),
              files: yield* runLive(rows.files),
            });

            const pinned = yield* Schema.decodeUnknownEffect(MANAGER_CHAT_PIN_ROWS_READ.rows)({
              threads: yield* runLive(pins.threads),
              messages: yield* runLive(pins.messages),
              files: yield* runLive(pins.files),
            });

            return {
              titles: [threads, pinned].map((answer) =>
                answer.threads.map((thread) => [thread.rootId, thread.managerTitle]),
              ),
              texts: [threads, pinned].flatMap((answer) =>
                answer.messages.map((message) => message.text),
              ),
            };
          });

        const answered = yield* answeredTo(reader);
        assert.deepEqual(answered.titles, [[[root, "Releases"]], [[root, "Releases"]]]);
        assert.deepEqual(answered.texts.toSorted(), ["Ship the fix?", "Yes"]);
        assert.deepEqual(yield* answeredTo(outsider), { titles: [[], []], texts: [] });
      }),
  );

  it.effect(
    "a move answers what the whole read has of its threads, each way one moves, alone and together, to a member of many threads, of few, and of a Manager they lost",
    () =>
      Effect.gen(function* () {
        const db = yield* Database;
        const large = yield* openAccount("Dean Stratakos");
        const medium = yield* openAccount("Charles Pan");
        const restricted = yield* openAccount("Someone Else");
        const reactor = yield* openAccount("Reactor");
        const workspace = yield* openWorkspace(large);

        for (const joined of [medium, restricted, reactor]) yield* joinWorkspace(workspace, joined);

        const open = yield* openManager(large, workspace);
        const closed = yield* openManager(large, workspace);

        const threadIn = (agentId: string, minutes: number, repliers: readonly string[]) =>
          Effect.gen(function* () {
            const root = yield* say(large, agentId, "Ship the fix?", minutes);
            let reply = root;

            for (const replier of repliers)
              reply = yield* say(replier, agentId, "Ship it", minutes, root);

            const rootRow = (yield* messageRowOf(agentId, root)) ?? "";

            return { root, rootRow, replyRow: (yield* messageRowOf(agentId, reply)) ?? "" };
          });

        const shared = [large, medium, restricted];
        const replied = yield* threadIn(open, 0, shared);
        const edited = yield* threadIn(open, 1, shared);
        const filed = yield* threadIn(open, 2, shared);
        const asked = yield* threadIn(open, 3, shared);
        const reacted = yield* threadIn(open, 4, shared);
        const pinned = yield* threadIn(open, 5, shared);
        const mirrored = yield* threadIn(open, 6, shared);
        const reminded = yield* threadIn(open, 7, shared);
        const read = yield* threadIn(open, 8, shared);

        for (let at = 0; at < MANAGER_THREADS_PAGE; at += 1)
          yield* threadIn(open, 10 + at, [large]);

        const lost = yield* threadIn(closed, 40, [large, restricted]);
        const lostBeside = yield* threadIn(closed, 41, [large, restricted]);
        yield* joinManager(closed, large);
        yield* closeToEveryone(closed);

        const item = yield* askKeyedBy(large, workspace, open, asked.root, large);

        const [file] = yield* db
          .insert(attachment)
          .values({
            inboxItemId: item,
            inboxMessageId: filed.replyRow,
            kind: INBOX_ATTACHMENT_KIND.MESSAGE,
            name: "icon.png",
            position: 0,
            contentType: "image/png",
            blobKey: "attachments/manager-threads-test",
            byteCount: 3,
            createdAt: at(30),
          })
          .returning({ id: attachment.id });

        yield* reactManagerChat(reactor, {
          agentId: open,
          messageId: reacted.root,
          by: MANAGER_CHAT_AUTHOR.PERSON,
          kind: "thumbsup",
          emoji: "👍",
          reacted: true,
          now: at(30),
        });
        yield* pinManagerChat(large, {
          agentId: open,
          messageId: pinned.root,
          by: MANAGER_CHAT_AUTHOR.PERSON,
          pinned: true,
          now: at(30),
        });

        const rowOf = (
          table: SyncTable,
          column: PgColumn,
          key: string,
          topics: SyncWindowRow["topics"] = [],
        ): SyncWindowRow => ({
          table: table.name,
          key: [{ [column.name]: key }],
          topics,
          reached: true,
        });

        const moves: readonly {
          readonly row: SyncWindowRow;
          readonly replied?: readonly string[];
          readonly marked?: readonly string[];
        }[] = [
          {
            row: rowOf(inboxMessageSync, inboxMessage.id, replied.replyRow),
            replied: [replied.root],
          },
          { row: rowOf(inboxMessageSync, inboxMessage.id, edited.rootRow), replied: [edited.root] },
          { row: rowOf(attachmentSync, attachment.id, file?.id ?? ""), replied: [filed.root] },
          { row: rowOf(inboxItemSync, inboxItem.id, item), replied: [asked.root] },
          {
            row: rowOf(managerChatReactionSync, managerChatReaction.messageId, reacted.root),
            replied: [reacted.root],
          },
          {
            row: rowOf(managerChatPinSync, managerChatPin.messageId, pinned.root),
            replied: [pinned.root],
          },
          {
            row: rowOf(slackAgentThreadSync, slackAgentThread.chatRoot, mirrored.root),
            replied: [mirrored.root],
          },
          { row: rowOf(userSync, user.id, reactor), replied: [reacted.root] },
          {
            row: rowOf(laterItemSync, laterItem.messageId, reminded.replyRow),
            marked: [reminded.root],
          },
          { row: rowOf(readStateSync, readState.scopeId, read.root), marked: [read.root] },
          { row: rowOf(readStateSync, readState.scopeId, pinned.root), marked: [pinned.root] },
          { row: rowOf(readStateSync, readState.scopeId, "") },
          {
            row: rowOf(agentSync, agentTable.id, closed, [
              [TOPIC.WORKSPACE_MANAGER_CHATS, workspace],
            ]),
            marked: [lost.root, lostBeside.root],
          },
          { row: rowOf(inboxMessageSync, inboxMessage.id, lost.replyRow), replied: [lost.root] },
        ];

        const alone = moves.map((move) => [move]);

        const together = [
          moves.filter((_, index) => index % 2 === 0),
          moves.filter((_, index) => index % 2 === 1),
          moves,
        ];

        const claims = MANAGER_THREADS_CLAIMS.PINS;

        const rowsOf = (statements: Record<"threads" | "messages" | "files", LiveStatement>) =>
          Effect.flatMap(
            Effect.all({
              threads: runLive(statements.threads),
              messages: runLive(statements.messages),
              files: runLive(statements.files),
            }),
            Schema.decodeUnknownEffect(MANAGER_THREAD_ROWS_READ.rows),
          );

        const wholeAt = (userId: string, before: string) =>
          rowsOf(Option.getOrThrow(managerThreadRowsRead.statements({ userId, before, claims })));

        const answered: number[] = [];

        for (const userId of [large, medium, restricted]) {
          const newest = yield* wholeAt(userId, "");
          const below = String(newest.threads[MANAGER_THREADS_PAGE - 1]?.latestSeq ?? "");
          const pages = below === "" ? [newest] : [newest, yield* wholeAt(userId, below)];

          const threads = new Map(
            pages.flatMap((page) => page.threads.map((row) => [row.rootId, row])),
          );

          const messages = new Map(
            pages.flatMap((page) => page.messages.map((row) => [row.id, row])),
          );

          const files = new Map(
            pages.flatMap((page) => page.files.map((row) => [row.attachmentId, row])),
          );

          answered.push(threads.size);

          for (const before of ["", String(threads.get(asked.root)?.latestSeq)]) {
            const shown = [...threads.values()]
              .filter((row) => before === "" || row.latestSeq < Number(before))
              .toSorted((one, other) => other.latestSeq - one.latestSeq);

            const windows = userId === large && before === "" ? [...alone, ...together] : together;

            for (const window of windows) {
              const moved = syncMovedOf(window.map(({ row }) => row));
              const byReply = new Set(window.flatMap((move) => move.replied ?? []));
              const touched = new Set([...byReply, ...window.flatMap((move) => move.marked ?? [])]);
              const expected = shown.filter((row) => touched.has(row.rootId));

              const drawn = new Set(
                expected.flatMap((row) =>
                  byReply.has(row.rootId) || (before === "" && threadClaimsReader(row))
                    ? [row.rootId]
                    : [],
                ),
              );

              const inDrawn = [...messages.values()].filter((row) =>
                drawn.has(row.threadRoot ?? row.chatId ?? ""),
              );

              const drawnIds = new Set(inDrawn.map((row) => row.id));

              const delta = yield* rowsOf(
                Option.getOrThrow(
                  managerThreadRowsRead.delta?.statements({ userId, before, claims }, moved) ??
                    Option.none(),
                ),
              );

              const ways = window.map(({ row }) => row.table).join(" and ");
              assert.deepEqual(delta.threads, expected, ways);
              assert.deepEqual(
                delta.messages.toSorted((one, other) => one.seq - other.seq),
                inDrawn.toSorted((one, other) => one.seq - other.seq),
                ways,
              );
              assert.deepEqual(
                delta.files,
                [...files.values()].filter(
                  (row) => row.messageId !== null && drawnIds.has(row.messageId),
                ),
                ways,
              );
            }
          }
        }

        assert.deepEqual(answered, [9 + MANAGER_THREADS_PAGE + 2, 9, 9]);
      }),
  );

  it.effect("a reply is answered without reading each of the member's other threads", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount("Dean Stratakos");
      const workspace = yield* openWorkspace(owner);
      const manager = yield* openManager(owner, workspace);
      const sql = yield* SqlClient.SqlClient;
      const root = yield* say(owner, manager, "Ship the fix?", 0);
      const reply = yield* say(owner, manager, "Yes", 1, root);
      const others = 2000;

      yield* sql.unsafe(
        `insert into inbox_message (author, user_id, author_name, text, agent_id, chat_id, thread_root, client_key, created_at)
         select 'member', $1, 'Someone', 'Other', $2::uuid, 'other-' || n, case when n % 2 = 1 then 'other-' || (n - 1) end, 'other-' || n, now()
         from generate_series(0, $3::int - 1) as n order by n`,
        [owner, manager, others],
      );
      yield* sql.unsafe("analyze inbox_message");

      const moved = syncMovedOf([
        {
          table: inboxMessageSync.name,
          key: [{ id: (yield* messageRowOf(manager, reply)) ?? "" }],
          topics: [],
          reached: true,
        },
      ]);

      const statements = Option.getOrThrow(
        managerThreadRowsRead.delta?.statements(
          { userId: owner, before: "", claims: MANAGER_THREADS_CLAIMS.PINS },
          moved,
        ) ?? Option.none(),
      );

      for (const [part, statement] of Object.entries(statements)) {
        const loops = yield* mostLoopsOf(statement);

        assert.ok(loops < 100, `one step of the ${part} ran ${loops} times for one reply`);
      }
    }),
  );

  it.effect("answers a first page of 25 threads", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount("Dean Stratakos");
      const workspace = yield* openWorkspace(owner);
      const manager = yield* openManager(owner, workspace);

      for (const minutes of Array.from({ length: 55 }, (_, index) => index)) {
        const root = yield* say(owner, manager, `Thread ${minutes}`, minutes);
        yield* say(owner, manager, "Reply", minutes, root);
      }

      const current = yield* threadsAsked(owner, MANAGER_THREADS_CLAIMS.PINS);

      assert.equal(current.threads.length, 25);
      assert.equal(current.before, current.threads.at(-1)?.latestSeq);
    }),
  );

  it.effect(
    "counts a member as mentioned only by an unread reply after their own last reply or answer",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount("Dean Stratakos");
        const reader = yield* openAccount("Charles Pan");
        const outsider = yield* openAccount("Someone Else");
        const workspace = yield* openWorkspace(owner);
        yield* joinWorkspace(workspace, reader);
        const manager = yield* openManager(owner, workspace);
        const mention = `Ready? [@Charles Pan](https://vespin.dev/stage/person/${reader})`;

        const replied = yield* say(owner, manager, "Ship the fix?", 0);
        yield* say(owner, manager, mention, 1, replied);
        yield* say(reader, manager, "Ship it", 2, replied);

        const mentionedAgain = yield* say(owner, manager, "Ship the docs?", 3);
        yield* say(owner, manager, mention, 4, mentionedAgain);
        yield* say(reader, manager, "Ship it", 5, mentionedAgain);
        yield* say(owner, manager, mention, 6, mentionedAgain);

        const answeredAt = (key: string, minutes: number, by = reader) =>
          Effect.gen(function* () {
            const id = yield* askKeyedBy(owner, workspace, manager, key, by, { by });
            yield* (yield* Database)
              .update(inboxItem)
              .set({ settledAt: at(minutes) })
              .where(eq(inboxItem.id, id));
          });

        const answered = yield* say(owner, manager, "Ship the icon?", 7);
        yield* say(owner, manager, mention, 8, answered);
        yield* answeredAt(answered, 9);

        const answeredInside = yield* say(owner, manager, "Ship the copy?", 10);
        const ask = yield* say(owner, manager, "Approve it?", 11, answeredInside);
        yield* say(owner, manager, mention, 12, answeredInside);
        yield* answeredAt(ask, 13);

        const answeredBefore = yield* say(owner, manager, "Ship the banner?", 14);
        yield* answeredAt(answeredBefore, 15);
        yield* say(owner, manager, mention, 16, answeredBefore);

        const answeredByOutsider = yield* say(owner, manager, "Ship the page?", 17);
        yield* say(owner, manager, mention, 18, answeredByOutsider);
        yield* answeredAt(answeredByOutsider, 19, outsider);

        const mentioned = (yield* threadsOf(reader)).map((thread) => [
          thread.rootId,
          thread.mentionsUnread,
          thread.unread,
        ]);

        assert.deepEqual(yield* threadsOf(outsider), []);
        assert.deepEqual(mentioned, [
          [answeredByOutsider, true, true],
          [answeredBefore, true, true],
          [answeredInside, false, true],
          [answered, false, true],
          [mentionedAgain, true, true],
          [replied, false, true],
        ]);

        yield* markTargetRead(
          yield* memberDb(reader),
          {
            agentId: manager,
            kind: READ_STATE_TARGET.MANAGER_CHAT_THREAD,
            threadId: mentionedAgain,
          },
          at(6),
        );
        assert.deepEqual(
          (yield* threadsOf(reader))
            .filter((thread) => thread.mentionsUnread)
            .map((thread) => thread.rootId),
          [answeredByOutsider, answeredBefore],
        );
      }),
  );

  it.effect(
    "quiet replies leave a thread read however many there are, unless one mentions the member or another reply is new",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount("Owner");
        const reader = yield* openAccount("Reader");
        const outsider = yield* openAccount("Outsider");
        const workspace = yield* openWorkspace(owner);
        yield* joinWorkspace(workspace, reader);
        const manager = yield* openManager(owner, workspace);
        const { QUIET, RESULT } = MANAGER_CHAT_INTENT;
        const mention = `Queued for [@Reader](https://vespin.dev/acme/person/${reader})`;

        const quietly = (from: number, root: string) =>
          Effect.forEach([0, 1, 2, 3], (step) =>
            say(owner, manager, "On it", from + step, root, QUIET),
          );

        const quiet = yield* say(reader, manager, "Ship the fix?", 0);
        yield* quietly(1, quiet);

        const finished = yield* say(reader, manager, "Ship the docs?", 10);
        yield* say(owner, manager, "Shipped", 11, finished, RESULT);
        yield* quietly(12, finished);

        const mentioned = yield* say(reader, manager, "Ship the icon?", 20);
        yield* say(owner, manager, mention, 21, mentioned, QUIET);

        assert.deepEqual(
          (yield* threadsOf(reader)).map((thread) => [thread.rootId, thread.unread]),
          [
            [mentioned, true],
            [finished, true],
            [quiet, false],
          ],
        );
        assert.deepEqual(yield* threadsOf(outsider), []);

        yield* markInboxAndThreadsRead(yield* memberDb(reader), workspace);
        assert.ok(
          (yield* threadsOf(reader)).every((thread) => !thread.unread && !thread.mentionsUnread),
        );
      }),
  );

  it.effect("a member's reply ends their own due reminder on the thread, and no one else's", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount("Dean Stratakos");
      const reader = yield* openAccount("Charles Pan");
      const workspace = yield* openWorkspace(owner);
      yield* joinWorkspace(workspace, reader);
      const manager = yield* openManager(owner, workspace);
      const root = yield* say(owner, manager, "Ship the fix?", 0);
      const reply = yield* say(reader, manager, "Not yet.", 1, root);
      const other = yield* say(reader, manager, "Ship the docs?", 2);
      yield* say(owner, manager, "Looking.", 3, other);

      const remindOn = (userId: string, chatId: string) =>
        Effect.gen(function* () {
          const messageId = (yield* messageRowOf(manager, chatId)) ?? "";
          const subject = { kind: LATER_SUBJECT.MESSAGE, messageId };
          yield* putLaterItem(yield* memberDb(userId), subject, at(10));
        });

      yield* remindOn(reader, reply);
      yield* remindOn(reader, other);
      yield* remindOn(owner, root);

      const remindedRoots = (userId: string) =>
        Effect.map(threadsOf(userId), (threads) =>
          threads.filter(({ remindAt }) => remindAt !== null).map(({ rootId }) => rootId),
        );

      yield* say(reader, manager, "Still not yet.", 9, root);
      assert.deepEqual(yield* remindedRoots(reader), [root, other]);

      yield* say(reader, manager, "Ship it.", 10, root);
      assert.deepEqual(yield* remindedRoots(reader), [other]);
      assert.deepEqual(yield* remindedRoots(owner), [root]);
    }),
  );

  it.effect("loads a thread that mentions a member past the first page", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount("Dean Stratakos");
      const reader = yield* openAccount("Charles Pan");
      const workspace = yield* openWorkspace(owner);
      yield* joinWorkspace(workspace, reader);
      const manager = yield* openManager(owner, workspace);
      const mention = `[@Charles Pan](https://vespin.dev/stage/person/${reader})`;
      const mentioned = yield* say(reader, manager, "Ready to ship?", 0);
      yield* say(owner, manager, `Waiting on CI ${mention}`, 0, mentioned);

      for (const minutes of Array.from({ length: 55 }, (_, index) => index + 1)) {
        const root = yield* say(reader, manager, `Thread ${minutes}`, minutes);
        yield* say(owner, manager, "Reply", minutes, root);
      }

      const current = yield* threadsAsked(reader, MANAGER_THREADS_CLAIMS.PINS);

      assert.equal(current.threads.length, 26);
      assert.equal(current.threads.at(-1)?.root.id, mentioned);
      assert.equal(current.before, current.threads.at(-2)?.latestSeq);

      const markedElsewhere: SyncMoved = {
        keys: (table) => (table === readStateSync ? [mentioned] : []),
        topics: () => [],
        named: () => [],
      };

      const { delta } = managerThreadRowsRead;
      assert.ok(delta !== undefined, "the rows read answers deltas");

      const moved = Option.getOrThrow(
        delta.statements(
          { userId: reader, before: "", claims: MANAGER_THREADS_CLAIMS.PINS },
          markedElsewhere,
        ),
      );

      const laid = yield* Schema.decodeUnknownEffect(MANAGER_THREAD_ROWS_READ.rows)({
        threads: yield* runLive(moved.threads),
        messages: yield* runLive(moved.messages),
        files: [],
      });

      assert.ok(laid.messages.some((message) => message.chatId === mentioned));
    }),
  );

  it.effect(
    "loads a thread holding a member's open ask past the first page until it is handed back",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount("Dean Stratakos");
        const reader = yield* openAccount("Charles Pan");
        const workspace = yield* openWorkspace(owner);
        yield* joinWorkspace(workspace, reader);
        const manager = yield* openManager(owner, workspace);
        const asked = yield* say(reader, manager, "Plan the proposal cards", 0);
        yield* say(owner, manager, "Drafting the plan", 0, asked);
        const ask = yield* say(owner, manager, "Plan for setup cards: sign off?", 0, asked);
        const item = yield* askKeyedBy(owner, workspace, manager, ask, reader);

        for (const minutes of Array.from({ length: 30 }, (_, index) => index + 1)) {
          const root = yield* say(reader, manager, `Thread ${minutes}`, minutes);
          yield* say(owner, manager, "Reply", minutes, root);
        }

        const current = yield* threadsAsked(reader, MANAGER_THREADS_CLAIMS.ASKS);
        const claiming = current.threads.find((thread) => thread.rootId === asked);

        assert.equal(current.threads.length, 26);
        assert.equal(current.threads.at(-1)?.root.id, asked);
        assert.equal(current.before, current.threads.at(-2)?.latestSeq);
        assert.ok(claiming?.asksReader);
        assert.ok(claiming?.replies.some((reply) => reply.id === ask));

        const db = yield* Database;
        yield* db.update(inboxItem).set({ memberWroteLast: true }).where(eq(inboxItem.id, item));
        const handedBack = yield* threadsAsked(reader, MANAGER_THREADS_CLAIMS.ASKS);

        assert.equal(handedBack.threads.length, 25);
        assert.ok(!handedBack.threads.some((thread) => thread.rootId === asked));
      }),
  );

  it.effect(
    "loads a thread pinned by a reply past the first page to a client that reads pin claims, wakes and answers its pin and unpin, and leaves it to an older client's scrolling",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount("Dean Stratakos");
        const reader = yield* openAccount("Charles Pan");
        const outsider = yield* openAccount("Someone Else");
        const workspace = yield* openWorkspace(owner);
        yield* joinWorkspace(workspace, reader);
        const manager = yield* openManager(owner, workspace);
        const root = yield* say(reader, manager, "Keep this", 0);
        const reply = yield* say(owner, manager, "The checklist", 0, root);

        for (const step of [1, 2, 3, 4]) yield* say(owner, manager, `Later ${step}`, 0, root);

        for (const minutes of Array.from({ length: 30 }, (_, index) => index + 1)) {
          const newer = yield* say(reader, manager, `Thread ${minutes}`, minutes);
          yield* say(owner, manager, "Reply", minutes, newer);
        }

        const watched = yield* topicsOf(reader);
        const listening = yield* (yield* SyncListener).listen;

        const pressed = (pinned: boolean) =>
          pinManagerChat(owner, {
            agentId: manager,
            messageId: reply,
            by: MANAGER_CHAT_AUTHOR.PERSON,
            pinned,
            now: at(40),
          });

        const replyRow = (yield* messageRowOf(manager, reply)) ?? "";

        const pinMoved: SyncMoved = {
          keys: (table, column) => {
            if (table !== managerChatPinSync) return [];

            return column === managerChatPin.messageId ? [reply] : [replyRow];
          },
          topics: () => [],
          named: () => [],
        };

        const deltaRows = Effect.gen(function* () {
          const { delta } = managerThreadRowsRead;
          assert.ok(delta !== undefined, "the rows read answers deltas");

          const moved = Option.getOrThrow(
            delta.statements(
              { userId: reader, before: "", claims: MANAGER_THREADS_CLAIMS.PINS },
              pinMoved,
            ),
          );

          return yield* Schema.decodeUnknownEffect(MANAGER_THREAD_ROWS_READ.rows)({
            threads: yield* runLive(moved.threads),
            messages: yield* runLive(moved.messages),
            files: [],
          });
        });

        const wholeRoots = Effect.gen(function* () {
          const whole = Option.getOrThrow(
            managerThreadRowsRead.statements({
              userId: reader,
              before: "",
              claims: MANAGER_THREADS_CLAIMS.PINS,
            }),
          );

          const rows = yield* Schema.decodeUnknownEffect(MANAGER_THREAD_ROWS_READ.rows)({
            threads: yield* runLive(whole.threads),
            messages: yield* runLive(whole.messages),
            files: [],
          });

          return rows.threads.map((thread) => thread.rootId);
        });

        yield* pressed(true);
        assert.ok(wakes(yield* changesSent(listening), watched), "the pin wakes the read");

        const current = yield* threadsAsked(reader, MANAGER_THREADS_CLAIMS.PINS);
        const older = yield* threadsAsked(reader, MANAGER_THREADS_CLAIMS.ASKS);

        assert.equal(current.threads.length, 26);
        assert.equal(current.threads.at(-1)?.root.id, root);
        assert.equal(current.threads.at(-1)?.pinned, true);
        assert.equal(current.before, current.threads.at(-2)?.latestSeq);
        assert.ok(!older.threads.some((thread) => thread.rootId === root));
        assert.deepEqual((yield* threadsAsked(outsider, MANAGER_THREADS_CLAIMS.PINS)).threads, []);
        assert.ok((yield* wholeRoots).includes(root));

        const laid = yield* deltaRows;
        assert.deepEqual(
          laid.threads.map((thread) => [thread.rootId, thread.pinned]),
          [[root, true]],
        );
        assert.ok(laid.messages.some((message) => message.chatId === root));

        yield* pressed(false);
        assert.ok(wakes(yield* changesSent(listening), watched), "the unpin wakes the read");
        assert.deepEqual(
          (yield* deltaRows).threads.map((thread) => [thread.rootId, thread.pinned]),
          [[root, false]],
        );
        assert.ok(!(yield* wholeRoots).includes(root));
        assert.equal((yield* threadsAsked(reader, MANAGER_THREADS_CLAIMS.PINS)).threads.length, 25);
      }),
  );

  it.effect(
    "sends every reply from an open ask among a thread's replies onward, and folds them again once it is answered, while a root ask or a notice keeps the fold",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount("Dean Stratakos");
        const reader = yield* openAccount("Charles Pan");
        const workspace = yield* openWorkspace(owner);
        yield* joinWorkspace(workspace, reader);
        const manager = yield* openManager(owner, workspace);
        const db = yield* Database;

        const repliesAfter = (root: string, from: number) =>
          Effect.forEach([0, 1, 2, 3], (step) =>
            say(owner, manager, `Still waiting ${String(step)}`, from + step, root),
          );

        const heldOf = (root: string) =>
          Effect.map(threadsOf(reader), (threads) => {
            const thread = threads.find((each) => each.rootId === root);

            return [...(thread?.askedEarlier ?? []), ...(thread?.replies ?? [])].map(
              ({ id }) => id,
            );
          });

        const replied = yield* say(reader, manager, "Ship the fix?", 0);
        yield* say(owner, manager, "Looking", 1, replied);
        const asked = yield* say(owner, manager, "Which branch?", 2, replied);
        const item = yield* askKeyedBy(owner, workspace, manager, asked, reader);
        const afterReply = yield* repliesAfter(replied, 3);

        const rooted = yield* say(owner, manager, "Cut the release tonight?", 10);
        yield* askKeyedBy(owner, workspace, manager, rooted, reader);
        const afterRoot = yield* repliesAfter(rooted, 11);

        const noticed = yield* say(owner, manager, "Release notes drafted", 20);
        const notice = yield* say(owner, manager, "Notes are in the doc", 21, noticed);
        const notified = yield* askKeyedBy(owner, workspace, manager, notice, reader);
        yield* db
          .update(inboxItem)
          .set({ openAskMessageId: null })
          .where(eq(inboxItem.id, notified));
        const afterNotice = yield* repliesAfter(noticed, 22);

        assert.deepEqual(yield* heldOf(replied), [asked, ...afterReply]);
        assert.deepEqual(yield* heldOf(rooted), afterRoot.slice(1));
        assert.deepEqual(yield* heldOf(noticed), [notice, ...afterNotice.slice(1)]);

        yield* db
          .update(inboxItem)
          .set({ status: INBOX_STATUS.ANSWERED, answeredBy: reader, openAskMessageId: null })
          .where(eq(inboxItem.id, item));

        assert.deepEqual(yield* heldOf(replied), [asked, ...afterReply.slice(1)]);
      }),
  );

  it.effect(
    "a write to the Manager's own row wakes no member's read, while its rename wakes the read and is answered in it",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount("Dean Stratakos");
        const reader = yield* openAccount("Charles Pan");
        const workspace = yield* openWorkspace(owner);
        yield* joinWorkspace(workspace, reader);
        const manager = yield* openManager(owner, workspace);
        const root = yield* say(reader, manager, "Ship the fix?", 0);
        yield* say(owner, manager, "Yes", 1, root);
        const watched = yield* topicsOf(reader);
        const listening = yield* (yield* SyncListener).listen;
        const db = yield* Database;

        yield* db
          .update(agentTable)
          .set({ saidAt: at(3) })
          .where(eq(agentTable.id, manager));
        const said = yield* changesSent(listening);
        assert.ok(
          said.some((change) =>
            change.t.some(([kind, id]) => kind === TOPIC.AGENT && id === manager),
          ),
        );
        assert.ok(!wakes(said, watched), "a write the read never shows wakes nothing");

        yield* db
          .update(agentTable)
          .set({ title: "Release manager" })
          .where(eq(agentTable.id, manager));
        assert.ok(wakes(yield* changesSent(listening), watched), "the rename wakes the read");
        assert.deepEqual(
          (yield* threadsOf(reader)).map((thread) => thread.managerTitle),
          ["Release manager"],
        );
      }),
  );

  it.effect(
    "a reply that asks reads as read once its agent withdraws the ask, and a reply after it reads as new",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount("Dean Stratakos");
        const reader = yield* openAccount("Charles Pan");
        const workspace = yield* openWorkspace(owner);
        yield* joinWorkspace(workspace, reader);
        const manager = yield* openManager(owner, workspace);
        const root = yield* say(reader, manager, "Ship the fix?", 0);
        const asked = yield* say(owner, manager, "Approve the merge?", 1, root);
        const itemId = yield* askKeyedBy(owner, workspace, manager, asked, reader);

        const unreadOf = Effect.map(threadsOf(reader), (threads) =>
          threads.map((thread) => thread.unread),
        );

        assert.deepEqual(yield* unreadOf, [true]);

        const db = yield* Database;
        yield* db
          .update(inboxItem)
          .set({
            status: INBOX_STATUS.CLOSED,
            closedReason: "Overtaken on main.",
            settledAt: at(2),
          })
          .where(eq(inboxItem.id, itemId));
        assert.deepEqual(yield* unreadOf, [false]);

        yield* say(owner, manager, "It came back on the release branch.", 3, root);
        assert.deepEqual(yield* unreadOf, [true]);
      }),
  );

  it.effect(
    "answering or resolving a thread's ask reads the thread and marks it done through the ask for the member who settled it alone, a reply after the ask staying new, every read mark on the ask moves the thread's too, and an account outside the workspace moves no mark",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount("Dean Stratakos");
        const reader = yield* openAccount("Charles Pan");
        const outsider = yield* openAccount("Someone Else");
        const workspace = yield* openWorkspace(owner);
        yield* joinWorkspace(workspace, reader);
        yield* openWorkspace(outsider);
        const manager = yield* openManager(owner, workspace);

        const askedIn = (root: string, minutes: number) =>
          Effect.gen(function* () {
            const key = yield* say(owner, manager, "Approve the merge?", minutes, root);

            const item = Result.getOrThrow(
              yield* postInboxThread(
                { userId: owner, taskId: null, agentId: manager },
                {
                  key,
                  title: "Approve the merge?",
                  body: "Approve the merge?",
                  ask: { type: INBOX_ASK.DO, steps: [] },
                  needsReply: false,
                  onChatRow: true,
                },
              ),
            );

            return {
              id: item.id,
              ask: (yield* messageRowOf(manager, key)) ?? "",
              revision: item.revision,
            };
          });

        interface Asked {
          readonly id: string;
          readonly ask: string;
          readonly revision: number;
        }

        const answeredBy = (userId: string, asked: Asked) =>
          Effect.flatMap(memberDb(userId), (db) =>
            answerInboxAsk(db, asked.id, {
              answers: { ask: asked.ask, reply: INBOX_REPLY.DONE },
              text: "",
              clientKey: randomUUID(),
            }),
          );

        const resolvedBy = (userId: string, asked: Asked) =>
          Effect.flatMap(memberDb(userId), (db) =>
            closeInboxItemAsMember(db, asked.id, asked.revision, randomUUID()),
          );

        const last = yield* say(reader, manager, "Ship the fix?", 0);
        const lastAsk = yield* askedIn(last, 1);
        const followed = yield* say(reader, manager, "Ship the other fix?", 2);
        const followedAsk = yield* askedIn(followed, 3);
        yield* say(owner, manager, "The checks went red.", 4, followed);
        const resolved = yield* say(reader, manager, "Ship the docs?", 5);
        const resolvedAsk = yield* askedIn(resolved, 6);
        const resolvedEarly = yield* say(reader, manager, "Ship the copy?", 7);
        const resolvedEarlyAsk = yield* askedIn(resolvedEarly, 8);
        yield* say(owner, manager, "The copy changed.", 9, resolvedEarly);
        const readPast = yield* say(reader, manager, "Ship the icon?", 10);
        const readPastAsk = yield* askedIn(readPast, 11);

        const readPastThread = {
          agentId: manager,
          kind: READ_STATE_TARGET.MANAGER_CHAT_THREAD,
          threadId: readPast,
        };

        yield* markTargetRead(yield* memberDb(reader), readPastThread, at(20));

        const marksOf = (userId: string) =>
          Effect.map(
            Effect.flatMap(memberDb(userId), (db) =>
              readReadStates(
                db,
                [last, followed, resolved, resolvedEarly, readPast].map((threadId) => ({
                  kind: READ_STATE_TARGET.MANAGER_CHAT_THREAD,
                  agentId: manager,
                  threadId,
                })),
              ),
            ),
            (marks) => marks.map(({ readThrough, doneThrough }) => [readThrough, doneThrough]),
          );

        const unmarked = Array.from({ length: 5 }, () => [null, null]);

        assert.ok(Option.isNone(yield* answeredBy(outsider, lastAsk)));
        assert.ok(Option.isNone(yield* resolvedBy(outsider, resolvedAsk)));
        assert.deepEqual(yield* marksOf(outsider), unmarked);

        for (const asked of [lastAsk, followedAsk]) {
          const answered = Option.getOrThrow(yield* answeredBy(reader, asked));
          assert.equal(answered.outcome, INBOX_ASK_ANSWER.TAKEN);
        }

        for (const asked of [resolvedAsk, resolvedEarlyAsk, readPastAsk]) {
          assert.ok(Option.isSome(yield* resolvedBy(reader, asked)));
        }

        assert.deepEqual(yield* marksOf(reader), [
          [at(1), at(1)],
          [at(3), at(3)],
          [at(6), at(6)],
          [at(8), at(8)],
          [at(20), at(11)],
        ]);
        assert.deepEqual(yield* marksOf(owner), unmarked);
        assert.deepEqual(yield* marksOf(outsider), unmarked);

        const standing = (yield* threadsOf(reader)).map((thread) => [
          thread.rootId,
          thread.unread,
          (thread.doneThrough ?? 0) >= thread.lastActivityAt,
        ]);

        assert.deepEqual(standing, [
          [readPast, false, true],
          [resolvedEarly, true, false],
          [resolved, false, true],
          [followed, true, false],
          [last, false, true],
        ]);

        const marked = yield* say(reader, manager, "Ship the banner?", 21);
        const markedAsk = yield* askedIn(marked, 22);
        const askMessage = markedAsk.ask;

        const markOf = (userId: string) =>
          Effect.map(
            Effect.flatMap(memberDb(userId), (db) =>
              readReadState(db, {
                kind: READ_STATE_TARGET.MANAGER_CHAT_THREAD,
                agentId: manager,
                threadId: marked,
              }),
            ),
            ({ readThrough, markedUnread, doneThrough }) => [
              readThrough,
              markedUnread,
              doneThrough,
            ],
          );

        const outsiderDb = yield* memberDb(outsider);
        assert.equal(yield* markInboxItemRead(outsiderDb, markedAsk.id), false);
        assert.equal(yield* markInboxItemSeen(outsiderDb, markedAsk.id), false);
        assert.equal(yield* markInboxItemUnread(outsiderDb, markedAsk.id), false);
        assert.equal(yield* markInboxItemUnreadFrom(outsiderDb, markedAsk.id, askMessage), false);
        assert.deepEqual(yield* markOf(outsider), [null, false, null]);

        const db = yield* memberDb(reader);

        const itemOf = (userId: string) =>
          Effect.flatMap(memberDb(userId), (reading) =>
            Effect.map(memberAgentInboxItems(reading, manager), (items) => {
              const item = items.find(({ id }) => id === markedAsk.id);

              return [item?.unread, item?.readThrough];
            }),
          );

        const markedThread = {
          agentId: manager,
          kind: READ_STATE_TARGET.MANAGER_CHAT_THREAD,
          threadId: marked,
        };

        assert.equal((yield* itemOf(reader))[0], true);
        yield* markInboxItemSeen(db, markedAsk.id);
        assert.deepEqual(yield* markOf(reader), [at(22), false, null]);
        assert.deepEqual(yield* itemOf(reader), [false, at(22).getTime()]);
        yield* markInboxItemUnread(db, markedAsk.id);
        assert.deepEqual(yield* markOf(reader), [at(22), true, null]);
        yield* markInboxItemSeen(db, markedAsk.id);
        assert.deepEqual(yield* markOf(reader), [at(22), true, null], "a glance keeps it unread");
        assert.deepEqual(yield* itemOf(reader), [true, at(22).getTime()]);
        yield* markInboxItemRead(db, markedAsk.id);
        assert.deepEqual(yield* markOf(reader), [at(22), false, null]);
        yield* markInboxItemUnreadFrom(db, markedAsk.id, askMessage);
        assert.deepEqual(yield* markOf(reader), [
          new Date(unreadThroughOf(at(22).getTime())),
          true,
          null,
        ]);
        assert.deepEqual(yield* markOf(owner), [null, false, null]);

        yield* markTargetRead(yield* memberDb(reader), markedThread, at(23));
        assert.deepEqual(yield* itemOf(reader), [false, at(23).getTime()], "the thread's own mark");
        assert.deepEqual((yield* itemOf(owner))[0], true, "a teammate's read is their own");

        assert.deepEqual(yield* markInboxItemRead(db, markedAsk.id), {}, "nothing moved");
        yield* markTargetUnread(yield* memberDb(reader), markedThread, at(21));
        const { marked: threads } = yield* markInboxAndThreadsRead(db, workspace);
        assert.equal(threads, 3, "the two threads replied in and this one");
        assert.equal((yield* itemOf(reader))[0], false);
        yield* markInboxAndThreadsRead(yield* memberDb(outsider), undefined);
        assert.equal((yield* itemOf(owner))[0], true);
        const owned = yield* markInboxAndThreadsRead(yield* memberDb(owner), workspace);
        assert.equal(owned.marked, 6, "each thread with an unread ask and no unread reply");
        assert.equal((yield* itemOf(owner))[0], false);

        const itemMarks = yield* (yield* Database).select().from(inboxItemRead);
        assert.deepEqual(
          itemMarks.filter(({ itemId }) => itemId === markedAsk.id),
          [],
        );
      }).pipe(Effect.provide(memoryBlobStore().layer)),
  );

  it.effect(
    "a deleted Manager's thread that mentions a member, with no ask or read mark of theirs, wakes their read and leaves it",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount("Dean Stratakos");
        const reader = yield* openAccount("Charles Pan");
        const workspace = yield* openWorkspace(owner);
        yield* joinWorkspace(workspace, reader);
        const manager = yield* openManager(owner, workspace);
        const mention = `[@Charles Pan](https://vespin.dev/stage/person/${reader})`;
        const root = yield* say(owner, manager, `Ready to ship? ${mention}`, 0);
        yield* say(owner, manager, "Waiting on CI", 1, root);
        assert.deepEqual(
          (yield* threadsOf(reader)).map((thread) => thread.root.id),
          [root],
        );
        const watched = yield* topicsOf(reader);
        const listening = yield* (yield* SyncListener).listen;

        const db = yield* Database;
        yield* db.delete(agentTable).where(eq(agentTable.id, manager));

        assert.ok(wakes(yield* changesSent(listening), watched), "the deletion wakes the read");
        assert.deepEqual(yield* threadsOf(reader), []);
      }),
  );
});
