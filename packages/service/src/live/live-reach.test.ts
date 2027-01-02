import { expect, it } from "@effect/vitest";
import { Database, type DatabaseServices } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { recordRepositoryReads } from "@repo/database/models/github-repository-reads";
import { saveGitHubToken, setGitHubTokenStatus } from "@repo/database/models/github-token-store";
import { agentTable } from "@repo/database/schemas/agent";
import { inboxItem } from "@repo/database/schemas/inbox";
import { managerMember } from "@repo/database/schemas/manager-member";
import {
  createTask,
  getTestDB,
  joinManager,
  joinWorkspace,
  leaveWorkspace,
  openAccount,
  openInboxItem,
  openPrivateManager,
  openTaskAgent,
  openWorkspace,
} from "@repo/database/testing";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import { GITHUB_TOKEN_STATUS } from "@repo/features/github-token-wire";
import { INBOX_OLDER_READ, TASK_INBOX_READ } from "@repo/features/inbox-live";
import { INBOX_STATUS } from "@repo/features/inbox-wire";
import { LIVE_MODE } from "@repo/features/live-read";
import { LIVE_POLL, liveDigestOf, type SealedLiveQueryWire } from "@repo/features/live-wire";
import { and, eq } from "drizzle-orm";
import { Effect, Fiber, Option, Queue } from "effect";
import type { HostedRefusal } from "../http/http-effect.js";
import { Sync } from "../sync/watch.js";
import { LIVE_READS } from "../testing/live-isolation.js";
import { liveDeltaParts } from "./live-delta-parts.js";
import { liveQueryParts } from "./live-query-parts.js";
import type { BoundLiveRead } from "./live-read-binding.js";

const REPOSITORY = "octo/side";

const ASKED = "Rebase onto main?";

const SEALED = "sealed-token";

const AT = new Date("2026-12-01T00:00:00Z");

const REVOKED = {
  WORKSPACE: "leaves the workspace",
  MANAGER: "is taken off the private Manager",
  TOKEN: "has their GitHub token refused",
} as const;

type Revoked = (typeof REVOKED)[keyof typeof REVOKED];

const openShared = Effect.fnUntraced(function* (read: BoundLiveRead, revoked: Revoked) {
  const db = yield* Database;
  const owner = yield* openAccount;
  const reader = yield* openAccount;
  const workspace = yield* openWorkspace(owner);
  yield* joinWorkspace(workspace, reader);
  const manager = yield* openPrivateManager(owner, workspace);
  yield* joinManager(manager.id, reader);

  const githubAccess = revoked === REVOKED.TOKEN ? GITHUB_ACCESS.TOKEN : GITHUB_ACCESS.APP;

  const readers = yield* memberDb(reader);

  yield* saveGitHubToken(
    readers,
    { keyVersion: 1, sealedDataKey: "sealed-key", sealedToken: SEALED },
    { hint: "fixture…abcd", githubUserId: "4242", githubLogin: "octo-member", expiresAt: null },
    AT,
  );
  yield* recordRepositoryReads(readers, SEALED, [{ repository: REPOSITORY, readable: true }], AT);

  const { id: taskId } = yield* createTask(owner, {
    organizationId: workspace,
    repository: REPOSITORY,
    githubAccess,
    ...(revoked === REVOKED.MANAGER ? { managerAgentId: manager.id } : undefined),
  });

  const agentId = yield* openTaskAgent(owner, workspace, taskId);
  yield* db
    .update(agentTable)
    .set({ repository: REPOSITORY, githubAccess })
    .where(eq(agentTable.id, agentId));
  const older = read.name === INBOX_OLDER_READ.name;
  const itemId = yield* openInboxItem(owner, workspace, taskId, agentId, !older);

  if (older) {
    yield* db
      .update(inboxItem)
      .set({ status: INBOX_STATUS.CLOSED, settledAt: AT })
      .where(eq(inboxItem.id, itemId));
  }

  const revoke = {
    [REVOKED.WORKSPACE]: leaveWorkspace(workspace, reader),
    [REVOKED.MANAGER]: Effect.asVoid(
      db
        .delete(managerMember)
        .where(and(eq(managerMember.agentId, manager.id), eq(managerMember.userId, reader))),
    ),
    [REVOKED.TOKEN]: setGitHubTokenStatus(readers, SEALED, GITHUB_TOKEN_STATUS.INVALID, AT),
  }[revoked];

  const moveItem = db
    .update(inboxItem)
    .set({ title: "Which base, again?" })
    .where(eq(inboxItem.id, itemId));

  return { reader, taskId, itemId, revoke, moveItem };
});

type Shared = Effect.Success<ReturnType<typeof openShared>>;

const PARAMS = {
  inbox: () => ({}),
  inboxItems: () => ({}),
  inboxOlder: ({ itemId }) => ({
    pageKeys: JSON.stringify([itemId]),
    settledSince: String(AT.getTime() * 2),
  }),
  inboxSearch: ({ itemId }) => ({ query: "base", found: JSON.stringify([itemId]) }),
  inboxThread: ({ itemId }) => ({ id: itemId }),
  taskInbox: ({ taskId }) => ({ id: taskId }),
  messages: ({ itemId }) => ({ id: itemId, kind: "item" }),
} satisfies Readonly<Record<string, (on: Shared) => Readonly<Record<string, string>>>>;

const paramsNamed = new Map(Object.entries(PARAMS));

const FOLDING = LIVE_READS.filter((read) => read.reachOf !== undefined);

const paramsOf = (read: BoundLiveRead, on: Shared) => ({
  ...Object.fromEntries(read.params.map((name) => [name, ""])),
  userId: on.reader,
  ...paramsNamed.get(read.name)?.(on),
});

type Queries = Readonly<Record<string, SealedLiveQueryWire>>;

const shows = (queries: Queries, { itemId }: Shared) => {
  const rows = JSON.stringify(Object.values(queries).map((part) => part.rows ?? []));

  return rows.includes(itemId) || rows.includes(ASKED);
};

const askedOf = (read: BoundLiveRead, on: Shared, past?: Queries) => {
  const params = paramsOf(read, on);

  if (read.declaration.mode === LIVE_MODE.DELTA) {
    const sync = Object.values(past ?? {})[0]?.sync?.next ?? "";

    return liveDeltaParts(read, params, { sync, page: undefined, unheld: false }, "test");
  }

  const after = past === undefined ? undefined : liveDigestOf(past);

  return liveQueryParts(read, params, after === undefined ? {} : { [LIVE_POLL.AFTER]: after });
};

const admittedTo = (read: BoundLiveRead, params: ReturnType<typeof paramsOf>) =>
  // SAFETY: a read that folds its reach admits by its own params or its scope, which ask the database alone.
  (read.admit?.(params, {}) ?? Effect.void) as Effect.Effect<void, HostedRefusal, DatabaseServices>;

const refusedAtNextAsk = (read: BoundLiveRead, revoked: Revoked) =>
  read.name === TASK_INBOX_READ.name && revoked !== REVOKED.MANAGER;

const holding = Effect.gen(function* () {
  const held = yield* Queue.unbounded<void>();
  const wakes = yield* Queue.unbounded<void>();
  const woken = Effect.andThen(Queue.offer(held, undefined), Queue.take(wakes));

  const sync = {
    watch: () =>
      Effect.succeed({
        next: Effect.as(woken, []),
        nextOfAny: Effect.succeed(Effect.as(woken, { txids: [], own: true })),
        heardAt: Effect.succeed(Option.none<bigint>()),
      }),
  };

  return { held, wakes, sync };
});

it("every read that folds its viewer's reach is asked below", () => {
  expect(FOLDING.map((read) => read.name).toSorted()).toEqual(Object.keys(PARAMS).toSorted());
});

it.layer(getTestDB())("a read that folds its viewer's reach", (it) => {
  for (const read of FOLDING) {
    for (const revoked of Object.values(REVOKED)) {
      it.effect(`${read.name} drops its rows while held once the reader ${revoked}`, () =>
        Effect.gen(function* () {
          const on = yield* openShared(read, revoked);
          const { held, wakes, sync } = yield* holding;

          const first = yield* askedOf(read, on);
          expect(shows(first.queries, on)).toBe(true);

          const asked = yield* Effect.forkChild(
            Effect.provideService(askedOf(read, on, first.queries), Sync, sync),
          );

          yield* Queue.take(held);
          yield* on.revoke;
          yield* on.moveItem;
          yield* Queue.offer(wakes, undefined);

          const answer = yield* Effect.raceFirst(
            Effect.map(Fiber.join(asked), Option.some),
            Effect.as(Queue.take(held), Option.none()),
          );

          expect(Option.isSome(answer)).toBe(!refusedAtNextAsk(read, revoked));

          expect(Option.exists(answer, ({ queries }) => shows(queries, on))).toBe(false);
        }),
      );

      it.effect(
        `${read.name} drops its rows at the next ask when the reader ${revoked} just after the reach is read`,
        () =>
          Effect.gen(function* () {
            const on = yield* openShared(read, revoked);
            const { held, sync } = yield* holding;

            const raced: BoundLiveRead = {
              ...read,
              reachOf: (params) =>
                Effect.tap(read.reachOf?.(params) ?? Effect.die("no reach"), () =>
                  Effect.orDie(on.revoke),
                ),
            };

            const first = yield* askedOf(raced, on);
            const admitted = admittedTo(read, paramsOf(read, on));

            const answer = yield* Effect.raceFirst(
              Effect.andThen(admitted, askedOf(read, on, first.queries)).pipe(
                Effect.provideService(Sync, sync),
                Effect.map(({ queries }) => shows(queries, on)),
                Effect.orElseSucceed(() => false),
              ),
              Effect.as(Queue.take(held), "held as though nothing moved"),
            );

            expect(answer).toBe(false);
          }),
      );
    }
  }
});
