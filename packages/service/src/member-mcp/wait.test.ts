import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { type Agent, readAgent } from "@repo/database/models/agent-store";
import { writeManagerChatMessage } from "@repo/database/models/manager-chat-messages";
import { inboxItem } from "@repo/database/schemas/inbox";
import {
  createTask,
  getTestDB,
  openInboxItem,
  openManagerAgent,
  openTaskAgent,
  openWorkspace,
} from "@repo/database/testing";
import { INBOX_STATUS } from "@repo/features/inbox-wire";
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import { RUN_STATUS } from "@repo/features/turn-run";
import { eq } from "drizzle-orm";
import { Clock, Effect, Fiber, Option, Schema } from "effect";
import { TestClock } from "effect/testing";
import { AGENT_CALLER } from "../agents/agent-tools.js";
import { modelCatalogOf } from "../providers/model-catalog.js";
import { endedAt } from "../testing/agent-turns.js";
import { openGithubUser } from "../testing/github-app-fake.js";
import { AGENT_WAIT_OUTCOME, runWaitForAgent, waitCursorBefore } from "./wait.js";

const CLIENT_TOOL_TIMEOUT_SECONDS = 60;

const decodeWait = Schema.decodeUnknownSync(
  Schema.Struct({
    outcome: Schema.String,
    cursor: Schema.String,
    waitedSeconds: Schema.Number,
    asks: Schema.Array(Schema.Struct({ threadId: Schema.String })),
  }),
);

const decodeReply = Schema.decodeUnknownSync(
  Schema.Struct({
    outcome: Schema.String,
    cursor: Schema.String,
    reply: Schema.optionalKey(
      Schema.Struct({
        id: Schema.String,
        threadRoot: Schema.optionalKey(Schema.String),
        text: Schema.String,
      }),
    ),
  }),
);

const chatSaid = (
  manager: Agent,
  said: {
    readonly id: string;
    readonly text: string;
    readonly member?: string;
    readonly inReplyTo?: string;
    readonly turnId?: string;
  },
) =>
  Effect.gen(function* () {
    const now = new Date(yield* Clock.currentTimeMillis);

    yield* writeManagerChatMessage(yield* memberDb(manager.userId), {
      agentId: manager.id,
      id: said.id,
      clientKey: randomUUID(),
      authorKind:
        said.member === undefined ? MANAGER_CHAT_AUTHOR.AGENT : MANAGER_CHAT_AUTHOR.PERSON,
      authorUserId: said.member ?? null,
      authorName: said.member === undefined ? "Chief of Staff" : "Ada Lovelace",
      text: said.text,
      attachments: [],
      inReplyTo: said.inReplyTo ?? null,
      broadcast: false,
      turnId: said.turnId ?? null,
      lineId: null,
      now,
    });
  });

const untilJoined = <A, E>(held: Fiber.Fiber<A, E>) =>
  TestClock.adjust("10 seconds").pipe(
    Effect.andThen(Effect.sync(() => held.pollUnsafe() !== undefined)),
    Effect.repeat({ until: (done) => done }),
    Effect.andThen(Fiber.join(held)),
  );

it.layer(getTestDB())("wait_for_agent", (it) => {
  it.effect(
    "a cursor taken before a send holds past the turn that stood when it was taken, answering still working within an MCP client's 60-second tool limit, where a wait with none answers that turn as ended",
    () =>
      Effect.gen(function* () {
        const userId = yield* openGithubUser();
        const workspaceId = yield* openWorkspace(userId);
        const task = yield* createTask(userId, { organizationId: workspaceId, name: "Seats" });
        const agentId = yield* openTaskAgent(userId, workspaceId, task.id);

        const call = {
          caller: { kind: AGENT_CALLER.MEMBER, userId, workspaceId, clientId: randomUUID() },
        };

        const cursor = Option.getOrThrow(yield* waitCursorBefore(call, agentId));
        const unnamed = yield* runWaitForAgent(call, { agentId });
        const held = yield* Effect.forkChild(runWaitForAgent(call, { agentId, cursor }));
        const waited = yield* untilJoined(held);

        expect(unnamed).toMatchObject({ outcome: AGENT_WAIT_OUTCOME.ENDED });
        expect(waited).toMatchObject({ outcome: AGENT_WAIT_OUTCOME.STILL_WORKING, cursor });
        expect(decodeWait(waited).waitedSeconds).toBeLessThan(CLIENT_TOOL_TIMEOUT_SECONDS);
      }).pipe(Effect.provide(modelCatalogOf([]))),
  );

  it.effect(
    "a wait answers asked only for an ask its cursor has not seen, never for one settled among those it saw",
    () =>
      Effect.gen(function* () {
        const userId = yield* openGithubUser();
        const workspaceId = yield* openWorkspace(userId);
        const task = yield* createTask(userId, { organizationId: workspaceId, name: "Seats" });
        const agentId = yield* openTaskAgent(userId, workspaceId, task.id);
        const first = yield* openInboxItem(userId, workspaceId, task.id, agentId, true);
        const second = yield* openInboxItem(userId, workspaceId, task.id, agentId, true);

        const call = {
          caller: { kind: AGENT_CALLER.MEMBER, userId, workspaceId, clientId: randomUUID() },
        };

        const seen = yield* runWaitForAgent(call, { agentId });
        const { cursor } = decodeWait(seen);

        yield* Effect.flatMap(Database, (db) =>
          db
            .update(inboxItem)
            .set({ status: INBOX_STATUS.CLOSED, openAskMessageId: null })
            .where(eq(inboxItem.id, first)),
        );

        const held = yield* Effect.forkChild(runWaitForAgent(call, { agentId, cursor }));
        const settled = yield* untilJoined(held);
        const third = yield* openInboxItem(userId, workspaceId, task.id, agentId, true);
        const asked = yield* runWaitForAgent(call, { agentId, cursor });

        expect(decodeWait(seen)).toMatchObject({ outcome: AGENT_WAIT_OUTCOME.ASKED });
        expect(
          decodeWait(seen)
            .asks.map((ask) => ask.threadId)
            .toSorted(),
        ).toEqual([first, second].toSorted());
        expect(decodeWait(settled)).toMatchObject({ outcome: AGENT_WAIT_OUTCOME.STILL_WORKING });
        expect(decodeWait(settled).asks.map((ask) => ask.threadId)).toEqual([second]);
        expect(decodeWait(asked)).toMatchObject({ outcome: AGENT_WAIT_OUTCOME.ASKED });
        expect(
          decodeWait(asked)
            .asks.map((ask) => ask.threadId)
            .toSorted(),
        ).toEqual([second, third].toSorted());
      }).pipe(Effect.provide(modelCatalogOf([]))),
  );

  it.effect("latest redacts a credential in what the agent last said", () =>
    Effect.gen(function* () {
      const userId = yield* openGithubUser();
      const workspaceId = yield* openWorkspace(userId);
      const task = yield* createTask(userId, { organizationId: workspaceId, name: "Seats" });
      const agentId = yield* openTaskAgent(userId, workspaceId, task.id);
      const agent = Option.getOrThrow(yield* readAgent(userId, agentId));
      const jwt = `eyJ${"a".repeat(20)}.${"b".repeat(20)}.${"c".repeat(20)}`;
      const github = `ghp_${"f".repeat(36)}`;

      const call = {
        caller: { kind: AGENT_CALLER.MEMBER, userId, workspaceId, clientId: randomUUID() },
      };

      yield* endedAt(
        agent,
        RUN_STATUS.SUCCEEDED,
        yield* Clock.currentTimeMillis,
        `Pushed with ${github} after curl -H "Authorization: Bearer ${jwt}" passed.`,
      );

      expect(yield* runWaitForAgent(call, { agentId })).toMatchObject({
        latest: 'Said: Pushed with [redacted] after curl -H "Authorization: [redacted] passed.',
      });
    }).pipe(Effect.provide(modelCatalogOf([]))),
  );

  it.effect(
    "a second turn that ends as the first did, with no new reply, still answers ended",
    () =>
      Effect.gen(function* () {
        const userId = yield* openGithubUser();
        const workspaceId = yield* openWorkspace(userId);
        const task = yield* createTask(userId, { organizationId: workspaceId, name: "Seats" });
        const agentId = yield* openTaskAgent(userId, workspaceId, task.id);
        const agent = Option.getOrThrow(yield* readAgent(userId, agentId));

        const call = {
          caller: { kind: AGENT_CALLER.MEMBER, userId, workspaceId, clientId: randomUUID() },
        };

        yield* endedAt(agent, RUN_STATUS.SUCCEEDED, yield* Clock.currentTimeMillis);
        const first = decodeWait(yield* runWaitForAgent(call, { agentId }));
        yield* TestClock.adjust("1 second");
        yield* endedAt(agent, RUN_STATUS.SUCCEEDED, yield* Clock.currentTimeMillis);
        const second = yield* runWaitForAgent(call, { agentId, cursor: first.cursor });

        expect(first.outcome).toBe(AGENT_WAIT_OUTCOME.ENDED);
        expect(decodeWait(second).outcome).toBe(AGENT_WAIT_OUTCOME.ENDED);
      }).pipe(Effect.provide(modelCatalogOf([]))),
  );

  it.effect(
    "a Manager's turn that replied in the member's thread answers that reply in full with its id and threadRoot, and a later turn that said nothing answers no reply",
    () =>
      Effect.gen(function* () {
        const userId = yield* openGithubUser();
        const workspaceId = yield* openWorkspace(userId);
        const manager = yield* openManagerAgent(userId, workspaceId);
        const managerId = manager.id;
        const plan = `A decluttering plan.\n${"One drawer a day.\n".repeat(200)}`;

        const call = {
          caller: { kind: AGENT_CALLER.MEMBER, userId, workspaceId, clientId: randomUUID() },
        };

        yield* chatSaid(manager, { id: "a1a1a1a1", text: "Plan my week?", member: userId });
        const endedAtNow = yield* Clock.currentTimeMillis;
        const turnId = yield* endedAt(manager, RUN_STATUS.SUCCEEDED, endedAtNow);

        yield* chatSaid(manager, { id: "b2b2b2b2", text: plan, inReplyTo: "a1a1a1a1", turnId });
        const replied = decodeReply(yield* runWaitForAgent(call, { agentId: managerId }));

        yield* TestClock.adjust("1 second");
        yield* endedAt(manager, RUN_STATUS.SUCCEEDED, yield* Clock.currentTimeMillis);

        const quiet = decodeReply(
          yield* runWaitForAgent(call, { agentId: managerId, cursor: replied.cursor }),
        );

        expect(replied).toMatchObject({
          outcome: AGENT_WAIT_OUTCOME.ENDED,
          reply: { id: "b2b2b2b2", threadRoot: "a1a1a1a1", text: plan },
        });
        expect(quiet.outcome).toBe(AGENT_WAIT_OUTCOME.ENDED);
        expect(quiet.reply).toBeUndefined();
      }).pipe(Effect.provide(modelCatalogOf([]))),
  );
});
