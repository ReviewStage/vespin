import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { AGENT_QUEUE_BOUNDS } from "@repo/features/agent-queue-wire";
import { MESSAGE_CHANNEL, MESSAGE_ROLE, TURN_ORIGIN, TURN_STATUS, Viewer } from "@repo/wire";
import { eq } from "drizzle-orm";
import { Clock, Effect, Option } from "effect";
import { expect } from "vitest";
import { Database } from "../../core/query.js";
import { memberDb, scopedDb } from "../../core/scoped-db.js";
import { agentTable } from "../../schemas/agent.js";
import { queuedMessage } from "../../schemas/agent-queue.js";
import { messages, turns } from "../../schemas/storage.js";
import { MESSAGE_SENDER } from "../../storage-vocabulary.js";
import {
  getTestDB,
  joinWorkspace,
  openAccount,
  openChiefOfStaff,
  openManagerAgent,
  openPrivateManager,
  openWorkspace,
} from "../../testing/index.js";
import {
  actingAgentOf,
  asManager,
  forkHearing,
  forksAtWork,
  forkUnder,
  longestWaitingFork,
  retireIdleFork,
  runnerAgentOf,
} from "../agent-forks.js";
import { queueSentLine } from "../agent-queue-store.js";
import type { Agent } from "../agent-store.js";
import {
  archiveAgentCommitted,
  deleteAgent,
  listForks,
  readAgent,
  readVisibleAgent,
} from "../agent-store.js";
import { addManagerMember, handOverManager, managersOwnedBy } from "../manager-member-store.js";
import { agentReachableBy, visibleManagerIds } from "../workspace-store.js";

const THREAD = "thread:a";

const shownTo = (userId: string) =>
  Effect.gen(function* () {
    const db = yield* memberDb(userId);
    const scoped = yield* db.selectAgents({ id: agentTable.id });

    const reached = yield* Database.use((all) =>
      all.select({ id: agentTable.id }).from(agentTable).where(agentReachableBy(userId)),
    );

    return new Set([
      ...[...scoped, ...reached].map(({ id }) => id),
      ...(yield* visibleManagerIds(userId)),
    ]);
  });

it.layer(getTestDB())("a Manager's forks", (it) => {
  it.effect("a key's live fork is taken up again, and a retired one is replaced", () =>
    Effect.gen(function* () {
      const manager = yield* openManagerAgent(yield* openAccount);
      const first = Option.getOrThrow(yield* forkUnder(manager, THREAD));
      const other = Option.getOrThrow(yield* forkUnder(manager, "task:b"));

      expect(first).toMatchObject({
        forkOf: manager.id,
        kind: manager.kind,
        model: manager.model,
        effort: manager.effort,
        archivedAt: null,
      });
      expect(new Set([manager, first, other].map((each) => each.conversationId)).size).toBe(3);
      expect(Option.getOrThrow(yield* forkUnder(manager, THREAD)).id).toBe(first.id);

      yield* Database.use((db) =>
        db.update(agentTable).set({ archivedAt: new Date() }).where(eq(agentTable.id, first.id)),
      );
      expect(Option.getOrThrow(yield* forkUnder(manager, THREAD)).id).not.toBe(first.id);
    }),
  );

  it.effect("archiving a Manager archives its forks, and it opens none until it is back", () =>
    Effect.gen(function* () {
      const manager = yield* openManagerAgent(yield* openAccount);
      const other = yield* openManagerAgent(manager.userId);

      const [first, kept] = yield* Effect.forEach([manager, other], (each) =>
        Effect.map(forkUnder(each, THREAD), Option.getOrThrow),
      );

      const db = yield* memberDb(manager.userId);
      yield* archiveAgentCommitted(db, manager.id, true);

      const archivedAt = (fork: Agent | undefined) =>
        Effect.map(
          readAgent(manager.userId, fork?.id ?? ""),
          (read) => Option.getOrThrow(read).archivedAt,
        );

      expect(yield* archivedAt(first)).not.toBeNull();
      expect(yield* archivedAt(kept)).toBeNull();
      expect(Option.isNone(yield* forkUnder(manager, THREAD))).toBe(true);

      yield* archiveAgentCommitted(db, manager.id, false);
      expect(Option.getOrThrow(yield* forkUnder(manager, THREAD)).id).not.toBe(first?.id);
    }),
  );

  it.effect("only an idle fork retires, and never for a stranger or as its Manager", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const stranger = yield* openAccount;
      const manager = yield* openPrivateManager(owner, yield* openWorkspace(owner));
      const fork = Option.getOrThrow(yield* forkUnder(manager, THREAD));
      const now = yield* Clock.currentTimeMillis;
      const quiet = new Date(now + 1);
      const own = { userId: owner, agentId: fork.id };

      expect(yield* retireIdleFork(own, new Date(now - 60_000))).toBe(false);
      expect(yield* retireIdleFork({ ...own, userId: stranger }, quiet)).toBe(false);
      expect(yield* retireIdleFork({ ...own, agentId: manager.id }, quiet)).toBe(false);

      const turn = { userId: owner, conversationId: fork.conversationId };
      const db = yield* Database;
      yield* db
        .insert(turns)
        .values({ ...turn, origin: TURN_ORIGIN.TYPED, status: TURN_STATUS.QUEUED });
      expect(yield* retireIdleFork(own, quiet)).toBe(false);

      yield* db.delete(turns).where(eq(turns.conversationId, fork.conversationId));

      const waiting = { id: randomUUID(), sendKey: randomUUID(), text: "Next?" };
      const sender = { kind: MESSAGE_SENDER.MEMBER, userId: owner } as const;
      yield* queueSentLine(fork.id, owner, { ...waiting, line: { sender } });
      expect(yield* retireIdleFork(own, quiet)).toBe(false);
      yield* db.delete(queuedMessage).where(eq(queuedMessage.agentId, fork.id));
      expect(yield* retireIdleFork(own, quiet)).toBe(true);
      expect(Option.getOrThrow(yield* forkUnder(manager, THREAD)).id).not.toBe(fork.id);
    }),
  );

  it.effect("a Manager's forks at work and waiting are its own, and no stranger's to read", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const stranger = yield* openAccount;
      const workspace = yield* openWorkspace(owner);
      const manager = yield* openPrivateManager(owner, workspace);
      const other = yield* openPrivateManager(owner, workspace);
      const working = Option.getOrThrow(yield* forkUnder(manager, THREAD));
      const waiting = Option.getOrThrow(yield* forkUnder(manager, "thread:waiting"));
      yield* forkUnder(other, THREAD);
      const db = yield* Database;
      yield* db.insert(turns).values({
        userId: owner,
        conversationId: working.conversationId,
        origin: TURN_ORIGIN.TYPED,
        status: TURN_STATUS.RUNNING,
      });

      for (const fork of [working, waiting]) {
        yield* queueSentLine(fork.id, owner, {
          id: randomUUID(),
          sendKey: randomUUID(),
          text: "Next?",
          line: { sender: { kind: MESSAGE_SENDER.MEMBER, userId: owner } },
        });
      }

      const read = (userId: string, forkOf: string) =>
        Effect.all([
          Effect.map(forksAtWork({ userId, forkOf }), (ids) => [...ids]),
          Effect.map(
            longestWaitingFork({ userId, forkOf }),
            Option.map(({ id }) => id),
          ),
        ]);

      expect(yield* read(owner, manager.id)).toEqual([[working.id], Option.some(waiting.id)]);
      expect(yield* read(owner, other.id)).toEqual([[], Option.none()]);

      const claimed = (ago: number) =>
        Effect.gen(function* () {
          const now = yield* Clock.currentTimeMillis;
          yield* db
            .update(queuedMessage)
            .set({ claimedAt: new Date(now - ago) })
            .where(eq(queuedMessage.agentId, waiting.id));

          return Option.isSome(yield* longestWaitingFork({ userId: owner, forkOf: manager.id }));
        });

      expect(yield* claimed(0)).toBe(false);
      expect(yield* claimed(AGENT_QUEUE_BOUNDS.CLAIM_MS)).toBe(true);
      expect(yield* read(stranger, manager.id)).toEqual([[], Option.none()]);
    }),
  );

  it.effect("a line sent again goes to whoever has it, a retired fork or the Manager", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const manager = yield* openManagerAgent(owner);
      const sibling = yield* openManagerAgent(owner);
      const stranger = yield* openManagerAgent(yield* openAccount);

      const heardBy = (by: Agent, forkKey: string, clientId: string) =>
        Effect.map(forkHearing(by, { forkKey, clientId }), Option.getOrThrow);

      const holds = ({ userId, conversationId }: Agent, clientId: string) =>
        Database.use((db) =>
          db.insert(messages).values({
            userId,
            conversationId,
            seq: 1,
            clientId,
            role: MESSAGE_ROLE.USER,
            parts: [{ type: "text", text: "Who is invited?" }],
            metadata: { channel: MESSAGE_CHANNEL.TYPED },
            placedAt: new Date(0),
            finishedAt: new Date(0),
          }),
        );

      const [toFork, toManager] = [randomUUID(), randomUUID()];
      const fork = yield* heardBy(manager, THREAD, toFork);
      yield* holds(fork, toFork);
      yield* holds(manager, toManager);
      yield* Database.use((db) =>
        db.update(agentTable).set({ archivedAt: new Date() }).where(eq(agentTable.id, fork.id)),
      );

      expect((yield* heardBy(manager, "thread:b", toFork)).id).toBe(fork.id);
      expect((yield* heardBy(manager, "thread:b", toManager)).id).toBe(manager.id);

      const withdrawn = randomUUID();
      yield* holds(sibling, withdrawn);
      yield* Database.use((db) =>
        db
          .update(messages)
          .set({ withdrawnAt: new Date(0) })
          .where(eq(messages.clientId, withdrawn)),
      );
      expect((yield* heardBy(sibling, THREAD, withdrawn)).forkOf).toBe(sibling.id);

      const next = yield* heardBy(manager, THREAD, randomUUID());
      expect(next).toMatchObject({ forkOf: manager.id, archivedAt: null });
      expect((yield* heardBy(sibling, THREAD, toFork)).forkOf).toBe(sibling.id);
      expect((yield* heardBy(stranger, THREAD, toFork)).forkOf).toBe(stranger.id);
      expect((yield* heardBy(stranger, THREAD, toManager)).forkOf).toBe(stranger.id);
    }),
  );

  it.effect("a fork runs on its Manager's settings as they stand, in a place of its own", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const chief = yield* openChiefOfStaff(owner, yield* openWorkspace(owner));
      const fork = Option.getOrThrow(yield* forkUnder(chief, THREAD));
      yield* Database.use((db) =>
        db
          .update(agentTable)
          .set({ model: "google/gemini-4-pro", instructions: "Rank the Inbox." })
          .where(eq(agentTable.id, chief.id)),
      );

      const runs = Option.getOrThrow(
        yield* runnerAgentOf({ userId: owner, conversationId: fork.conversationId }),
      );

      expect(runs).toMatchObject({
        id: fork.id,
        conversationId: fork.conversationId,
        model: "google/gemini-4-pro",
        instructions: "Rank the Inbox.",
        managerRole: chief.managerRole,
        isPrivate: chief.isPrivate,
      });
      expect(asManager(runs)).toEqual({ ...runs, id: chief.id });

      const stranger = { userId: yield* openAccount, conversationId: fork.conversationId };
      expect(Option.isNone(yield* runnerAgentOf(stranger))).toBe(true);
      expect(asManager(chief)).toEqual(chief);
    }),
  );

  it.effect("a Chief of Staff, one to a member, forks as well", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const chief = yield* openChiefOfStaff(owner, yield* openWorkspace(owner));

      expect(Option.isSome(yield* forkUnder(chief, THREAD))).toBe(true);
    }),
  );

  it.effect("no member is shown a fork, and only who reaches its Manager can act on it", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const teammate = yield* openAccount;
      const workspace = yield* openWorkspace(owner);
      yield* joinWorkspace(workspace, teammate);
      const open = yield* openManagerAgent(owner, workspace);
      const shut = yield* openPrivateManager(owner, workspace);

      for (const manager of [open, shut]) {
        const fork = Option.getOrThrow(yield* forkUnder(manager, THREAD));

        for (const reader of [owner, teammate]) {
          expect(yield* shownTo(reader)).not.toContain(fork.id);
          expect(Option.isNone(yield* readVisibleAgent(reader, fork.id))).toBe(true);
        }

        expect(yield* shownTo(owner)).toContain(manager.id);
        expect(Option.isSome(yield* readAgent(owner, fork.id))).toBe(true);
        expect(Option.isSome(yield* readAgent(teammate, fork.id))).toBe(manager === open);
        expect(yield* managersOwnedBy(workspace, owner)).not.toContainEqual({ id: fork.id });

        const runner = scopedDb(yield* Database).for(
          Viewer.cases.Runner.make({ userId: owner, conversationId: fork.conversationId }),
        );

        expect(yield* runner.selectAgents({ id: agentTable.id })).toEqual([{ id: fork.id }]);
      }
    }),
  );

  it.effect("a Manager handed over takes its forks along, off the former owner's account", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const heir = yield* openAccount;
      const workspace = yield* openWorkspace(owner);
      yield* joinWorkspace(workspace, heir);
      const manager = yield* openPrivateManager(owner, workspace);
      yield* addManagerMember(yield* memberDb(owner), manager.id, heir);
      const fork = Option.getOrThrow(yield* forkUnder(manager, THREAD));

      expect(Option.isSome(yield* handOverManager(yield* memberDb(owner), manager.id, heir))).toBe(
        true,
      );

      const handed = Option.getOrThrow(yield* readAgent(heir, manager.id));
      expect(Option.getOrThrow(yield* forkUnder(handed, THREAD))).toMatchObject({
        id: fork.id,
        userId: heir,
      });
    }),
  );

  it.effect("a teammate can delete neither a private Manager's fork nor the fork's Manager", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const teammate = yield* openAccount;
      const workspace = yield* openWorkspace(owner);
      yield* joinWorkspace(workspace, teammate);
      const manager = yield* openPrivateManager(owner, workspace);
      const fork = Option.getOrThrow(yield* forkUnder(manager, THREAD));
      const theirs = yield* memberDb(teammate);

      const guard = {
        standsStopped: () => Effect.succeed(true),
        beforeDelete: () => Effect.void,
      };

      for (const id of [fork.id, manager.id]) {
        expect(Option.isNone(yield* deleteAgent(theirs, id, guard))).toBe(true);
      }

      expect((yield* listForks(manager)).map(({ id }) => id)).toEqual([fork.id]);
    }),
  );

  it.effect(
    "a fork acts as its Manager in its own conversation, and any other agent as itself",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount;
        const manager = yield* openPrivateManager(owner, yield* openWorkspace(owner));
        const fork = Option.getOrThrow(yield* forkUnder(manager, THREAD));
        const stranger = yield* openAccount;

        expect(Option.getOrThrow(yield* actingAgentOf(fork))).toMatchObject({
          id: manager.id,
          privateManagerId: manager.id,
          conversationId: fork.conversationId,
        });
        expect(Option.getOrThrow(yield* actingAgentOf(manager))).toMatchObject({
          id: manager.id,
          conversationId: manager.conversationId,
        });
        expect(
          Option.isNone(
            yield* actingAgentOf({ userId: stranger, conversationId: fork.conversationId }),
          ),
        ).toBe(true);
      }),
  );
});
