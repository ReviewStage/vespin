import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { readMemberPreferences, writeMemberPreferences } from "@repo/database/models/account-store";
import { type Agent, createAgent } from "@repo/database/models/agent-store";
import { bookAgentWakeup } from "@repo/database/models/agent-wakeups";
import {
  createAutomation,
  updateAutomationCommitted,
} from "@repo/database/models/automation-store";
import { writeManagerChatMessage } from "@repo/database/models/manager-chat-messages";
import { reactMessage } from "@repo/database/models/manager-chat-reactions";
import { tallyMemoryRecalls } from "@repo/database/models/memory-recall-store";
import {
  type MemoryOutcome,
  rememberMemory,
  WORKSPACE_MEMORIES,
} from "@repo/database/models/memory-store";
import { storeWriter } from "@repo/database/models/writer";
import { user } from "@repo/database/schemas/auth";
import { inboxMessage } from "@repo/database/schemas/inbox-message";
import { task } from "@repo/database/schemas/task";
import { workspaceExperiment } from "@repo/database/schemas/workspace-experiment";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import {
  getTestDB,
  joinWorkspace,
  openInboxItem,
  openManagerAgent,
  openPrivateTask,
  openWorkspace,
  startTask,
} from "@repo/database/testing";
import { AGENT_PAYER } from "@repo/features/agent-wire";
import {
  AUTOMATION_ACTION,
  AUTOMATION_DEFAULT_GUARDS,
  AUTOMATION_TARGET,
  AUTOMATION_TRIGGER,
} from "@repo/features/automation-wire";
import { MANAGER_CHAT_AUTHOR, type ManagerChatAuthor } from "@repo/features/manager-chat-live";
import { TASK_STATUS, type TaskStatus } from "@repo/features/task-wire";
import { RUN_STATUS, RUN_TURN_ORIGIN, TURN_TRIGGER } from "@repo/features/turn-run";
import { sessionKey } from "@repo/runtime/vocabulary";
import { GRADUATED_WORKSPACE_EXPERIMENT, WORKING_STYLE, workingStyleFrom } from "@repo/settings";
import { isWireArray } from "@repo/wire";
import { eq } from "drizzle-orm";
import { Clock, DateTime, Effect, Option, Predicate } from "effect";
import { SqlClient } from "effect/sql";
import {
  ACTION_RESULT_STATUS,
  isRecord,
  RUN_EVENT,
  TURN_ORIGIN,
  unparsedWire,
  type WireRecord,
} from "../../core.js";
import {
  recordingProductAnalytics,
  SERVER_EVENT,
  SERVER_MEMORY_SEARCH_VIA,
} from "../../events/server-events.js";
import { SlackBot, slackBotOver } from "../../slack/slack-bot.js";
import { fakeAgentSessions } from "../../testing/agents-app-support.js";
import { openGithubUser } from "../../testing/github-app-fake.js";
import { AGENT_CALLER, type AgentCall } from "../agent-tools.js";
import type { AdmittedConversation } from "../sessions/admitted-conversation.js";
import type { InboxSandboxDoor } from "./inbox-image.js";
import {
  runReactChat,
  runReadChatMessages,
  runReadChatThread,
  runSearchChat,
} from "./manager-chat-tools.js";
import { pinnedMemoriesOf } from "./pinned-memory-lines.js";
import { runSendToUser } from "./send-to-user-tool.js";
import { CODER_TOOL_SET } from "./tool-set.js";
import {
  handedAfterCompaction,
  handedToFreshSession,
  type PromptHeld,
  REACTIONS_HANDED,
  type TurnHanded,
} from "./turn-context.js";
import {
  coderTurnMessage,
  compactNativeTurnHanded,
  landNativeTurnHanded,
  readNativeTurnHanded,
  recordNativePromptHeld,
  recordNativeTurnHanded,
} from "./turn-message.js";
import { managerWorkingState, WORKING_STATE } from "./working-state.js";

const DESCRIPTION_TEXT = "# Teammate invitations\n\n## Goal\n\nInvite a teammate by email.\n";

const TURN_STARTS_AT = 10 * 60_000;

const ANALYTICS = recordingProductAnalytics();

const noSandbox: InboxSandboxDoor = () => Promise.reject(new Error("the sandbox was opened"));

const NO_SLACK = slackBotOver(() => Effect.die("Slack was called"));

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

const openManager = Effect.gen(function* () {
  const userId = yield* openGithubUser();

  const agent: Agent = yield* openManagerAgent(userId);

  const admitted: AdmittedConversation = {
    caller: userId,
    target: { userId, conversationId: agent.conversationId },
    runtimeSessionId: undefined,
    timeZone: undefined,
  };

  return { userId, agent, admitted };
});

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

function keptId(outcome: MemoryOutcome): string {
  assert.ok("memory" in outcome, `nothing was written: ${outcome.kind}`);

  return outcome.memory.id;
}

it.layer(getTestDB())("a coding agent's turn message", (it) => {
  it.effect(
    "a Manager replies in a thread by its parent's or a reply's id, reads its own chat and threads and searches them, reacts on its messages and takes its reaction off, and reaches nothing of another Manager's chat",
    () =>
      Effect.gen(function* () {
        const opened = yield* openManager;
        const other = yield* openManager;
        const { agent } = opened;
        const now = new Date(yield* Clock.currentTimeMillis);

        yield* writeManagerChatMessage(yield* memberDb(opened.userId), {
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
            unparsedWire({
              text: "All green, nightly too.",
              intent: "answer",
              to: `[@Owner](https://vespin.dev/acme/person/${caller.userId})`,
              ...input,
            }),
            noSandbox,
          ).pipe(Effect.provideService(SlackBot, NO_SLACK));

        const reply = yield* sent(agent, { thread: "p1", reply_broadcast: true });
        assert.equal(reply.thread, "p1");
        assert.ok(Predicate.isString(reply.message_id), JSON.stringify(reply));

        const again = yield* sent(agent, { thread: reply.message_id });
        assert.equal(again.thread, "p1");

        const unknown = yield* sent(agent, { thread: "nope" });
        assert.equal(unknown.status, ACTION_RESULT_STATUS.REJECTED);
        assert.match(String(unknown.reason), /No message in your chat has the id nope/u);

        const idsOf = (answer: WireRecord) =>
          isWireArray(answer.messages)
            ? answer.messages.map((message) =>
                isRecord(message) ? [message.message_id, message.thread ?? null] : [],
              )
            : [];

        const top = yield* runReadChatMessages(callOf(agent), unparsedWire({}));
        assert.deepEqual(idsOf(top), [["p1", null]]);

        const counted = isWireArray(top.messages) ? top.messages[0] : undefined;
        assert.equal(isRecord(counted) ? counted.reply_count : undefined, 2);

        const thread = yield* runReadChatThread(
          callOf(agent),
          unparsedWire({ thread: again.message_id }),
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

        const reactionsOn = (answer: WireRecord) =>
          isWireArray(answer.messages)
            ? answer.messages.flatMap((message) =>
                isRecord(message) && message.message_id === "p1" ? [message.reactions ?? null] : [],
              )
            : [];

        const reacted = yield* runReactChat(
          callOf(agent),
          unparsedWire({ message_id: "p1", name: "thumbsup" }),
        );

        yield* runReactChat(callOf(agent), unparsedWire({ message_id: "p1", name: "thumbsup" }));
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
          reactionsOn(yield* runReadChatThread(callOf(agent), unparsedWire({ thread: "p1" }))),
          [null],
        );

        const strangerReaction = yield* runReactChat(
          callOf(other.agent),
          unparsedWire({ message_id: "p1", name: "thumbsup" }),
        );

        assert.equal(strangerReaction.status, ACTION_RESULT_STATUS.REJECTED);
        const strangers = yield* runReadChatMessages(callOf(other.agent), unparsedWire({}));
        assert.deepEqual(strangers.messages, []);

        const intruding = yield* sent(other.agent, { thread: "p1" });
        assert.equal(intruding.status, ACTION_RESULT_STATUS.REJECTED);

        const searched = yield* runSearchChat(
          callOf(other.agent),
          unparsedWire({ keywords: "nightly" }),
        );

        assert.deepEqual(searched.messages, []);
      }),
  );

  it.effect(
    "an agent's first turn is handed the memories of its own workspace its task and words find, never another workspace's, one that matches nothing, or any on a later turn",
    () =>
      Effect.gen(function* () {
        const { userId, agent, admitted } = yield* openAgent;
        const elsewhere = yield* openWorkspace(userId);

        const kept = (workspaceId: string, text: string) =>
          Effect.map(
            Effect.flatMap(memberDb(userId), (db) =>
              rememberMemory(db, workspaceId, text, undefined),
            ),
            keptId,
          );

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
              { turnId, words: "Send the invitation email." },
              {},
              TURN_STARTS_AT,
            ),
            (message) => message.text ?? "",
          );

        const first = yield* typedAt(firstTurn);
        assert.ok(first.includes("Invitation emails go out through the mail queue."), first);
        assert.ok(!first.includes("Eastern time"), first);
        assert.ok(!first.includes("other workspace"), first);
        assert.deepEqual(yield* recalls, [1, 0]);

        yield* ranTurn(admitted, firstTurn, TURN_STARTS_AT);
        const later = yield* typedAt(randomUUID());
        assert.ok(!later.includes("What the workspace remembers"), later);

        expect(
          ANALYTICS.recorded
            .filter((event) => event.workspaceId === agent.organizationId)
            .filter((event) => event.name === SERVER_EVENT.MEMORY_SEARCH)
            .map((event) => event.properties),
        ).toEqual([{ via: SERVER_MEMORY_SEARCH_VIA.TURN, results: 1, agent_id: agent.id }]);
      }).pipe(Effect.provide(ANALYTICS.layer)),
  );

  const pinMemory = (workspaceId: string, userId: string, text: string, replaces?: string) =>
    Effect.map(
      Effect.flatMap(memberDb(userId), (db) =>
        rememberMemory(
          db,
          workspaceId,
          text,
          replaces,
          undefined,
          WORKSPACE_MEMORIES,
          undefined,
          true,
        ),
      ),
      (outcome) => ("memory" in outcome ? outcome.memory : assert.fail(outcome.kind)),
    );

  const unpinMemory = (workspaceId: string, userId: string, id: string, text: string) =>
    Effect.flatMap(memberDb(userId), (db) =>
      rememberMemory(db, workspaceId, text, id, undefined, WORKSPACE_MEMORIES, undefined, false),
    );

  const heldNow = (agent: Agent) =>
    Effect.gen(function* () {
      const preferences = yield* readMemberPreferences(
        yield* memberDb(agent.userId),
        agent.organizationId,
      );

      const held: PromptHeld = {
        rules: yield* pinnedMemoriesOf(agent),
        workingStyle: workingStyleFrom(preferences?.preferences.workingStyle),
      };

      return held;
    });

  const typedWith =
    (admitted: AdmittedConversation, agent: Agent) =>
    (handed: TurnHanded, fresh = false, held?: PromptHeld) =>
      coderTurnMessage(
        admitted,
        agent,
        { turnId: randomUUID(), words: "Go on.", fresh },
        handed,
        TURN_STARTS_AT,
        held === undefined ? Effect.succeedNone : Effect.succeedSome(held),
      );

  const STYLE_CHANGED = "changed their working style";

  const BALANCED_LINE =
    "Arm auto-merge with `gh pr merge --auto` on a pull request with no visible change";

  const changedLines = (text: string | undefined) =>
    (text ?? "")
      .split("\n")
      .filter(
        (line) => line.startsWith("Pinned memories changed:") || line.includes(STYLE_CHANGED),
      );

  it.effect(
    "a working style changed after a session's instructions were written is handed once on the next turn, and a fresh session's instructions already carry it",
    () =>
      Effect.gen(function* () {
        const { userId, agent, admitted } = yield* openAgent;
        const typed = typedWith(admitted, agent);

        const opening = yield* typed({}, true, yield* heldNow(agent));
        expect(opening.text ?? "").not.toContain(STYLE_CHANGED);

        yield* writeMemberPreferences(yield* memberDb(userId), agent.organizationId, {
          workingStyle: WORKING_STYLE.BALANCED,
        });

        const changed = yield* typed(opening.handed);
        expect(changed.text ?? "").toContain(STYLE_CHANGED);
        expect(changed.text ?? "").toContain(BALANCED_LINE);

        const after = yield* typed(changed.handed);
        expect(after.text ?? "").not.toContain(STYLE_CHANGED);

        const compacted = yield* typed(handedAfterCompaction(after.handed));
        expect(compacted.text ?? "").toContain(BALANCED_LINE);

        const fresh = yield* typed(
          handedToFreshSession(compacted.handed),
          true,
          yield* heldNow(agent),
        );

        expect(fresh.text ?? "").not.toContain(STYLE_CHANGED);
        expect((yield* typed(handedAfterCompaction(fresh.handed))).text ?? "").not.toContain(
          STYLE_CHANGED,
        );

        const unrecorded = yield* typed({});
        expect(unrecorded.text ?? "").toContain(BALANCED_LINE);
      }),
  );

  it.effect(
    "a memory pinned, corrected, or unpinned mid-session is handed once as one Pinned memories changed line, and a fresh session, whose instructions hold them, or a compaction is handed none",
    () =>
      Effect.gen(function* () {
        const { userId, agent, admitted } = yield* openAgent;
        const workspaceId = agent.organizationId;
        const pnpm = yield* pinMemory(workspaceId, userId, "Use pnpm, never npm.");
        const typed = typedWith(admitted, agent);

        const opening = yield* typed({}, true, yield* heldNow(agent));
        expect(changedLines(opening.text)).toEqual([]);
        expect(changedLines((yield* typed(opening.handed)).text)).toEqual([]);

        const dates = yield* pinMemory(workspaceId, userId, "Write dates in Eastern time.");
        const added = yield* typed(opening.handed);

        expect(changedLines(added.text)).toEqual([
          "Pinned memories changed: + Write dates in Eastern time.",
        ]);

        const settled = yield* typed(added.handed);
        expect(changedLines(settled.text)).toEqual([]);

        yield* rememberMemory(
          yield* memberDb(userId),
          workspaceId,
          "Use pnpm, never yarn.",
          pnpm.id,
        );
        const edited = yield* typed(settled.handed);

        expect(changedLines(edited.text)).toEqual([
          "Pinned memories changed: − Use pnpm, never npm. + Use pnpm, never yarn.",
        ]);

        yield* unpinMemory(workspaceId, userId, dates.id, dates.text);
        const deleted = yield* typed(edited.handed);
        expect(changedLines(deleted.text)).toEqual([
          "Pinned memories changed: − Write dates in Eastern time.",
        ]);

        const compacted = yield* typed(handedAfterCompaction(deleted.handed));
        expect(changedLines(compacted.text)).toEqual([
          "Pinned memories changed: − Use pnpm, never npm. + Use pnpm, never yarn.",
        ]);

        const fresh = yield* typed(
          handedToFreshSession(compacted.handed),
          true,
          yield* heldNow(agent),
        );

        expect(changedLines(fresh.text)).toEqual([]);
        expect(changedLines((yield* typed(handedAfterCompaction(fresh.handed))).text)).toEqual([]);
      }),
  );

  const PROMPT_CHANGES = [
    {
      name: "a pinned memory",
      change: (agent: Agent) =>
        Effect.asVoid(pinMemory(agent.organizationId, agent.userId, "Use pnpm, never npm.")),
      told: ["Pinned memories changed: + Use pnpm, never npm."],
    },
    {
      name: "a working style",
      change: (agent: Agent) =>
        Effect.flatMap(memberDb(agent.userId), (db) =>
          writeMemberPreferences(db, agent.organizationId, {
            workingStyle: WORKING_STYLE.BALANCED,
          }),
        ),
      told: [expect.stringContaining(BALANCED_LINE)],
    },
  ];

  it.effect.each(PROMPT_CHANGES)(
    "$name changed between a fresh session's prompt and its first turn is handed on that turn, and only once",
    ({ change, told }) =>
      Effect.gen(function* () {
        const { agent, admitted } = yield* openAgent;
        const typed = typedWith(admitted, agent);
        const held = yield* heldNow(agent);
        yield* change(agent);

        const first = yield* typed({}, true, held);
        expect(changedLines(first.text)).toEqual(told);
        expect(changedLines((yield* typed(first.handed)).text)).toEqual([]);
      }),
  );

  it.effect.each(PROMPT_CHANGES)(
    "$name handed mid-session and then held by a resumed session's rebuilt prompt is never handed again, a compaction included",
    ({ change, told }) =>
      Effect.gen(function* () {
        const { agent, admitted } = yield* openAgent;
        const { target } = admitted;
        const typed = typedWith(admitted, agent);

        const opening = yield* typed({}, true, yield* heldNow(agent));
        yield* recordNativeTurnHanded(target, opening.handed);
        yield* change(agent);

        const changed = yield* typed(yield* readNativeTurnHanded(target));
        expect(changedLines(changed.text)).toEqual(told);
        yield* recordNativeTurnHanded(target, changed.handed);

        yield* recordNativePromptHeld(target, yield* heldNow(agent), false);
        const resumed = yield* typed(yield* readNativeTurnHanded(target));
        expect(changedLines(resumed.text)).toEqual([]);
        yield* recordNativeTurnHanded(target, resumed.handed);

        yield* compactNativeTurnHanded(target);
        expect(changedLines((yield* typed(yield* readNativeTurnHanded(target))).text)).toEqual([]);
      }),
  );

  it.effect.each(PROMPT_CHANGES)(
    "$name changed after a fresh session's first line was queued, and held by the prompt of the launch after one that failed before its config, is never handed",
    ({ change }) =>
      Effect.gen(function* () {
        const { agent, admitted } = yield* openAgent;
        const { userId } = admitted.target;
        const { target } = admitted;
        const typed = typedWith(admitted, agent);
        yield* pinMemory(agent.organizationId, userId, "Open pull requests ready.");

        const queued = yield* typed({}, true);
        expect(changedLines(queued.text)).toEqual([]);
        yield* change(agent);

        yield* recordNativePromptHeld(target, yield* heldNow(agent), true);
        yield* landNativeTurnHanded(target, queued.handed);

        expect(changedLines((yield* typed(yield* readNativeTurnHanded(target))).text)).toEqual([]);
      }),
  );

  const reactingTo = (agent: Agent, member: string, messageId: string) => {
    return (kind: string, emoji: string, at: number, reacted = true) =>
      reactMessage(member, {
        agentId: agent.id,
        messageId,
        by: MANAGER_CHAT_AUTHOR.PERSON,
        kind,
        emoji,
        reacted,
        now: new Date(at),
      });
  };

  const chatMessage = (agent: Agent, authorKind: ManagerChatAuthor, text: string) =>
    Effect.gen(function* () {
      const byMember = authorKind === MANAGER_CHAT_AUTHOR.PERSON;
      const id = randomUUID();

      yield* writeManagerChatMessage(yield* memberDb(agent.userId), {
        agentId: agent.id,
        id,
        clientKey: randomUUID(),
        authorKind,
        authorUserId: byMember ? agent.userId : null,
        authorName: "Ada",
        text,
        attachments: [],
        inReplyTo: null,
        broadcast: false,
        turnId: null,
        lineId: null,
        now: new Date(TURN_STARTS_AT),
      });

      const [row] = yield* Database.use((db) =>
        db.select({ id: inboxMessage.id }).from(inboxMessage).where(eq(inboxMessage.chatId, id)),
      );

      return row?.id ?? assert.fail("the message was not written");
    });

  const threadMessage = (agent: Agent) =>
    Effect.gen(function* () {
      const itemId = yield* openInboxItem(
        agent.userId,
        agent.organizationId,
        agent.taskId,
        agent.id,
        false,
      );

      const [row] = yield* Database.use((db) =>
        db
          .select({ id: inboxMessage.id })
          .from(inboxMessage)
          .where(eq(inboxMessage.itemId, itemId)),
      );

      return row?.id ?? assert.fail("the thread has no message");
    });

  const namedMember = (userId: string, name: string) =>
    Database.use((db) => db.update(user).set({ name }).where(eq(user.id, userId)));

  const REACTIONS_LEAD = "Reactions members added to your messages";

  const reactionLines = (text: string | undefined) =>
    (text ?? "")
      .split("\n\n")
      .filter((part) => part.startsWith(REACTIONS_LEAD))
      .flatMap((part) => part.split("\n").slice(1));

  const REACTED_AGENTS = [
    {
      name: "a Manager",
      opened: Effect.flatMap(openManager, (opened) =>
        Effect.map(
          chatMessage(opened.agent, MANAGER_CHAT_AUTHOR.AGENT, "Rebase onto main?"),
          (messageId) => ({ ...opened, messageId }),
        ),
      ),
    },
    {
      name: "a coding agent",
      opened: Effect.flatMap(openAgent, (opened) =>
        Effect.map(threadMessage(opened.agent), (messageId) => ({ ...opened, messageId })),
      ),
    },
  ];

  it.effect.each(REACTED_AGENTS)(
    "$name is handed members' new reactions once, on its next turn, and none that were taken off before it",
    ({ opened }) =>
      Effect.gen(function* () {
        const { userId, agent, admitted, messageId } = yield* opened;
        const teammate = yield* openGithubUser();
        yield* joinWorkspace(agent.organizationId, teammate);
        yield* namedMember(userId, "Ada");
        yield* namedMember(teammate, "Grace");
        const typed = typedWith(admitted, agent);
        const byOwner = reactingTo(agent, userId, messageId);
        const byTeammate = reactingTo(agent, teammate, messageId);

        const first = yield* typed({});
        expect(first.text ?? "").not.toContain(REACTIONS_LEAD);

        yield* byOwner("eyes", "👀", TURN_STARTS_AT + 1);
        yield* byOwner("eyes", "👀", TURN_STARTS_AT + 2, false);
        const takenOff = yield* typed(first.handed);
        expect(takenOff.text ?? "").not.toContain(REACTIONS_LEAD);

        yield* byOwner("thumbsup", "👍", TURN_STARTS_AT + 3);
        yield* byTeammate("thumbsup", "👍", TURN_STARTS_AT + 4);
        yield* byTeammate("tada", "🎉", TURN_STARTS_AT + 5);
        const reacted = yield* typed(takenOff.handed);
        expect(reactionLines(reacted.text)).toEqual([
          '- "Rebase onto main?": 👍 Ada, Grace; 🎉 Grace',
        ]);

        for (const handed of [
          reacted.handed,
          handedAfterCompaction(reacted.handed),
          handedToFreshSession(reacted.handed),
        ]) {
          expect((yield* typed(handed)).text ?? "").not.toContain(REACTIONS_LEAD);
        }

        yield* byOwner("rocket", "🚀", TURN_STARTS_AT + 6);
        expect(reactionLines((yield* typed(reacted.handed)).text)).toEqual([
          '- "Rebase onto main?": 🚀 Ada',
        ]);
      }),
  );

  it.effect(
    "a burst of reactions is cut to the newest, the words they are on too, and a reaction on a member's message or another agent's is not handed",
    () =>
      Effect.gen(function* () {
        const { userId, agent, admitted } = yield* openManager;
        const other = yield* openManagerAgent(userId, agent.organizationId);
        yield* namedMember(userId, "Ada");
        const typed = typedWith(admitted, agent);
        const first = yield* typed({});

        const asked = yield* chatMessage(agent, MANAGER_CHAT_AUTHOR.PERSON, "Is it out?");
        const elsewhere = yield* chatMessage(other, MANAGER_CHAT_AUTHOR.AGENT, "Not yours.");
        yield* reactingTo(agent, userId, asked)("eyes", "👀", TURN_STARTS_AT + 1);
        yield* reactingTo(other, userId, elsewhere)("eyes", "👀", TURN_STARTS_AT + 1);
        const none = yield* typed(first.handed);
        expect(none.text ?? "").not.toContain(REACTIONS_LEAD);

        const long = yield* chatMessage(
          agent,
          MANAGER_CHAT_AUTHOR.AGENT,
          "Shipped it. ".repeat(50),
        );

        const react = reactingTo(agent, userId, long);

        for (let at = 0; at < REACTIONS_HANDED.LIMIT + 3; at += 1) {
          yield* react(`kind-${at}`, `:${at}:`, TURN_STARTS_AT + 10 + at);
        }

        const burst = yield* typed(none.handed);
        const [left, line = "", ...more] = reactionLines(burst.text);
        expect(left).toBe("- 3 earlier, not shown");
        expect(line).toContain(":12: Ada");
        expect(line).not.toContain(":2: Ada");
        expect(line.length).toBeLessThan(250);
        expect(more).toEqual([]);
        expect((yield* typed(burst.handed)).text ?? "").not.toContain(REACTIONS_LEAD);
      }),
  );

  const WORKING_STATE_BLOCK = /<working-state>\n[\s\S]*\n<\/working-state>/u;

  const workingStateIn = (text: string | undefined) => WORKING_STATE_BLOCK.exec(text ?? "")?.[0];

  const bookedFor = (agent: Agent, prompt: string) =>
    bookAgentWakeup(agent.id, { at: new Date(TURN_STARTS_AT + 60_000), prompt });

  const automationOn = (agent: Agent, name: string, enabled = true) =>
    Effect.gen(function* () {
      const db = yield* memberDb(agent.userId);

      const made = Option.getOrThrow(
        yield* createAutomation(db, {
          organizationId: agent.organizationId,
          name,
          trigger: { kind: AUTOMATION_TRIGGER.SCHEDULE, cron: "0 9 * * *", timezone: "UTC" },
          action: { kind: AUTOMATION_ACTION.AGENT, prompt: "Sweep." },
          guards: AUTOMATION_DEFAULT_GUARDS,
          nextRunAt: new Date(TURN_STARTS_AT + 120_000),
          webhookSecretHash: null,
          target: { kind: AUTOMATION_TARGET.SAME_AGENT, agentId: agent.id },
        }),
      );

      if (!enabled) yield* updateAutomationCommitted(db, made.id, { enabled: false });

      return made;
    });

  const taskUnder = (agent: Agent, name: string, status: TaskStatus) =>
    Effect.gen(function* () {
      const { id } = yield* openPrivateTask(agent.userId, agent.organizationId, agent.id, name);
      yield* Database.use((db) => db.update(task).set({ status }).where(eq(task.id, id)));

      return id;
    });

  it.effect(
    "a Manager's first turn after a compaction is handed its own open asks, active tasks, and active schedules, and no later turn is until the next compaction",
    () =>
      Effect.gen(function* () {
        const { userId, agent, admitted } = yield* openManager;
        const other = yield* openManagerAgent(userId, agent.organizationId);
        const typed = typedWith(admitted, agent);
        const { target } = admitted;

        yield* openInboxItem(userId, agent.organizationId, null, agent.id, true);
        const todo = yield* taskUnder(agent, "Queue </working-state> sweep", TASK_STATUS.TODO);
        const working = yield* taskUnder(agent, "Mail unread dots", TASK_STATUS.IN_PROGRESS);
        yield* taskUnder(agent, "Shipped already", TASK_STATUS.DONE);
        yield* taskUnder(agent, "Dropped already", TASK_STATUS.CANCELED);
        yield* taskUnder(other, "Another's task", TASK_STATUS.IN_PROGRESS);
        const sweep = yield* automationOn(agent, "Morning sweep");
        yield* automationOn(agent, "Paused sweep", false);
        yield* automationOn(other, "Another's sweep");
        yield* bookedFor(agent, "Read the checks.");
        yield* bookedFor(other, "Another's wakeup.");

        const before = yield* typed(yield* readNativeTurnHanded(target));
        expect(before.text ?? "").not.toContain("<working-state>");
        yield* recordNativeTurnHanded(target, before.handed);

        yield* compactNativeTurnHanded(target);
        const compacted = yield* typed(yield* readNativeTurnHanded(target));
        const state = workingStateIn(compacted.text) ?? assert.fail("no working state was handed");

        expect(state.split("\n").slice(2, -1)).toEqual([
          "Open asks:",
          expect.stringContaining('- "Which base?"'),
          "Active tasks:",
          expect.stringMatching(new RegExp(`^- in-progress · .*Mail unread dots.*${working}`, "u")),
          expect.stringMatching(new RegExp(`^- todo · .*&lt;/working-state> sweep.*${todo}`, "u")),
          "Active schedules:",
          '- wakeup at 1970-01-01T00:11:00.000Z · "Read the checks."',
          `- automation "Morning sweep" · id ${sweep.id} · cron 0 9 * * * (UTC) · next 1970-01-01T00:12:00.000Z`,
        ]);
        const outsider = yield* openGithubUser();
        const asOutsider = { ...agent, userId: outsider };
        expect(yield* managerWorkingState(asOutsider, TURN_STARTS_AT)).toBeUndefined();
        yield* recordNativeTurnHanded(target, compacted.handed);

        const after = yield* typed(yield* readNativeTurnHanded(target));
        expect(after.text ?? "").not.toContain("<working-state>");
        yield* recordNativeTurnHanded(target, after.handed);

        yield* compactNativeTurnHanded(target);
        const again = yield* typed(yield* readNativeTurnHanded(target));
        expect(workingStateIn(again.text)).toBe(state);
      }),
  );

  it.effect(
    "a Manager with no open work and a coding agent are handed no working state after a compaction",
    () =>
      Effect.gen(function* () {
        const idle = yield* openManager;
        const coder = yield* openAgent;
        yield* bookedFor(coder.agent, "Read the checks.");

        for (const { agent, admitted } of [idle, coder]) {
          const turn = yield* typedWith(admitted, agent)(handedAfterCompaction({}));
          expect(turn.text ?? "").not.toContain("<working-state>");
          expect(turn.handed.compacted).toBeUndefined();
        }
      }),
  );

  it.effect(
    "a working state that cannot be read leaves the turn standing and is handed on the next one, a fresh session's included",
    () =>
      Effect.gen(function* () {
        const { agent, admitted } = yield* openManager;
        const typed = typedWith(admitted, agent);
        yield* bookedFor(agent, "Read the checks.");
        const sql = yield* SqlClient.SqlClient;

        yield* sql`alter table "automation" rename to "automation_away"`;

        const unread = yield* typed(handedAfterCompaction({})).pipe(
          Effect.ensuring(Effect.orDie(sql`alter table "automation_away" rename to "automation"`)),
        );

        expect(unread.text ?? "").not.toContain("<working-state>");

        const restarted = yield* typed(handedToFreshSession(unread.handed), true);
        expect(workingStateIn(restarted.text)).toContain("Read the checks.");

        const next = yield* typed(unread.handed);
        expect(workingStateIn(next.text)).toContain("Read the checks.");
        expect(next.handed.compacted).toBeUndefined();
      }),
  );

  it.effect("a long working state is cut to its caps and says how much it left out", () =>
    Effect.gen(function* () {
      const { agent, admitted } = yield* openManager;
      const long = "Sort the backlog. ".repeat(10);

      for (let made = 0; made < WORKING_STATE.TASKS + 2; made += 1) {
        yield* taskUnder(agent, long, TASK_STATUS.BACKLOG);
      }

      const turn = yield* typedWith(admitted, agent)(handedAfterCompaction({}));
      const lines = (workingStateIn(turn.text) ?? "").split("\n");
      expect(lines.filter((line) => line.startsWith("- backlog"))).toHaveLength(
        WORKING_STATE.TASKS,
      );
      expect(lines).toContain("- 2 more, not shown");
      expect(Math.max(...lines.map((line) => line.length))).toBeLessThan(300);
    }),
  );
});
