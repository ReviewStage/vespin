import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { writeAccountPreferences } from "@repo/database/models/account-store";
import { writeAccountTimeZone } from "@repo/database/models/account-time-zone";
import { type Agent, createAgent, recordNativeHanded } from "@repo/database/models/agent-store";
import type { DescriptionWriter } from "@repo/database/models/description-revisions";
import {
  readManagerChatMessage,
  writeManagerChatMessage,
} from "@repo/database/models/manager-chat-messages";
import { tallyMemoryRecalls } from "@repo/database/models/memory-recall-store";
import { type MemoryOutcome, rememberMemory } from "@repo/database/models/memory-store";
import { storeWriter } from "@repo/database/models/writer";
import { workspaceExperiment } from "@repo/database/schemas/workspace-experiment";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import {
  experimentInTestWorkspace,
  getTestDB,
  openWorkspace,
  startTask,
} from "@repo/database/testing";
import { AGENT_KIND, AGENT_PAYER } from "@repo/features/agent-wire";
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import { DESCRIPTION_ACTOR } from "@repo/features/task-wire";
import { RUN_STATUS, RUN_TURN_ORIGIN, TURN_TRIGGER } from "@repo/features/turn-run";
import { sessionKey } from "@repo/runtime/vocabulary";
import { EXPERIMENT, GRADUATED_WORKSPACE_EXPERIMENT } from "@repo/settings";
import { eq } from "drizzle-orm";
import { Clock, DateTime, Effect, Option, Predicate } from "effect";
import { TestClock } from "effect/testing";
import {
  ACTION_RESULT_STATUS,
  isRecord,
  RUN_EVENT,
  TURN_ORIGIN,
  unparsedWire,
  type WireRecord,
} from "../../core.js";
import { saveNotes } from "../../tasks/description-notes.js";
import { fakeAgentSessions } from "../../testing/agents-app-support.js";
import { openGithubUser } from "../../testing/github-app-fake.js";
import { added } from "../../testing/task-contents.js";
import { AGENT_CALLER, type AgentCall } from "../agent-tools.js";
import type { AdmittedConversation } from "../sessions/admitted-conversation.js";
import { SESSION_TURN } from "../sessions/agent-sessions.js";
import { runAgentEditDescription } from "./agent-doors.js";
import type { InboxSandboxDoor } from "./inbox-image.js";
import {
  runReactChat,
  runReadChatMessages,
  runReadChatThread,
  runSearchChat,
} from "./manager-chat-tools.js";
import { runSendToUser } from "./send-to-user-tool.js";
import { CODER_TOOL_SET } from "./tool-set.js";
import {
  handedAfterCompaction,
  handedToFreshSession,
  type TurnHanded,
  taskWithLead,
} from "./turn-context.js";
import { coderTurnMessage } from "./turn-message.js";

/**
 * turn-message.test.ts -- the message a coding agent's turn opens with: the call's words let go after a spoken turn, and its task handed again once another writer saved the description.
 *
 * Over the real migrations on PGlite, an agent on a task, admitted as the
 * MCP door admits it, its turns written through the store writer as a
 * native harness's are: the turn after a spoken one says the call's words
 * no longer hold, as after a compaction that kept only that, and the next
 * says nothing of them; and a typed turn hands the task once after the
 * agent's first turn, then only where someone other than the agent saved
 * the description after its previous turn started, never on its first turn or for
 * its own notes; and an agent's first turn alone, with Memory on, is handed
 * the memories of its own workspace its task's words find; and a turn whose
 * request names no zone reads the developer's day in the zone their account
 * keeps, and in UTC, said to be so, only where it keeps none; and a
 * Manager's spoken turn is told to answer in plain text, and its
 * `chat_send` refused, until the typed turn after it, whose message is
 * written to the chat under the id it answers, though a spoken turn may
 * still send a message carrying an ask. Synthetic accounts, tasks,
 * and words throughout.
 */

const DESCRIPTION_TEXT = "# Teammate invitations\n\n## Goal\n\nInvite a teammate by email.\n";

/** What a turn is told of a description last edited before its workspace's descriptions are dated from. */
const STALE_WORDS = "before the most recent work; check it against the code before relying on it.";

/** When the agent's first turn starts, which a test reads against its own clock, which starts at nothing. */
const TURN_STARTS_AT = 10 * 60_000;

/** The developer, as the writer of our notes. */
const DEVELOPER: DescriptionWriter = { actor: DESCRIPTION_ACTOR.DEVELOPER };

/** A sandbox door no call of notes alone opens: one that fails if it is. */
const noSandbox: InboxSandboxDoor = () => Promise.reject(new Error("the sandbox was opened"));

/**
 * Task descriptions as a workspace turned it on while it was an experiment,
 * at the clock's now, kept as an older build stored it. Note that the test
 * clock starts long before the graduation, so a workspace with no such row
 * dates every description it writes as stale.
 */
const descriptionsTurnedOn = (organizationId: string, by: string) =>
  Effect.gen(function* () {
    const changedAt = yield* DateTime.nowAsDate;
    const experiment = GRADUATED_WORKSPACE_EXPERIMENT.DESCRIPTIONS;

    yield* Database.use((db) =>
      db
        .insert(workspaceExperiment)
        .values({ organizationId, experiment, on: true, changedBy: by, changedAt }),
    );
  });

/** An account with one agent on Claude Code on a task, admitted as the MCP door admits it, its workspace having turned Task descriptions on. */
const openAgent = Effect.gen(function* () {
  const userId = yield* openGithubUser();
  const task = yield* startTask(userId, { name: "Teammate invitations", repository: "acme/relay" });
  yield* descriptionsTurnedOn(task.workspaceId, userId);

  const started = yield* createAgent(userId, {
    taskId: task.id,
    idempotencyKey: randomUUID(),
    model: "anthropic/claude-opus-5.5",
    effort: "high",
    descriptionSnapshot: DESCRIPTION_TEXT,
    prompt: null,
    repository: "acme/relay",
    runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
    payer: AGENT_PAYER.CLAUDE_SUBSCRIPTION,
  });

  const agent: Agent = Option.getOrThrow(started).agent;

  const admitted: AdmittedConversation = {
    caller: userId,
    target: { userId, conversationId: agent.conversationId },
    runtimeSessionId: undefined,
    timeZone: undefined,
  };

  return { userId, agent, admitted };
});

/** An account with a Manager, standing on no task, admitted as the MCP door admits it. */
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

  const admitted: AdmittedConversation = {
    caller: userId,
    target: { userId, conversationId: agent.conversationId },
    runtimeSessionId: undefined,
    timeZone: undefined,
  };

  return { userId, agent, admitted };
});

/** The agent's turn, started at the instant given and ended, as a native harness's runner reports one. */
const ranTurn = (admitted: AdmittedConversation, turnId: string, at: number) =>
  Effect.gen(function* () {
    const writer = yield* storeWriter({ tools: CODER_TOOL_SET });
    const turn = { conversationId: sessionKey(admitted.target.conversationId), turnId };
    yield* writer.enqueueTurn(admitted.target, {
      turnId,
      origin: TURN_ORIGIN.TYPED,
      runtimeTurnId: turnId,
    });
    yield* writer.consume(admitted.target, {
      ...turn,
      kind: RUN_EVENT.TURN_STARTED,
      sequence: 1,
      origin: RUN_TURN_ORIGIN.TYPED,
      trigger: TURN_TRIGGER.ASK,
      at,
    });
    yield* writer.consume(admitted.target, {
      ...turn,
      kind: RUN_EVENT.TURN_ENDED,
      sequence: 2,
      status: RUN_STATUS.SUCCEEDED,
      responseIds: [],
      at,
    });
  });

/** The id of the memory a keep wrote. */
function keptId(outcome: MemoryOutcome): string {
  assert.ok("memory" in outcome, `nothing was written: ${outcome.kind}`);

  return outcome.memory.id;
}

it.layer(getTestDB())("a coding agent's turn message", (it) => {
  it.effect(
    "the turn after one spoken on a call says the call's words no longer hold, as it does after a compaction kept only that, and the turn after it says nothing of them",
    () =>
      Effect.gen(function* () {
        const { userId, agent, admitted } = yield* openAgent;

        const typedOn = (handed: TurnHanded) =>
          coderTurnMessage(
            admitted,
            agent,
            { kind: SESSION_TURN.TYPED, turnId: undefined },
            handed,
            TURN_STARTS_AT,
          );

        const after = yield* typedOn({ spoken: true });
        assert.ok(after.text?.startsWith("This turn is typed"), after.text ?? "");
        const next = yield* typedOn(after.handed);
        assert.ok(!next.text?.includes("This turn is"), next.text ?? "");
        const compacted = yield* typedOn(handedAfterCompaction({ spoken: true }));
        assert.ok(compacted.text?.startsWith("This turn is typed"), compacted.text ?? "");
        assert.ok(after.text?.includes("goes in a thread"), after.text ?? "");

        // An agent whose starter keeps no Inbox posts no thread, so its questions go in its reply.
        yield* writeAccountPreferences(userId, { inbox: false });
        const unposted = (yield* typedOn({ spoken: true })).text ?? "";
        assert.ok(unposted.includes("goes in your reply"), unposted);
        assert.ok(!unposted.includes("thread"), unposted);
      }),
  );

  it.effect(
    "a Manager's spoken turn answers in its plain text, its chat_send refused, and the typed turn after it goes back to chat_send, whose message stands in the chat under the id it answers",
    () =>
      Effect.gen(function* () {
        const opened = yield* openManager;
        const { agent } = opened;

        const turnOn = (spoken: boolean, handed: TurnHanded) =>
          coderTurnMessage(
            opened.admitted,
            agent,
            { kind: SESSION_TURN.TYPED, turnId: undefined, spoken },
            handed,
            TURN_STARTS_AT,
          );

        // A send as the runner leaves the session's row once the turn's message is composed.
        const sentOn = (handed: TurnHanded, ask?: WireRecord) =>
          Effect.gen(function* () {
            yield* recordNativeHanded(opened.admitted.target, handed);
            const agentSessions = fakeAgentSessions().agentSessions("deployment");

            return yield* runSendToUser(
              {
                caller: { kind: AGENT_CALLER.AGENT, agent },
                agentSessions,
                agentSessionsAs: () => agentSessions,
                writer: storeWriter({ tools: CODER_TOOL_SET }),
                clientKey: randomUUID(),
              },
              unparsedWire({
                text: "The invite email is sent.",
                ...(ask === undefined ? undefined : { ask }),
              }),
              noSandbox,
            );
          });

        const spoken = yield* turnOn(true, {});
        const spokenText = spoken.text ?? "";
        assert.ok(spokenText.includes("do not call `chat_send` this turn"), spokenText);
        assert.deepEqual(yield* sentOn(spoken.handed), {
          status: ACTION_RESULT_STATUS.REJECTED,
          reason:
            "You're on a call: answer in plain text; the voice will say it. Send only a message with an ask for a person here.",
        });

        // A call may still put a to-do to a person, as an ask that waits on them in their Inbox.
        const asked = yield* sentOn(spoken.handed, {
          type: "do",
          steps: ["Turn on the invite flag in staging."],
        });

        assert.equal(asked.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(asked));

        const typed = yield* turnOn(false, spoken.handed);
        const typedText = typed.text ?? "";
        assert.ok(typedText.includes("only `chat_send` reaches people again"), typedText);
        const sent = yield* sentOn(typed.handed);
        assert.equal(sent.status, ACTION_RESULT_STATUS.ACCEPTED);
        assert.ok(Predicate.isString(sent.message_id), JSON.stringify(sent));

        const row = yield* readManagerChatMessage(opened.userId, agent.id, sent.message_id);
        assert.equal(Option.getOrThrow(row).text, "The invite email is sent.");
      }),
  );

  it.effect(
    "a Manager replies in a thread by its parent's or a reply's id, reads its own chat and threads and searches them, reacts on its messages and takes its reaction off, and reaches nothing of another Manager's chat",
    () =>
      Effect.gen(function* () {
        const opened = yield* openManager;
        const other = yield* openManager;
        const { agent } = opened;
        const now = new Date(yield* Clock.currentTimeMillis);

        // A person's message at the chat's top, as their send writes it.
        yield* writeManagerChatMessage(opened.userId, {
          agentId: agent.id,
          id: "p1",
          clientKey: randomUUID(),
          authorKind: MANAGER_CHAT_AUTHOR.PERSON,
          authorUserId: opened.userId,
          authorName: "Ada",
          text: "How are the E2E tests?",
          attachments: [],
          inReplyTo: null,
          broadcast: false,
          turnId: null,
          lineId: null,
          now,
        });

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

        const sent = (caller: Agent, input: Record<string, string | boolean>) =>
          runSendToUser(
            callOf(caller),
            unparsedWire({ text: "All green, nightly too.", ...input }),
            noSandbox,
          );

        // Note that a session from before STAG-6962 may still send reply_broadcast, which is taken and ignored.
        const reply = yield* sent(agent, { thread_ts: "p1", reply_broadcast: true });
        assert.equal(reply.thread_ts, "p1");
        assert.ok(Predicate.isString(reply.message_id), JSON.stringify(reply));

        // A reply's id posts in its parent's thread, as Slack takes it.
        const again = yield* sent(agent, { thread_ts: reply.message_id });
        assert.equal(again.thread_ts, "p1");

        const unknown = yield* sent(agent, { thread_ts: "nope" });
        assert.equal(unknown.status, ACTION_RESULT_STATUS.REJECTED);
        assert.match(String(unknown.reason), /No message in your chat has the id nope/u);

        const idsOf = (answer: WireRecord) =>
          Array.isArray(answer.messages)
            ? answer.messages.map((message) =>
                isRecord(message) ? [message.message_id, message.thread_ts ?? null] : [],
              )
            : [];

        // The chat's top holds the person's message alone, the reply sent with reply_broadcast standing in its thread.
        const top = yield* runReadChatMessages(callOf(agent), unparsedWire({}));
        assert.deepEqual(idsOf(top), [["p1", null]]);

        const counted = Array.isArray(top.messages) ? top.messages[0] : undefined;
        assert.equal(isRecord(counted) ? counted.reply_count : undefined, 2);

        const thread = yield* runReadChatThread(
          callOf(agent),
          unparsedWire({ message_id: again.message_id }),
        );

        assert.deepEqual(idsOf(thread), [
          ["p1", null],
          [reply.message_id, "p1"],
          [again.message_id, "p1"],
        ]);

        const found = yield* runSearchChat(
          callOf(agent),
          unparsedWire({ keywords: "NIGHTLY", filters: { from: "me", is_thread: true } }),
        );

        assert.deepEqual(
          idsOf(found).map(([id]) => id),
          [again.message_id, reply.message_id],
        );

        // Newest first pages through every match, a page at a time.
        const firstPage = yield* runSearchChat(
          callOf(agent),
          unparsedWire({ keywords: "nightly", sort: "timestamp", limit: 1 }),
        );

        assert.deepEqual(
          idsOf(firstPage).map(([id]) => id),
          [again.message_id],
        );
        assert.ok(Predicate.isString(firstPage.next_cursor), JSON.stringify(firstPage));

        const secondPage = yield* runSearchChat(
          callOf(agent),
          unparsedWire({
            keywords: "nightly",
            sort: "timestamp",
            limit: 1,
            cursor: firstPage.next_cursor,
          }),
        );

        assert.deepEqual(
          idsOf(secondPage).map(([id]) => id),
          [reply.message_id],
        );
        assert.equal(secondPage.next_cursor, undefined);

        // A reaction shows on its message in every read, as Slack's do, given twice standing once, until it is taken off.
        const reactionsOn = (answer: WireRecord) =>
          Array.isArray(answer.messages)
            ? answer.messages.flatMap((message) =>
                isRecord(message) && message.message_id === "p1" ? [message.reactions ?? null] : [],
              )
            : [];

        const reacted = yield* runReactChat(
          callOf(agent),
          unparsedWire({ message_id: "p1", name: "thumbsup" }),
        );

        yield* runReactChat(callOf(agent), unparsedWire({ message_id: "p1", name: "thumbsup" }));
        // Note that any emoji is given by a name Slack gives it, its colons or none.
        yield* runReactChat(callOf(agent), unparsedWire({ message_id: "p1", name: ":tada:" }));

        const unnamed = yield* runReactChat(
          callOf(agent),
          unparsedWire({ message_id: "p1", name: "no_such_emoji" }),
        );

        assert.equal(reacted.status, ACTION_RESULT_STATUS.ACCEPTED);
        assert.equal(unnamed.status, ACTION_RESULT_STATUS.REJECTED);
        assert.deepEqual(reactionsOn(yield* runReadChatMessages(callOf(agent), unparsedWire({}))), [
          [
            { name: "thumbsup", count: 1, users: ["you"] },
            { name: "tada", count: 1, users: ["you"] },
          ],
        ]);

        for (const name of ["thumbsup", "tada"]) {
          yield* runReactChat(
            callOf(agent),
            unparsedWire({ message_id: "p1", name, remove: true }),
          );
        }

        assert.deepEqual(
          reactionsOn(yield* runReadChatThread(callOf(agent), unparsedWire({ message_id: "p1" }))),
          [null],
        );

        // Another Manager's chat holds none of it, its sends reach none of it, and nor do its reactions.
        const strangerReaction = yield* runReactChat(
          callOf(other.agent),
          unparsedWire({ message_id: "p1", name: "thumbsup" }),
        );

        assert.equal(strangerReaction.status, ACTION_RESULT_STATUS.REJECTED);
        const strangers = yield* runReadChatMessages(callOf(other.agent), unparsedWire({}));
        assert.deepEqual(strangers.messages, []);

        const intruding = yield* sent(other.agent, { thread_ts: "p1" });
        assert.equal(intruding.status, ACTION_RESULT_STATUS.REJECTED);

        const searched = yield* runSearchChat(
          callOf(other.agent),
          unparsedWire({ keywords: "nightly" }),
        );

        assert.deepEqual(searched.messages, []);
      }),
  );

  it.effect(
    "a move is told in the turn after it, even where that turn opens a fresh session, and never in the turn after that",
    () =>
      Effect.gen(function* () {
        const { agent, admitted } = yield* openAgent;

        const typedOn = (handed: TurnHanded) =>
          coderTurnMessage(
            admitted,
            agent,
            { kind: SESSION_TURN.TYPED, turnId: undefined },
            handed,
            TURN_STARTS_AT,
          );

        const moved: TurnHanded = {
          moved: { from: { onMac: false }, to: { onMac: true, name: "Studio" } },
        };

        const after = yield* typedOn(handedToFreshSession(moved));
        assert.ok(
          after.text?.startsWith("You moved from the cloud to the developer's Mac `Studio`"),
          after.text ?? "",
        );
        const next = yield* typedOn(after.handed);
        assert.ok(!next.text?.includes("You moved"), next.text ?? "");
      }),
  );

  it.effect(
    "a turn whose request names no zone reads the zone the account keeps, one that names its own reads that, and one with neither reads UTC and says so",
    () =>
      Effect.gen(function* () {
        const { userId, agent, admitted } = yield* openAgent;

        const timeOf = (zone: string | undefined) =>
          Effect.map(
            coderTurnMessage(
              { ...admitted, timeZone: zone },
              agent,
              { kind: SESSION_TURN.TYPED, turnId: undefined },
              {},
              TURN_STARTS_AT,
            ),
            (message) => message.text ?? "",
          );

        const unknown = yield* timeOf(undefined);
        assert.ok(unknown.includes("Their time zone is unknown, so read it as UTC."), unknown);

        yield* writeAccountTimeZone(userId, "America/New_York");
        const kept = yield* timeOf(undefined);
        assert.ok(kept.includes("7:10 PM America/New_York (UTC 00:10), offset -05:00"), kept);
        assert.ok(!kept.includes("unknown"), kept);

        const named = yield* timeOf("Asia/Tokyo");
        assert.ok(named.includes("9:10 AM Asia/Tokyo (UTC 00:10), offset +09:00"), named);
      }),
  );

  it.effect(
    "a typed turn's message hands the task as it stands once after the agent's first turn, then only once someone other than the agent saved the description after its previous turn started, even where the agent then wrote over the same section, and never on its first turn, or for its own notes, and says so where its last edit predates the day its workspace's descriptions are dated from",
    () =>
      Effect.gen(function* () {
        const { userId, agent, admitted } = yield* openAgent;
        assert.ok(agent.taskId !== null);
        const binding = { userId, taskId: agent.taskId };
        const firstTurn = randomUUID();
        const nextTurn = randomUUID();
        let handed: TurnHanded = {};

        // Each typed turn's message, the session keeping what it handed; the task's text, or nothing where it was not handed.
        const typedAt = (turnId: string) =>
          Effect.map(
            Effect.suspend(() =>
              coderTurnMessage(
                admitted,
                agent,
                { kind: SESSION_TURN.TYPED, turnId },
                handed,
                TURN_STARTS_AT,
              ),
            ),
            (message) => {
              handed = message.handed;
              const text = message.text ?? "";

              return text.includes(taskWithLead("")) ? text : undefined;
            },
          );

        const agentNotes = (notes: Parameters<typeof saveNotes>[1]) =>
          Effect.map(
            runAgentEditDescription(
              admitted,
              unparsedWire({ taskId: binding.taskId, notes }),
              0,
              noSandbox,
            ),
            (answer) => answer.status,
          );

        // Our notes before the agent's first turn: that turn opens on the description as its first message.
        yield* TestClock.adjust("1 minute");
        yield* saveNotes(binding, [added("Context", "Invites go by email.")], DEVELOPER);
        assert.equal(yield* typedAt(firstTurn), undefined);
        // The first turn runs, started after our notes.
        yield* ranTurn(admitted, firstTurn, TURN_STARTS_AT);
        // Once the first turn ran, the session hands the task whole once: its threads and brief are new to it.
        assert.ok(yield* typedAt(nextTurn));
        assert.equal(yield* typedAt(nextTurn), undefined);

        // The agent's own notes after its turn started: it wrote them, so there is nothing new to read.
        yield* TestClock.adjust("10 minutes");
        assert.equal(
          yield* agentNotes([added("Approach", "- Invites expire after 7 days.")]),
          ACTION_RESULT_STATUS.ACCEPTED,
        );
        assert.equal(yield* typedAt(nextTurn), undefined);

        // Our notes while that turn ran, and the agent's after them in the same section, which
        // leave the agent the section's last writer: the next typed turn is handed the description all the same.
        yield* TestClock.adjust("1 minute");
        yield* saveNotes(
          binding,
          [added("Approach", "- A withdrawn invite never grants access.")],
          DEVELOPER,
        );
        yield* TestClock.adjust("1 minute");
        assert.equal(
          yield* agentNotes([added("Approach", "- Resending renews the link.")]),
          ACTION_RESULT_STATUS.ACCEPTED,
        );
        const changed = (yield* typedAt(nextTurn)) ?? "";
        assert.ok(changed.includes("A withdrawn invite never grants access."), changed);
        assert.ok(!changed.includes(STALE_WORDS), changed);
        assert.ok(!changed.includes("## This turn is spoken"), changed);

        // A workspace that never turned Task descriptions on dates its descriptions from the day they graduated, so a description last edited before it is said to predate the work since.
        yield* Database.use((db) =>
          db
            .delete(workspaceExperiment)
            .where(eq(workspaceExperiment.organizationId, agent.organizationId)),
        );
        yield* TestClock.adjust("1 minute");
        yield* saveNotes(
          binding,
          [added("Approach", "- Only admins withdraw invites.")],
          DEVELOPER,
        );
        const undated = (yield* typedAt(nextTurn)) ?? "";
        assert.ok(undated.includes("Only admins withdraw invites."), undated);
        assert.ok(undated.includes(STALE_WORDS), undated);
      }),
  );

  it.effect(
    "an agent's first turn, with Memory on, is handed the memories of its own workspace its task and words find, never another workspace's, one that matches nothing, or any on a later turn, and nothing at all with Memory off",
    () =>
      Effect.gen(function* () {
        const { userId, agent, admitted } = yield* openAgent;
        const elsewhere = yield* openWorkspace(userId);

        const kept = (workspaceId: string, text: string) =>
          Effect.map(rememberMemory(workspaceId, userId, text, undefined), keptId);

        const invitations = yield* kept(
          agent.organizationId,
          "Invitation emails go out through the mail queue.",
        );

        const releases = yield* kept(
          agent.organizationId,
          "Release notes are dated in Eastern time.",
        );

        yield* kept(elsewhere, "Invitations in the other workspace expire after a day.");

        const recalls = Effect.map(
          tallyMemoryRecalls(agent.organizationId, [invitations, releases]),
          (tallies) => [invitations, releases].map((id) => tallies.get(id)?.recalls30d),
        );

        const firstTurn = randomUUID();

        const typedAt = (turnId: string) =>
          Effect.map(
            coderTurnMessage(
              admitted,
              agent,
              { kind: SESSION_TURN.TYPED, turnId, words: "Send the invitation email." },
              {},
              TURN_STARTS_AT,
            ),
            (message) => message.text ?? "",
          );

        const off = yield* typedAt(firstTurn);
        assert.ok(!off.includes("What the workspace remembers"), off);
        assert.deepEqual(yield* recalls, [0, 0]);

        yield* experimentInTestWorkspace(userId, EXPERIMENT.MEMORY);
        const first = yield* typedAt(firstTurn);
        assert.ok(first.includes("Invitation emails go out through the mail queue."), first);
        assert.ok(!first.includes("Eastern time"), first);
        assert.ok(!first.includes("other workspace"), first);
        // The memory the turn was handed is logged as recalled, and only it.
        assert.deepEqual(yield* recalls, [1, 0]);

        yield* ranTurn(admitted, firstTurn, TURN_STARTS_AT);
        const later = yield* typedAt(randomUUID());
        assert.ok(!later.includes("What the workspace remembers"), later);
      }),
  );
});
