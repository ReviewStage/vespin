import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { REPOSITORY_SCRIPT_KIND } from "@repo/features/workspace-sandbox-setup-wire";
import { asc, eq } from "drizzle-orm";
import { Effect } from "effect";
import { SqlClient } from "effect/sql";
import { Database } from "../../core/query.js";
import { memberDb } from "../../core/scoped-db.js";
import { githubRepository } from "../../schemas/github-repository.js";
import { workspaceRepository } from "../../schemas/workspace-repository.js";
import { workspaceRepositoryRunAction } from "../../schemas/workspace-sandbox-script.js";
import {
  getTestDB,
  joinWorkspace,
  migrationStatements,
  openAccount,
  openWorkspace,
  WORKSPACE_ROLE,
  workspaceDb,
} from "../../testing/index.js";
import { noteGitHubRepositories, noteGitHubRepository } from "../github-repositories.js";
import {
  checkedAppRepositoryIds,
  moveAppRepositories,
  setAppRepositoriesChecked,
} from "../workspace-repositories.js";
import {
  removeRepositorySetup,
  setRepositorySetup,
  setRunActions,
} from "../workspace-sandbox-script-store.js";
import {
  addWorkspaceTokenRepositories,
  listWorkspaceTokenRepositories,
  removeWorkspaceTokenRepositories,
} from "../workspace-token-repository-store.js";

const MIGRATION = "20261223213224_workspace_repository";

const { SETUP, ARCHIVE } = REPOSITORY_SCRIPT_KIND;

let lastRepositoryId = 9_000;

const registered = (fullName: string, seenAt = new Date(1)) =>
  Effect.gen(function* () {
    const db = yield* Database;
    lastRepositoryId += 1;
    yield* db
      .insert(githubRepository)
      .values({ id: lastRepositoryId, fullName, githubUpdatedAt: seenAt });

    return lastRepositoryId;
  });

const rowsOf = (organizationId: string) =>
  Effect.gen(function* () {
    const db = yield* Database;

    return yield* db
      .select({
        repository: workspaceRepository.githubRepositoryId,
        tokenBy: workspaceRepository.tokenAddedByUserId,
        tokenAt: workspaceRepository.tokenAddedAt,
        setup: workspaceRepository.setupScript,
        archive: workspaceRepository.archiveScript,
      })
      .from(workspaceRepository)
      .where(eq(workspaceRepository.organizationId, organizationId))
      .orderBy(asc(workspaceRepository.githubRepositoryId));
  });

const actionsOf = (organizationId: string) =>
  Effect.gen(function* () {
    const db = yield* Database;

    return yield* db
      .select({
        label: workspaceRepositoryRunAction.label,
        repository: workspaceRepository.githubRepositoryId,
      })
      .from(workspaceRepositoryRunAction)
      .leftJoin(
        workspaceRepository,
        eq(workspaceRepository.id, workspaceRepositoryRunAction.workspaceRepositoryId),
      )
      .where(eq(workspaceRepositoryRunAction.organizationId, organizationId))
      .orderBy(asc(workspaceRepositoryRunAction.position));
  });

const NOTHING = {
  tokenBy: null,
  tokenAt: null,
  setup: null,
  archive: null,
};

it.layer(getTestDB())("a workspace's repositories by GitHub id", (it) => {
  it.effect("each fact written by name lands on its workspace's one row, and leaves it alone", () =>
    Effect.gen(function* () {
      const [owner, stranger] = [yield* openAccount, yield* openAccount];
      const workspace = yield* openWorkspace(owner);
      const owned = yield* workspaceDb(owner, workspace, WORKSPACE_ROLE.OWNER);
      const elsewhere = yield* openWorkspace(stranger);
      const strangers = yield* workspaceDb(stranger, elsewhere, WORKSPACE_ROLE.OWNER);
      const name = `Acme/${randomUUID()}`;
      const repository = yield* registered(name);

      yield* addWorkspaceTokenRepositories(yield* memberDb(owner), workspace, [name], new Date(1));
      yield* setRepositorySetup(owned, name.toLowerCase(), SETUP, "pnpm install", new Date(3));
      yield* setRepositorySetup(owned, name, ARCHIVE, "pnpm clean", new Date(3));
      yield* setRunActions(owned, name, [{ label: "Dev", command: "pnpm dev" }], new Date(3));
      yield* setRepositorySetup(strangers, name, SETUP, "theirs", new Date(3));

      expect(yield* rowsOf(workspace)).toEqual([
        {
          repository,
          tokenBy: owner,
          tokenAt: new Date(1),
          setup: "pnpm install",
          archive: "pnpm clean",
        },
      ]);
      expect(yield* actionsOf(workspace)).toEqual([{ label: "Dev", repository }]);

      yield* removeWorkspaceTokenRepositories(yield* memberDb(owner), workspace, [
        { repository: name, addedByUserId: owner },
      ]);
      yield* removeRepositorySetup(owned, name, SETUP);

      expect(yield* rowsOf(workspace)).toEqual([{ ...NOTHING, repository, archive: "pnpm clean" }]);
      expect(yield* rowsOf(elsewhere)).toEqual([{ ...NOTHING, repository, setup: "theirs" }]);
    }),
  );

  it.effect("a repository the App takes over is no longer connected on a member's token", () =>
    Effect.gen(function* () {
      const [owner, stranger] = [yield* openAccount, yield* openAccount];
      const workspace = yield* openWorkspace(owner);
      const target = yield* openWorkspace(owner);
      const elsewhere = yield* openWorkspace(stranger);
      const owners = yield* memberDb(owner);
      const strangers = yield* memberDb(stranger);
      const login = `Acme-${randomUUID()}`;
      const [name, kept] = [`${login}/taken`, `${login}/kept`];
      const sighting = { id: yield* registered(name), fullName: name, updatedAt: new Date(1) };
      yield* registered(kept);

      const connectedIn = (db: typeof owners, place: string) =>
        Effect.map(listWorkspaceTokenRepositories(db, place), (rows) =>
          rows.map((row) => row.repository).toSorted(),
        );

      const names = [name.toLowerCase(), kept];
      yield* addWorkspaceTokenRepositories(owners, workspace, names, new Date(1));
      yield* addWorkspaceTokenRepositories(owners, target, names, new Date(1));
      yield* addWorkspaceTokenRepositories(strangers, elsewhere, [name], new Date(1));

      yield* setAppRepositoriesChecked(strangers, workspace, [sighting], true, new Date(2));
      expect(yield* connectedIn(owners, workspace)).toHaveLength(2);

      yield* setAppRepositoriesChecked(owners, workspace, [sighting], true, new Date(2));
      expect(yield* connectedIn(owners, workspace)).toEqual([kept]);
      expect((yield* rowsOf(workspace))[0]).toEqual({ ...NOTHING, repository: sighting.id });
      expect(yield* connectedIn(owners, target)).toHaveLength(2);

      yield* moveAppRepositories(workspace, target, [login]);
      expect(yield* connectedIn(owners, target)).toEqual([kept]);
      expect(yield* connectedIn(strangers, elsewhere)).toEqual([name]);
    }),
  );

  it.effect("a renamed repository keeps its scripts and run actions under its new name", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const workspace = yield* openWorkspace(owner);
      const owned = yield* workspaceDb(owner, workspace, WORKSPACE_ROLE.OWNER);
      const [before, after] = [`acme/${randomUUID()}`, `acme/${randomUUID()}`];
      const repository = yield* registered(before);
      yield* setRunActions(owned, before, [{ label: "Old", command: "old" }], new Date(1));
      yield* setRepositorySetup(owned, before, SETUP, "pnpm install", new Date(1));
      yield* noteGitHubRepository({ id: repository, fullName: after, updatedAt: new Date(2) });
      yield* setRunActions(owned, after, [{ label: "New", command: "new" }], new Date(3));

      expect(yield* actionsOf(workspace)).toEqual([{ label: "New", repository }]);
      expect(yield* rowsOf(workspace)).toEqual([{ ...NOTHING, repository, setup: "pnpm install" }]);
    }),
  );

  it.effect(
    "a repository that takes a renamed one's name in the same listing takes nothing else",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount;
        const workspace = yield* openWorkspace(owner);
        const owned = yield* workspaceDb(owner, workspace, WORKSPACE_ROLE.OWNER);
        const name = `acme/${randomUUID()}`;
        const archived = `acme/${randomUUID()}`;
        const next = `acme/${randomUUID()}`;
        const first = yield* registered(name);
        const second = yield* registered(next);
        yield* setRepositorySetup(owned, name, SETUP, "first", new Date(2));
        yield* setAppRepositoriesChecked(
          yield* memberDb(owner),
          workspace,
          [{ id: first, fullName: name, updatedAt: new Date(1) }],
          true,
          new Date(2),
        );

        yield* noteGitHubRepositories([
          { id: second, fullName: name, updatedAt: new Date(3) },
          { id: first, fullName: archived, updatedAt: new Date(3) },
        ]);

        expect(yield* rowsOf(workspace)).toEqual([
          { ...NOTHING, repository: first, setup: "first" },
        ]);
        expect(yield* checkedAppRepositoryIds(workspace)).toEqual(new Set([first]));
      }),
  );

  it.effect(
    "a recreated repository takes over its workspace's scripts and actions, unchecked",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount;
        const workspace = yield* openWorkspace(owner);
        const owned = yield* workspaceDb(owner, workspace, WORKSPACE_ROLE.OWNER);
        const name = `acme/${randomUUID()}`;
        const stale = yield* registered(name);
        const live = stale + 500;
        yield* setAppRepositoriesChecked(
          yield* memberDb(owner),
          workspace,
          [{ id: stale, fullName: name, updatedAt: new Date(1) }],
          true,
          new Date(2),
        );
        yield* setRepositorySetup(owned, name, SETUP, "pnpm install", new Date(3));
        yield* setRunActions(owned, name, [{ label: "Dev", command: "pnpm dev" }], new Date(3));
        yield* noteGitHubRepository({ id: live, fullName: name, updatedAt: new Date(4) });

        expect(yield* rowsOf(workspace)).toEqual([
          { ...NOTHING, repository: live, setup: "pnpm install" },
        ]);
        expect(yield* actionsOf(workspace)).toEqual([{ label: "Dev", repository: live }]);
        expect(yield* checkedAppRepositoryIds(workspace)).toEqual(new Set());
      }),
  );

  it.effect("the backfill builds the same rows and leaves out a name GitHub never gave", () =>
    Effect.gen(function* () {
      const [owner, member] = [yield* openAccount, yield* openAccount];
      const workspace = yield* openWorkspace(owner);
      const owned = yield* workspaceDb(owner, workspace, WORKSPACE_ROLE.OWNER);
      yield* joinWorkspace(workspace, member);
      const name = `Acme/${randomUUID()}`;
      const unknown = `acme/${randomUUID()}`;
      const repository = yield* registered(name.toLowerCase());

      yield* addWorkspaceTokenRepositories(yield* memberDb(member), workspace, [name], new Date(1));
      yield* setRepositorySetup(owned, name, SETUP, "pnpm install", new Date(3));
      yield* setRepositorySetup(owned, unknown, SETUP, "elsewhere", new Date(3));
      yield* setRunActions(owned, name, [{ label: "Dev", command: "pnpm dev" }], new Date(3));
      const mirrored = yield* rowsOf(workspace);

      const db = yield* Database;
      const client = yield* SqlClient.SqlClient;
      yield* db
        .update(workspaceRepositoryRunAction)
        .set({ workspaceRepositoryId: null })
        .where(eq(workspaceRepositoryRunAction.organizationId, workspace));
      yield* db.delete(workspaceRepository);

      const backfill = (yield* migrationStatements(MIGRATION)).filter((statement) =>
        statement.trimStart().startsWith("WITH"),
      );

      expect(backfill).toHaveLength(2);
      yield* Effect.forEach(backfill, (statement) => client.unsafe(statement));

      expect(mirrored).toHaveLength(1);
      expect(mirrored[0]).toMatchObject({ repository, tokenBy: member, setup: "pnpm install" });
      expect(yield* rowsOf(workspace)).toEqual(mirrored);
      expect(yield* actionsOf(workspace)).toEqual([{ label: "Dev", repository }]);
    }),
  );
});
