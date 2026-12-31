import { expect, it } from "@effect/vitest";
import {
  AUTOMATION_ACTION,
  AUTOMATION_DEFAULT_GUARDS,
  AUTOMATION_TARGET,
  AUTOMATION_TRIGGER,
} from "@repo/features/automation-wire";
import { eq } from "drizzle-orm";
import { Effect, Option } from "effect";
import { SqlClient } from "effect/sql";
import { Database } from "../../core/query.js";
import { memberDb } from "../../core/scoped-db.js";
import { automation } from "../../schemas/automation.js";
import { githubRepository } from "../../schemas/github-repository.js";
import { githubRepositoryRead } from "../../schemas/github-repository-read.js";
import { hostWorkspaceSeedTable } from "../../schemas/host-workspace-seed.js";
import { repositoryPin } from "../../schemas/repository-pin.js";
import { task } from "../../schemas/task.js";
import {
  createTask,
  getTestDB,
  migrationStatements,
  openAccount,
  openHost,
  openWorkspace,
} from "../../testing/index.js";
import { createAutomation, updateAutomationCommitted } from "../automation-store.js";
import { noteGitHubRepositories, noteGitHubRepository } from "../github-repositories.js";
import { recordRepositoryReads } from "../github-repository-reads.js";
import { saveGitHubToken } from "../github-token-store.js";
import {
  invalidateMovedMacSeeds,
  recordHostWorkspaceSeedPublished,
} from "../host-workspace-seeds.js";
import { setRepositoryPin } from "../repository-pin-store.js";

const BACKFILL = "20261231034202_repository_id_backfill";

const seen = (id: number, fullName: string, day: number) =>
  noteGitHubRepository({ id, fullName, updatedAt: new Date(Date.UTC(2026, 11, day)) });

const taskRow = (id: string) =>
  Effect.flatMap(Database, (db) =>
    db
      .select({ repository: task.repository, repositoryId: task.repositoryId })
      .from(task)
      .where(eq(task.id, id)),
  );

const pinsOf = (userId: string) =>
  Effect.flatMap(Database, (db) =>
    db
      .select({ repository: repositoryPin.repository, repositoryId: repositoryPin.repositoryId })
      .from(repositoryPin)
      .where(eq(repositoryPin.userId, userId)),
  );

const repositoryIdsOf = (id: string) =>
  Effect.flatMap(Database, (db) =>
    db.select({ ids: automation.repositoryIds }).from(automation).where(eq(automation.id, id)),
  );

const sweep = (organizationId: string, repositories: readonly string[]) => ({
  organizationId,
  repositories,
  name: "Runway sweep",
  trigger: { kind: AUTOMATION_TRIGGER.SCHEDULE, cron: "0 2 * * *", timezone: "UTC" },
  action: { kind: AUTOMATION_ACTION.AGENT, prompt: "Check the runway." },
  guards: AUTOMATION_DEFAULT_GUARDS,
  nextRunAt: new Date("2026-12-24T02:00:00Z"),
  webhookSecretHash: null,
  targetKind: AUTOMATION_TARGET.NEW_AGENT,
  targetAgentId: null,
});

it.layer(getTestDB())("repository ids", (it) => {
  it.effect("a write names its repository by id, and a rename keeps that id", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const organizationId = yield* openWorkspace(owner);
      yield* seen(1, "Acme/Relay", 1);

      const { id } = yield* createTask(owner, {
        organizationId,
        name: "Relay",
        repository: "acme/relay",
      });

      yield* setRepositoryPin(yield* memberDb(owner), "acme/relay", true);
      expect(yield* taskRow(id)).toEqual([{ repository: "acme/relay", repositoryId: 1 }]);

      yield* seen(1, "acme/router", 2);
      expect(yield* taskRow(id)).toEqual([{ repository: "acme/router", repositoryId: 1 }]);
      expect(yield* pinsOf(owner)).toEqual([{ repository: "acme/router", repositoryId: 1 }]);
    }),
  );

  it.effect("a recreated repository's rows move to its new id", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const organizationId = yield* openWorkspace(owner);
      yield* seen(11, "acme/reborn", 1);
      yield* seen(13, "acme/beside", 1);

      const { id } = yield* createTask(owner, {
        organizationId,
        name: "Reborn",
        repository: "acme/reborn",
      });

      const made = Option.getOrThrow(
        yield* createAutomation(
          yield* memberDb(owner),
          sweep(organizationId, ["acme/beside", "acme/reborn"]),
        ),
      );

      yield* seen(12, "acme/reborn", 2);

      expect(yield* taskRow(id)).toEqual([{ repository: "acme/reborn", repositoryId: 12 }]);
      expect(yield* repositoryIdsOf(made.id)).toEqual([{ ids: [13, 12] }]);
    }),
  );

  it.effect(
    "an automation holds its repositories' ids in order, or none while one is unknown",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount;
        const organizationId = yield* openWorkspace(owner);
        yield* seen(21, "acme/one", 1);
        yield* seen(22, "acme/two", 1);

        const made = Option.getOrThrow(
          yield* createAutomation(
            yield* memberDb(owner),
            sweep(organizationId, ["acme/two", "acme/one"]),
          ),
        );

        expect(yield* repositoryIdsOf(made.id)).toEqual([{ ids: [22, 21] }]);

        yield* updateAutomationCommitted(yield* memberDb(owner), made.id, {
          repositories: ["acme/one", "acme/unknown"],
        });
        expect(yield* repositoryIdsOf(made.id)).toEqual([{ ids: null }]);

        yield* updateAutomationCommitted(yield* memberDb(owner), made.id, { repositories: [] });
        expect(yield* repositoryIdsOf(made.id)).toEqual([{ ids: [] }]);
      }),
  );

  it.effect("a Mac's seed loses its repositories' ids with their names", () =>
    Effect.gen(function* () {
      const host = yield* openHost(yield* openAccount);
      yield* seen(71, "moved/relay", 1);
      yield* seen(72, "kept/site", 1);

      const seedIds = Database.use((db) =>
        db
          .select({ ids: hostWorkspaceSeedTable.repositoryIds })
          .from(hostWorkspaceSeedTable)
          .where(eq(hostWorkspaceSeedTable.deviceId, host.deviceId)),
      );

      yield* recordHostWorkspaceSeedPublished({
        ...host,
        generation: 1,
        base: "seed-1.raw",
        repositories: ["moved/relay", "kept/site"],
        sizeBytes: 1_000,
        imageDigest: "sha256:pinned",
        at: new Date(1),
      });
      expect((yield* seedIds)[0]?.ids?.toSorted()).toEqual([71, 72]);

      yield* invalidateMovedMacSeeds({ organizationId: host.organizationId, logins: ["other"] });
      expect((yield* seedIds)[0]?.ids).toHaveLength(2);

      yield* invalidateMovedMacSeeds({ organizationId: host.organizationId, logins: ["moved"] });
      expect(yield* seedIds).toEqual([{ ids: [] }]);
    }),
  );

  it.effect("a listing that shows a new name for a known repository renames it", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const organizationId = yield* openWorkspace(owner);
      yield* seen(41, "acme/before", 1);

      const { id } = yield* createTask(owner, {
        organizationId,
        name: "Renamed",
        repository: "acme/before",
      });

      yield* noteGitHubRepositories([
        { id: 41, fullName: "acme/after", updatedAt: new Date(Date.UTC(2026, 11, 2)) },
        { id: 42, fullName: "acme/beside", updatedAt: new Date(Date.UTC(2026, 11, 2)) },
      ]);

      expect(yield* taskRow(id)).toEqual([{ repository: "acme/after", repositoryId: 41 }]);
    }),
  );

  it.effect("a pin on the name a repository is renamed to takes that repository's id", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      yield* seen(51, "acme/draft", 1);
      yield* setRepositoryPin(yield* memberDb(owner), "acme/draft", true);
      yield* setRepositoryPin(yield* memberDb(owner), "acme/final", true);
      expect(yield* pinsOf(owner)).toContainEqual({ repository: "acme/final", repositoryId: null });

      yield* seen(51, "acme/final", 2);
      expect(yield* pinsOf(owner)).toEqual([{ repository: "acme/final", repositoryId: 51 }]);
    }),
  );

  it.effect("writing a row again gives it the id its repository has since been given", () =>
    Effect.gen(function* () {
      const db = yield* Database;
      const owner = yield* openAccount;

      yield* saveGitHubToken(
        yield* memberDb(owner),
        { keyVersion: 1, sealedDataKey: "sealed-key", sealedToken: "sealed" },
        { hint: "fixture…abcd", githubUserId: "4242", githubLogin: "octo-member", expiresAt: null },
        new Date(0),
      );

      const read = recordRepositoryReads(
        yield* memberDb(owner),
        "sealed",
        [{ repository: "acme/later", readable: true }],
        new Date(1),
      );

      const ids = db
        .select({ repositoryId: githubRepositoryRead.repositoryId })
        .from(githubRepositoryRead)
        .where(eq(githubRepositoryRead.userId, owner));

      yield* read;
      expect(yield* ids).toEqual([{ repositoryId: null }]);

      yield* seen(61, "acme/later", 1);
      yield* read;
      expect(yield* ids).toEqual([{ repositoryId: 61 }]);
    }),
  );

  it.effect("the migrations leave every key to a repository validated", () =>
    Effect.gen(function* () {
      const client = yield* SqlClient.SqlClient;

      const keys = yield* client<{ readonly validated: boolean }>`
        select convalidated as validated from pg_constraint
        where contype = 'f' and confrelid = 'github_repository'::regclass
      `;

      expect(keys.length).toBeGreaterThan(0);
      expect(keys.filter(({ validated }) => !validated)).toEqual([]);
    }),
  );

  it.effect("the backfill gives rows written without an id the one a write would", () =>
    Effect.gen(function* () {
      const db = yield* Database;
      const client = yield* SqlClient.SqlClient;
      const owner = yield* openAccount;
      const organizationId = yield* openWorkspace(owner);

      const { id } = yield* createTask(owner, {
        organizationId,
        name: "Older",
        repository: "Acme/Older",
      });

      const listed = Option.getOrThrow(
        yield* createAutomation(
          yield* memberDb(owner),
          sweep(organizationId, ["acme/older", "acme/newer"]),
        ),
      );

      const partly = Option.getOrThrow(
        yield* createAutomation(
          yield* memberDb(owner),
          sweep(organizationId, ["acme/older", "acme/nowhere"]),
        ),
      );

      yield* setRepositoryPin(yield* memberDb(owner), "acme/newer", true);
      yield* setRepositoryPin(yield* memberDb(owner), "acme/nowhere", true);
      yield* setRepositoryPin(yield* memberDb(owner), "ReviewStage/relay", true);

      yield* db.insert(githubRepository).values([
        { id: 31, fullName: "acme/older", githubUpdatedAt: new Date(2) },
        { id: 33, fullName: "acme/newer", githubUpdatedAt: new Date(1) },
        { id: 34, fullName: "stageinc/relay", githubUpdatedAt: new Date(1) },
      ]);

      const statements = yield* migrationStatements(BACKFILL);
      yield* Effect.forEach(statements, (statement) => client.unsafe(statement));

      expect(yield* taskRow(id)).toEqual([{ repository: "Acme/Older", repositoryId: 31 }]);
      expect(yield* repositoryIdsOf(listed.id)).toEqual([{ ids: [31, 33] }]);
      expect(yield* repositoryIdsOf(partly.id)).toEqual([{ ids: null }]);
      expect(yield* pinsOf(owner)).toEqual(
        expect.arrayContaining([
          { repository: "acme/newer", repositoryId: 33 },
          { repository: "acme/nowhere", repositoryId: null },
          { repository: "ReviewStage/relay", repositoryId: 34 },
        ]),
      );
    }),
  );
});
