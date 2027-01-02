import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import { GITHUB_TOKEN_STATUS, type GitHubTokenStatus } from "@repo/features/github-token-wire";
import { agentPageOwner, PAGE_SHOWER, taskPageOwner } from "@repo/features/page-wire";
import { Viewer } from "@repo/wire";
import { and, eq, inArray, type SQL, sql } from "drizzle-orm";
import { alias, PgDialect, type PgTable } from "drizzle-orm/pg-core";
import { Effect } from "effect";
import { Database } from "../../core/query.js";
import {
  agentScope,
  itemScope,
  joinedAgentScope,
  pageScope,
  taskScope,
  workspaceScope,
} from "../../core/scope.js";
import { memberDb } from "../../core/scoped-db.js";
import { agentTable } from "../../schemas/agent.js";
import { agentRepository } from "../../schemas/agent-repository.js";
import { organization } from "../../schemas/auth.js";
import { githubPersonalToken } from "../../schemas/github-personal-token.js";
import { githubRepositoryRead } from "../../schemas/github-repository-read.js";
import { inboxItem } from "../../schemas/inbox.js";
import { task } from "../../schemas/task.js";
import { taskPageVersion } from "../../schemas/task-page.js";
import { workspaceTokenRepository } from "../../schemas/workspace-token-repository.js";
import {
  createTask,
  getTestDB,
  joinManager,
  joinWorkspace,
  leaveWorkspace,
  openAccount,
  openChiefOfStaff,
  openInboxItem,
  openManagerAgent,
  openPrivateManager,
  openTaskAgent,
  openWorkspace,
} from "../../testing/index.js";
import { writePage } from "../task-pages.js";
import { agentVisibleTo, readViewerReach, ViewerReach } from "../workspace-store.js";

const dialect = new PgDialect();

const SIDE = "Octo/Side";

const OTHER = "Octo/Other";

const PAGE = { title: "Rollout", html: "<p>Three steps.</p>" };

const AT = new Date("2026-12-01T00:00:00Z");

const member = (userId: string) => Viewer.cases.Member.make({ userId });

const reachOf = (userId: string) => Effect.flatMap(memberDb(userId), readViewerReach);

const joinedManager = alias(agentTable, "joined_manager");

interface Predicate {
  readonly name: string;
  readonly from: PgTable;
  readonly id: SQL<string>;
  readonly where: (userId: string, reach?: ViewerReach) => SQL;
}

const PREDICATES: readonly Predicate[] = [
  {
    name: "workspaceScope",
    from: organization,
    id: sql<string>`${organization.id}`,
    where: (userId, reach) => workspaceScope(member(userId), organization.id, reach),
  },
  {
    name: "taskScope",
    from: task,
    id: sql<string>`${task.id}`,
    where: (userId, reach) => taskScope(member(userId), reach),
  },
  {
    name: "agentScope",
    from: agentTable,
    id: sql<string>`${agentTable.id}`,
    where: (userId, reach) => agentScope(member(userId), reach),
  },
  {
    name: "joinedAgentScope",
    from: joinedManager,
    id: sql<string>`${joinedManager.id}`,
    where: (userId, reach) => joinedAgentScope(member(userId), joinedManager, reach),
  },
  {
    name: "agentVisibleTo",
    from: agentTable,
    id: sql<string>`${agentTable.id}`,
    where: (userId, reach) => agentVisibleTo(reach ?? userId),
  },
  {
    name: "itemScope",
    from: inboxItem,
    id: sql<string>`${inboxItem.id}`,
    where: (userId, reach) => itemScope(member(userId), reach),
  },
  {
    name: "pageScope",
    from: taskPageVersion,
    id: sql<string>`${taskPageVersion.id}`,
    where: (userId, reach) => pageScope(member(userId), reach),
  },
];

const idsWhere = ({ from, id }: Predicate, where: SQL) =>
  Effect.map(
    Database.use((db) => db.select({ id }).from(from).where(where)),
    (rows) => rows.map((row) => row.id).toSorted(),
  );

const keepToken = (
  userId: string,
  status: GitHubTokenStatus,
  reads: Readonly<Record<string, boolean>>,
) =>
  Effect.gen(function* () {
    const db = yield* Database;
    yield* db.insert(githubPersonalToken).values({
      userId,
      keyVersion: 1,
      sealedDataKey: "sealed-key",
      sealedToken: `sealed-${userId}`,
      hint: "fixture…abcd",
      githubUserId: "4242",
      githubLogin: "octo-member",
      status,
      statusAt: AT,
      createdAt: AT,
    });
    yield* db.insert(githubRepositoryRead).values(
      Object.entries(reads).map(([repository, readable]) => ({
        userId,
        repository: repository.toLowerCase(),
        readable,
        checkedAt: AT,
      })),
    );
  });

const addTokenRepositories = (
  organizationId: string,
  addedByUserId: string,
  repositories: readonly string[],
) =>
  Database.use((db) =>
    db.insert(workspaceTokenRepository).values(
      repositories.map((repository) => ({
        organizationId,
        repository,
        addedByUserId,
        addedAt: AT,
      })),
    ),
  );

const fillWorkspace = (owner: string, organizationId: string, managers: readonly string[]) =>
  Effect.gen(function* () {
    const db = yield* Database;
    const access = [GITHUB_ACCESS.APP, GITHUB_ACCESS.TOKEN];
    const repositories = [null, SIDE, OTHER];

    for (const agentId of managers) {
      yield* writePage(owner, agentPageOwner(agentId), PAGE, { kind: PAGE_SHOWER.AGENT, agentId });
    }

    for (const managerAgentId of [undefined, ...managers]) {
      for (const githubAccess of access) {
        for (const repository of repositories) {
          const { id: taskId } = yield* createTask(owner, {
            organizationId,
            githubAccess,
            repository,
            ...(managerAgentId === undefined ? undefined : { managerAgentId }),
          });

          const shower = yield* openTaskAgent(owner, organizationId, taskId);
          yield* writePage(owner, taskPageOwner(taskId), PAGE, {
            kind: PAGE_SHOWER.AGENT,
            agentId: shower,
          });

          for (const agentAccess of access) {
            for (const [agentOn, userId] of repositories.flatMap((on) => [
              [on, owner] as const,
              [on, null] as const,
            ])) {
              const agentId = yield* openTaskAgent(owner, organizationId, taskId);
              yield* db.delete(agentRepository).where(eq(agentRepository.agentId, agentId));
              yield* db
                .update(agentTable)
                .set({ githubAccess: agentAccess, repository: agentOn, userId })
                .where(eq(agentTable.id, agentId));

              yield* openInboxItem(owner, organizationId, taskId, agentId, false);
            }
          }
        }
      }
    }
  });

const openTeams = Effect.gen(function* () {
  const owner = yield* openAccount;
  const tokened = yield* openWorkspace(owner);
  const plain = yield* openWorkspace(owner);

  const people = {
    owner,
    appUser: yield* openAccount,
    readsAll: yield* openAccount,
    readsSome: yield* openAccount,
    refusedToken: yield* openAccount,
    managerMember: yield* openAccount,
    inBoth: yield* openAccount,
    left: yield* openAccount,
    outsider: yield* openAccount,
  };

  const { appUser, readsAll, readsSome, refusedToken, managerMember, inBoth, left } = people;
  yield* openWorkspace(people.outsider);

  yield* joinWorkspace(plain, appUser);
  yield* joinWorkspace(plain, inBoth);

  for (const person of [readsAll, readsSome, refusedToken, managerMember, inBoth, left])
    yield* joinWorkspace(tokened, person);

  const both = { [SIDE]: true, [OTHER]: true };
  yield* keepToken(readsAll, GITHUB_TOKEN_STATUS.VERIFIED, both);
  yield* keepToken(readsSome, GITHUB_TOKEN_STATUS.VERIFIED, { [SIDE]: true, [OTHER]: false });
  yield* keepToken(refusedToken, GITHUB_TOKEN_STATUS.INVALID, both);
  yield* keepToken(people.outsider, GITHUB_TOKEN_STATUS.VERIFIED, both);
  yield* addTokenRepositories(tokened, owner, [SIDE, OTHER]);

  const managers: Record<"tokened" | "plain", { shared: string; closed: string }> = {
    tokened: {
      shared: (yield* openManagerAgent(owner, tokened)).id,
      closed: (yield* openPrivateManager(owner, tokened)).id,
    },
    plain: {
      shared: (yield* openManagerAgent(owner, plain)).id,
      closed: (yield* openPrivateManager(owner, plain)).id,
    },
  };

  yield* openChiefOfStaff(owner, tokened);
  yield* openChiefOfStaff(readsSome, tokened);
  yield* joinManager(managers.tokened.closed, managerMember);
  yield* joinManager(managers.tokened.closed, left);
  yield* fillWorkspace(owner, tokened, Object.values(managers.tokened));
  yield* fillWorkspace(owner, plain, Object.values(managers.plain));
  yield* leaveWorkspace(tokened, left);

  return { people, tokened, plain, managers };
});

const FOLDED_TABLES = [
  "member",
  "manager_member",
  "github_repository_read",
  "github_personal_token",
  "workspace_token_repository",
] as const;

const tablesIn = (where: SQL) => {
  const { sql: text } = dialect.sqlToQuery(where);

  return FOLDED_TABLES.filter(
    (table) => text.includes(`from "${table}"`) || text.includes(`join "${table}"`),
  );
};

it("a member with no token repository out of reach asks none of the folded tables", () => {
  const reach = new ViewerReach({
    userId: "user-1",
    organizationIds: ["workspace-1"],
    managerIds: [randomUUID()],
    tokenRepositories: [],
    organizationIdsWithUnreadRepositories: [],
  });

  for (const { name, where } of PREDICATES) {
    expect([name, tablesIn(where("user-1", reach))]).toEqual([name, []]);
    expect([name, tablesIn(where("user-1"))]).not.toEqual([name, []]);
    expect(dialect.sqlToQuery(where("user-1", reach)).sql).not.toContain("agent_repository");
  }
});

it.layer(getTestDB())("a viewer's reach read once", (it) => {
  it.effect(
    "answers every row as the joined predicates do, for each kind of member and an outsider",
    () =>
      Effect.gen(function* () {
        const { people, tokened, plain, managers } = yield* openTeams;
        const seen: Record<string, Record<string, readonly string[]>> = {};

        for (const [person, userId] of Object.entries(people)) {
          const reach = yield* reachOf(userId);
          seen[person] = {};

          for (const predicate of PREDICATES) {
            const joined = yield* idsWhere(predicate, predicate.where(userId));
            const folded = yield* idsWhere(predicate, predicate.where(userId, reach));
            const unreached = (reached: SQL) => idsWhere(predicate, sql`not ${reached}`);

            expect([person, predicate.name, folded]).toEqual([person, predicate.name, joined]);
            expect(yield* unreached(predicate.where(userId, reach))).toEqual(
              yield* unreached(predicate.where(userId)),
            );
            seen[person][predicate.name] = folded;
          }
        }

        const ids = (person: keyof typeof people, predicate: string) =>
          seen[person]?.[predicate] ?? [];

        const count = (person: keyof typeof people, predicate: string) =>
          ids(person, predicate).length;

        expect(ids("owner", "workspaceScope")).toEqual([tokened, plain].toSorted());
        expect(count("owner", "taskScope")).toBe(36);
        expect(count("appUser", "taskScope")).toBe(6);
        expect(count("readsAll", "taskScope")).toBe(10);
        expect(count("readsSome", "taskScope")).toBe(8);
        expect(count("refusedToken", "taskScope")).toBe(6);
        expect(count("managerMember", "taskScope")).toBe(9);
        expect(count("inBoth", "taskScope")).toBe(12);
        expect(ids("managerMember", "agentVisibleTo")).toContain(managers.tokened.closed);
        expect(ids("readsAll", "agentVisibleTo")).not.toContain(managers.tokened.closed);

        for (const person of ["left", "outsider"] as const) {
          for (const { name } of PREDICATES.slice(1)) {
            expect([person, name, count(person, name)]).toEqual([person, name, 0]);
          }
        }
      }),
    60_000,
  );

  it.effect(
    "names what the member holds, and the workspaces whose token repositories they miss",
    () =>
      Effect.gen(function* () {
        const adder = yield* openAccount;
        const reader = yield* openAccount;
        const workspace = yield* openWorkspace(adder);
        const elsewhere = yield* openWorkspace(adder);
        yield* joinWorkspace(workspace, reader);
        yield* keepToken(reader, GITHUB_TOKEN_STATUS.VERIFIED, { [SIDE]: true, [OTHER]: false });
        const { id: managerId } = yield* openPrivateManager(adder, workspace);
        yield* joinManager(managerId, reader);
        yield* addTokenRepositories(workspace, adder, [SIDE]);
        yield* addTokenRepositories(elsewhere, adder, [OTHER]);

        const held = {
          userId: reader,
          organizationIds: [workspace],
          managerIds: [managerId],
          tokenRepositories: [SIDE.toLowerCase()],
          organizationIdsWithUnreadRepositories: [],
        };

        expect({ ...(yield* reachOf(reader)) }).toEqual(held);

        yield* addTokenRepositories(workspace, adder, [OTHER]);

        expect({ ...(yield* reachOf(reader)) }).toEqual({
          ...held,
          organizationIdsWithUnreadRepositories: [workspace],
        });

        yield* leaveWorkspace(workspace, adder);

        expect({ ...(yield* reachOf(reader)) }).toEqual(held);
      }),
  );

  it.effect("lets nobody else change a row, nor one viewer borrow another's reach", () =>
    Effect.gen(function* () {
      const db = yield* Database;
      const owner = yield* openAccount;
      const outsider = yield* openAccount;
      const workspace = yield* openWorkspace(owner);
      yield* openWorkspace(outsider);
      const { id: taskId } = yield* createTask(owner, { organizationId: workspace });
      const agentId = yield* openTaskAgent(owner, workspace, taskId);
      const owners = yield* reachOf(owner);
      const outsiders = yield* reachOf(outsider);

      const renamed = (viewer: Viewer, reach: ViewerReach) =>
        Effect.gen(function* () {
          const tasks = yield* db
            .update(task)
            .set({ name: "Renamed" })
            .where(and(inArray(task.id, [taskId]), taskScope(viewer, reach)))
            .returning({ id: task.id });

          const agents = yield* db
            .update(agentTable)
            .set({ title: "Renamed" })
            .where(and(eq(agentTable.id, agentId), agentScope(viewer, reach)))
            .returning({ id: agentTable.id });

          return [...tasks, ...agents].map((row) => row.id);
        });

      expect(yield* renamed(member(outsider), outsiders)).toEqual([]);
      expect(yield* renamed(member(outsider), owners)).toEqual([]);
      expect(yield* renamed(member(owner), owners)).toEqual([taskId, agentId]);
    }),
  );
});
